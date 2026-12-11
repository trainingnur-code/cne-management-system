import React,{useEffect,useState} from 'react';
import {Timer} from 'lucide-react';

// Only accept timestamps with an explicit timezone; no fabricated historical duration.
export function elapsedQuizSeconds(startedAt?:string,now=Date.now()):number|null {
  if(!startedAt || !(/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(startedAt)||/^[A-Za-z]{3} [A-Za-z]{3} \d{1,2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4}(?: \([^)]*\))?$/.test(startedAt))) return null;
  const start=Date.parse(startedAt);
  return Number.isFinite(start)&&Number.isFinite(now)&&now>=start ? Math.floor((now-start)/1000):null;
}
// One small, per-employee record in this browser session; never updated by ticks.
const startKey=(employeeId:string)=>`cne.quiz.elapsed.v1:${employeeId}`;
export function rememberQuizStart(employeeId:string,attemptId:string,startedAt:string) {
  if(elapsedQuizSeconds(startedAt)===null)return;
  try{window.sessionStorage.setItem(startKey(employeeId),JSON.stringify({attemptId,startedAt}));}catch{/* local storage optional */}
}
export function restoreQuizStart(employeeId:string,attemptId:string,serverStart?:string):string|undefined {
  try{const raw=window.sessionStorage.getItem(startKey(employeeId));const v=raw?JSON.parse(raw):null;
    if(v?.attemptId===attemptId&&typeof v.startedAt==='string'&&elapsedQuizSeconds(v.startedAt)!==null)return v.startedAt;
  }catch{/* optional storage */}
  return elapsedQuizSeconds(serverStart)!==null?serverStart:undefined;
}
export function forgetQuizStart(employeeId:string,attemptId:string) {
  try{const key=startKey(employeeId),raw=window.sessionStorage.getItem(key);if(raw&&JSON.parse(raw)?.attemptId===attemptId)window.sessionStorage.removeItem(key);}catch{/* optional storage */}
}
export function formatQuizElapsed(seconds:number):string {
  const n=Math.max(0,Math.floor(seconds)),h=Math.floor(n/3600),m=Math.floor(n/60)%60,s=n%60;
  const pad=(v:number)=>String(v).padStart(2,'0');
  return (h?pad(h)+':':'')+pad(m)+':'+pad(s);
}
export function QuizElapsedTime({startedAt}:{startedAt?:string}) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(elapsedQuizSeconds(startedAt)===null)return;
    const update=()=>setNow(Date.now());update();
    const handle=window.setInterval(update,1000);
    return ()=>window.clearInterval(handle);
  },[startedAt]);
  const seconds=elapsedQuizSeconds(startedAt,now);
  if(seconds===null)return null;
  return <span aria-label="Elapsed Quiz time" title="Elapsed time including breaks and submission processing" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-teal-50 px-1.5 py-1 text-xs font-semibold tabular-nums text-teal-800"><Timer className="h-3.5 w-3.5" aria-hidden="true"/>{formatQuizElapsed(seconds)}</span>;
}
