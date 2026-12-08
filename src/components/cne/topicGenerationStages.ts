import type { ApiResponse, CNEQuestion } from '../../types';
import type { ProcessingProgress } from './ProcessingSteps';

export type TopicGenerationStage = 'PREPARE' | 'GENERATE' | 'VERIFY' | 'SAVE';
export interface TopicGenerationStageResult {
  runId: string;
  nextStage?: TopicGenerationStage | 'DONE';
  progress?: ProcessingProgress;
  questions?: CNEQuestion[];
}

// Responses, not timers, advance the confirmed workflow. No stage is automatically replayed
// after an ambiguous response; the caller reconciles questions, quota and server job state.
export async function runTopicGenerationStages(
  runId: string,
  request: (stage: TopicGenerationStage) => Promise<ApiResponse<TopicGenerationStageResult>>,
  isCurrent: () => boolean,
  onProgress: (progress: ProcessingProgress) => void,
  startStage: TopicGenerationStage = 'PREPARE',
): Promise<ApiResponse<CNEQuestion[]>> {
  const stages: TopicGenerationStage[] = ['PREPARE', 'GENERATE', 'VERIFY', 'SAVE'];
  const boundaries = [3, 5, 6, 7];
  for (let i = stages.indexOf(startStage); i < stages.length; i++) {
    if (!isCurrent()) return {success:false,errorCode:'STALE_GENERATION'};
    const result = await request(stages[i]);
    if (!isCurrent()) return {success:false,errorCode:'STALE_GENERATION'};
    const data = result.data;
    if (data?.runId === runId && data.progress?.runId === runId &&
        data.progress.stage >= 1 && data.progress.stage <= 7 &&
        (!result.success || data.progress.stage === boundaries[i])) onProgress(data.progress);
    if (!result.success) return {success:false,errorCode:result.errorCode,message:result.message};
    if (data?.runId !== runId || data.progress?.runId !== runId || data.progress.stage !== boundaries[i] ||
        data.nextStage !== (stages[i+1] || 'DONE')) {
      return {success:false,errorCode:'UNCONFIRMED_STAGE',message:'The server did not confirm the expected processing stage. Recheck questions and quota.'};
    }
    if (i === stages.length-1) {
      if (!Array.isArray(data.questions) || data.questions.length !== 5 || !data.progress.terminal) {
        return {success:false,errorCode:'UNCONFIRMED_SAVE',message:'Could not confirm all five saved drafts. Recheck questions and quota.'};
      }
      return {success:true,data:data.questions};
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
