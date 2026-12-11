import type { CNERecord, CNEActivityProgress } from '../types';
// Only a complete unexpired authorized snapshot can be extended. Same civil-day sorting as Schedule.
function dateKey(value:unknown):string|null {
  if(typeof value!=='string')return null;
  const iso=/^\d{4}-\d{2}-\d{2}/.exec(value.trim());if(iso)return iso[0];
  const dmy=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(value.trim());
  return dmy?`${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`:null;
}
export function mergeCreatedRecord56(prior:{records:CNERecord[];total:number},receipt:any):CNERecord[]|null {
  const r=receipt?.record as CNERecord|undefined;
  if(!Array.isArray(prior.records)||prior.total!==prior.records.length||!r||r.cneId!==receipt.cneId||r.status!==receipt.status||r.cneType!==receipt.cneType||!['Scheduled','Completed'].includes(r.status)||typeof r.topic!=='string'||typeof r.duration!=='string'||typeof r.area!=='string'||!dateKey(r.fromDate)||prior.records.some(x=>x.cneId===r.cneId||!dateKey(x.fromDate||x.date))||new Set(prior.records.map(x=>x.cneId)).size!==prior.records.length)return null;
  return [r,...prior.records].sort((a,b)=>dateKey(b.fromDate||b.date)!.localeCompare(dateKey(a.fromDate||a.date)!));
}
export function mergeQuestionProgress56(prior:CNEActivityProgress,cneId:string,info:any):CNEActivityProgress|null {
  const completed=prior.postTestCompletedCount;
  if(prior.progressVersion!==2||prior.cneId!==cneId||prior.lifecycleStatus!=='Scheduled'||prior.qrStatus==='Unavailable'||!Number.isSafeInteger(info?.finalizedQuestionsCount)||info.finalizedQuestionsCount<0||!['Generated','Not Generated','Correction Required'].includes(info.questionsStatus)||!Number.isSafeInteger(prior.participantsCount)||prior.participantsCount<0||typeof completed!=='number'||!Number.isSafeInteger(completed)||completed<0||completed>prior.participantsCount)return null;
  const generated=info.questionsStatus==='Generated';
  if(generated&&(info.finalizedQuestionsCount<5||info.finalizedQuestionsCount>10)||info.questionsStatus==='Not Generated'&&info.finalizedQuestionsCount>=5)return null;
  return {...prior,questionsStatus:info.questionsStatus,finalizedQuestionsCount:info.finalizedQuestionsCount,postTestEligibleCount:generated&&(prior.qrStatus==='Generated'||completed>0)?prior.participantsCount:null,postTestStatus:generated&&prior.qrStatus==='Generated'?'Available':'Not Available'};
}
export function mergeFinalizedProgress56(prior:CNEActivityProgress,counts:any):CNEActivityProgress|null {
  if(prior.progressVersion!==2||prior.lifecycleStatus!=='Scheduled'||prior.cneId!==counts?.cneId||counts.lifecycleStatus!=='Completed'||prior.questionsStatus==='Unavailable'||!Number.isSafeInteger(counts.participantsCount)||counts.participantsCount<0||!Number.isSafeInteger(counts.postTestCompletedCount)||counts.postTestCompletedCount<0||counts.postTestCompletedCount>counts.participantsCount)return null;
  return {...prior,lifecycleStatus:'Completed',finalizationStatus:'Finalized',qrStatus:'Not Generated',participantsCount:counts.participantsCount,postTestCompletedCount:counts.postTestCompletedCount,postTestEligibleCount:prior.questionsStatus==='Generated'?counts.participantsCount:null,postTestStatus:counts.postTestCompletedCount>0?'Closed':'Not Recorded'};
}

// ZIP57: do not extend unrelated Progress fields' lifetime.
export function mergeMaterialProgress57(prior:CNEActivityProgress,cneId:string,info:any):CNEActivityProgress|null {
  if(prior.progressVersion!==2||prior.cneId!==cneId||prior.lifecycleStatus!=='Scheduled'||info?.cneId!==cneId||info.materialStatus!=='Added')return null;
  return {...prior,materialStatus:'Added'};
}
