import type { ApiResponse, CNEQuestion, CNEAiQuotaInfo } from '../../types';
import type { ProcessingDetail, ProcessingProgress } from './ProcessingSteps';

export type TopicGenerationStage = 'PREPARE' | 'GENERATE' | 'VERIFY' | 'SAVE';
export interface TopicGenerationStageResult {
  runId: string;
  nextStage?: TopicGenerationStage | 'DONE';
  progress?: ProcessingProgress;
  questions?: CNEQuestion[];
  review?: TopicSavedReview;
  summary?: TopicReviewSummary;
}
export interface TopicSavedReview {
  questions: CNEQuestion[];
  quota: CNEAiQuotaInfo;
  isLocked: boolean;
}
export interface TopicReviewSummary { requested:number; accepted:number; rejected:number; corrected:number; archiveStatus?:string; issues:{slot:number;severity:string;code:string;detail:string}[]; }
export interface TopicGenerationOutcome extends ApiResponse<CNEQuestion[]> { review?: TopicSavedReview; summary?:TopicReviewSummary; }

// Six UI steps, without changing the established seven-stage server protocol.
export const topicVisibleStage = (stage:number):number => [1,1,2,3,3,4,5,5][stage] || 1;
export function topicVisibleDetails(progress:ProcessingProgress|null, loadingMessage?:string):Record<string,ProcessingDetail> {
  const raw=progress?.steps||{}, result:Record<string,ProcessingDetail>={};
  for(const n of [1,2,3,4,5,6,7]) {
    const detail=raw[String(n)]; if(!detail)continue;
    const key=String(topicVisibleStage(n)), prior=result[key]||{};
    result[key]={...prior,...detail,attemptHistory:detail.attemptHistory||prior.attemptHistory};
  }
  if(loadingMessage)result['6']={message:loadingMessage};
  return result;
}

export function hasConfirmedTopicBatch(questions:CNEQuestion[], expected?:CNEQuestion[]):boolean {
  const ids=new Set(questions.filter(q=>q&&String(q.id||'').startsWith('q_ai_')&&String(q.question||'').trim()).map(q=>q.id));
  // On an explicit SAVE response match the exact five IDs. Reconciliation may include historical versions.
  return expected?expected.length>=1&&expected.length<=5&&new Set(expected.map(q=>q.id)).size===expected.length&&expected.every(q=>ids.has(q.id)):ids.size>=5;
}
export function isConfirmedTopicReview(review:TopicSavedReview|undefined,batch:CNEQuestion[],cneId:string):review is TopicSavedReview {
  return !!review&&typeof review.isLocked==='boolean'&&Array.isArray(review.questions)&&
    review.questions.every(q=>q&&typeof q.id==='string'&&q.options&&typeof q.question==='string')&&
    hasConfirmedTopicBatch(review.questions,batch)&&review.quota?.cneId===cneId&&
    ((review.quota.status==='USED'&&review.quota.attemptsUsed===1&&review.quota.remaining===0&&review.quota.canGenerate===false)||(review.quota.status==='AVAILABLE'&&review.quota.attemptsUsed===0&&review.quota.canGenerate===true&&typeof review.quota.remainingQuestions==='number'&&review.quota.remainingQuestions>0))&&
    typeof review.quota.isLocked==='boolean'&&typeof review.quota.isClosed==='boolean';
}

// A valid SAVE receipt needs no further request. Otherwise read questions and quota
// concurrently; callbacks are reads only. Never replay an AI or SAVE stage here.
export async function resolveTopicSavedReview(
  review:TopicSavedReview|undefined,batch:CNEQuestion[]|undefined,cneId:string,
  readQuestions:()=>Promise<ApiResponse<CNEQuestion[]>>,readQuota:()=>Promise<ApiResponse<CNEAiQuotaInfo>>,
):Promise<TopicSavedReview|null> {
  if(batch&&isConfirmedTopicReview(review,batch,cneId))return review;
  const [stored,quota]=await Promise.allSettled([Promise.resolve().then(readQuestions),Promise.resolve().then(readQuota)]);
  const q=stored.status==='fulfilled'?stored.value:null,a=quota.status==='fulfilled'?quota.value:null;
  if(q?.success&&Array.isArray(q.data)&&(hasConfirmedTopicBatch(q.data,batch)||(!batch&&q.data.some(x=>String(x.id||'').startsWith('q_ai_')&&String(x.status||'ACTIVE').toUpperCase()==='ACTIVE')))&&a?.success&&a.data?.cneId===cneId&&(a.data.attemptsUsed>=1&&a.data.canGenerate===false||a.data.status==='AVAILABLE'&&a.data.canGenerate===true)&&typeof a.data.isLocked==='boolean'&&typeof a.data.isClosed==='boolean'){
    return {questions:q.data,quota:a.data,isLocked:a.data.isLocked};
  }
  return null;
}

// Responses, not timers, advance the confirmed workflow. No stage is automatically replayed
// after an ambiguous response; the caller reconciles questions, quota and server job state.
export async function runTopicGenerationStages(
  runId: string,
  request: (stage: TopicGenerationStage) => Promise<ApiResponse<TopicGenerationStageResult>>,
  isCurrent: () => boolean,
  onProgress: (progress: ProcessingProgress, responseStage?:TopicGenerationStage) => void,
  startStage: TopicGenerationStage = 'PREPARE',
): Promise<TopicGenerationOutcome> {
  const stages: TopicGenerationStage[] = ['PREPARE', 'GENERATE', 'VERIFY', 'SAVE'];
  const boundaries = [3, 5, 6, 7];
  for (let i = stages.indexOf(startStage); i < stages.length; i++) {
    if (!isCurrent()) return {success:false,errorCode:'STALE_GENERATION'};
    const result = await request(stages[i]);
    if (!isCurrent()) return {success:false,errorCode:'STALE_GENERATION'};
    const data = result.data;
    if (data?.runId === runId && data.progress?.runId === runId &&
        data.progress.stage >= 1 && data.progress.stage <= 7 &&
        (!result.success || data.progress.stage === boundaries[i])) onProgress(data.progress,stages[i]);
    if (!result.success) return {success:false,errorCode:result.errorCode,message:result.message};
    if (data?.runId !== runId || data.progress?.runId !== runId || data.progress.stage !== boundaries[i] ||
        data.nextStage !== (stages[i+1] || 'DONE')) {
      return {success:false,errorCode:'UNCONFIRMED_STAGE',message:'The server did not confirm the expected processing stage. Recheck questions and quota.'};
    }
    if (i === stages.length-1) {
      if (!Array.isArray(data.questions) || data.questions.length < 1 || data.questions.length > 5 || !data.progress.terminal) {
        return {success:false,errorCode:'UNCONFIRMED_SAVE',message:'Could not confirm saved drafts. Recheck questions and quota.'};
      }
      return {success:true,data:data.questions,review:data.review,summary:data.summary};
    }
  }
  return {success:false,errorCode:'UNCONFIRMED_STAGE'};
}

// Preserve history from earlier responses when cache entries disappear or late polls arrive.
export function mergeTopicGenerationProgress(old: ProcessingProgress | null, next: ProcessingProgress): ProcessingProgress {
  if (!old || (old.runId && next.runId && old.runId !== next.runId)) return next;
  if (old.terminal || next.stage < old.stage ||
      (next.stage === old.stage && (next.updatedAt || 0) < (old.updatedAt || 0))) return old;
  const steps = {...old.steps};
  for (const [n, detail] of Object.entries(next.steps || {})) {
    const prior = steps[n];
    // A missing/shorter attempt list is not evidence of lost completed attempts.
    steps[n] = {...prior, ...detail, attemptHistory:
      (prior?.attemptHistory?.length || 0) > (detail.attemptHistory?.length || 0)
        ? prior?.attemptHistory : detail.attemptHistory || prior?.attemptHistory};
  }
  return {...old,...next,steps};
}
