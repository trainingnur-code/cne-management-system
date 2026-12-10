import type { CNERecord,CNEActivityProgress } from '../types';
// Same civil-day ordering as handleGetCNEScheduleAll; newly appended rows win date ties.
function day(value:unknown):string|null {
  if(typeof value!=='string')return null;
  const iso=/^\d{4}-\d{2}-\d{2}/.exec(value.trim());if(iso)return iso[0];
  const dmy=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(value.trim());
  return dmy?`${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`:null;
}
export function mergeWardCreatedRecords55(prior:{records:CNERecord[];total:number},receipt:any):CNERecord[]|null {
  const created=receipt?.createdRecords,ids=receipt?.createdIds;
  if(!Array.isArray(prior.records)||prior.total!==prior.records.length||!Array.isArray(created)||!Array.isArray(ids)||!ids.length||ids.length!==created.length||receipt.count!==ids.length||receipt.status!=='COMMITTED'||receipt.recovered!==false)return null;
  const seen=new Set(prior.records.map(r=>r.cneId));if(seen.size!==prior.records.length)return null;
  if(!prior.records.every(r=>day(r.fromDate||r.date)!==null))return null;
  for(let i=0;i<created.length;i++){const r=created[i];if(!r||r.cneId!==ids[i]||seen.has(r.cneId)||r.status!=='Scheduled'||r.cneType!=='WARD_LEVEL'||!day(r.fromDate)||typeof r.duration!=='string'||typeof r.topic!=='string'||typeof r.area!=='string')return null;seen.add(r.cneId);}
  // Prior array is already in canonical order. Reverse fresh appended rows for ties, then stable-sort by day.
  return [...created].reverse().concat(prior.records).sort((a,b)=>day(b.fromDate||b.date)!.localeCompare(day(a.fromDate||a.date)!));
}
export function mergeAttendanceProgress55(prior:CNEActivityProgress,counts:any):CNEActivityProgress|null {
  if(prior.progressVersion!==2||prior.cneId!==counts.cneId||prior.lifecycleStatus!==counts.lifecycleStatus||!['Scheduled','Completed','Canceled'].includes(counts.lifecycleStatus)||!Number.isSafeInteger(counts.participantsCount)||counts.participantsCount<0||!Number.isSafeInteger(counts.postTestCompletedCount)||counts.postTestCompletedCount<0||counts.postTestCompletedCount>counts.participantsCount)return null;
  if(prior.questionsStatus==='Unavailable'||prior.qrStatus==='Unavailable')return null;
  const completed=counts.lifecycleStatus==='Completed',canceled=counts.lifecycleStatus==='Canceled';
  const applicable=prior.questionsStatus==='Generated'&&!canceled&&(completed||prior.qrStatus==='Generated'||counts.postTestCompletedCount>0);
  const postTestStatus=canceled?'Closed':completed?(counts.postTestCompletedCount>0?'Closed':'Not Recorded'):prior.qrStatus==='Generated'&&prior.questionsStatus==='Generated'?'Available':'Not Available';
  // Keep the original checkedAt and expiry: material/question/QR stages were not freshly read.
  return {...prior,participantsCount:counts.participantsCount,postTestCompletedCount:counts.postTestCompletedCount,postTestEligibleCount:applicable?counts.participantsCount:null,postTestStatus};
}
