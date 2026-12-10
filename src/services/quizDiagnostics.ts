// Bounded, tab-local diagnostics that survive a page refresh. Never retain
// employee IDs, attempt IDs, answers, answer keys, tokens, error text or stacks.
const KEY='cne.quiz.diagnostics.v1', LIMIT=40, MAX_AGE=24*60*60*1000;
const actions=['save','complete','recover-result','recover-status','result-render','quiz-render','app-render'] as const;
const outcomes=['started','success','rejected','uncertain','invalid-response','render-error'] as const;
export type QuizDiagnosticAction=typeof actions[number];
export type QuizDiagnosticOutcome=typeof outcomes[number];
export type QuizDiagnostic={action:QuizDiagnosticAction;outcome:QuizDiagnosticOutcome;at:number;elapsedMs:number};
let memory:QuizDiagnostic[]=[];let generation=0;
const valid=(v:any):v is QuizDiagnostic=>v&&actions.includes(v.action)&&outcomes.includes(v.outcome)&&Number.isSafeInteger(v.at)&&v.at>0&&Number.isSafeInteger(v.elapsedMs)&&v.elapsedMs>=0&&v.elapsedMs<=600000;
export function getQuizDiagnostics():QuizDiagnostic[]{
  try{const raw=sessionStorage.getItem(KEY);if(raw&&raw.length<=20000){const rows=JSON.parse(raw);if(Array.isArray(rows))memory=rows.filter(valid).map(({action,outcome,at,elapsedMs})=>({action,outcome,at,elapsedMs}));}}catch{/* memory fallback */}
  memory=memory.filter(x=>Date.now()-x.at<=MAX_AGE&&x.at<=Date.now()+60000).slice(-LIMIT);return memory.map(x=>({...x}));
}
export function clearQuizDiagnostics(){generation++;memory=[];try{sessionStorage.removeItem(KEY);}catch{/* storage unavailable */}}
export function recordQuizDiagnostic(action:QuizDiagnosticAction,outcome:QuizDiagnosticOutcome,elapsedMs=0,epoch=generation){
  if(epoch!==generation)return;
  const row={action,outcome,at:Date.now(),elapsedMs:Math.min(600000,Math.max(0,Math.round(elapsedMs)))};
  if(!valid(row))return;
  memory=[...getQuizDiagnostics(),row].slice(-LIMIT);try{sessionStorage.setItem(KEY,JSON.stringify(memory));}catch{/* memory fallback */}
}
export async function measureQuizAction<T extends {success:boolean;errorCode?:string}>(action:QuizDiagnosticAction,run:()=>Promise<T>):Promise<T>{
  const at=Date.now(),epoch=generation;recordQuizDiagnostic(action,'started',0,epoch);
  try{const response=await run();recordQuizDiagnostic(action,response.success?'success':(['HTTP_ERROR','BACKEND_UNAVAILABLE','SESSION_CHANGED'].includes(response.errorCode||'')?'uncertain':'rejected'),Date.now()-at,epoch);return response;}catch(e){recordQuizDiagnostic(action,'uncertain',Date.now()-at,epoch);throw e;}
}
