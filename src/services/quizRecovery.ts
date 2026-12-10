// Per-tab recovery pointer only. No results, answer keys or question payloads here.
export type QuizRecoveryPhase='pending'|'committed'|'confirmed';
export type QuizRecovery={attemptId:string;phase:QuizRecoveryPhase};
const key=(employeeId:string)=>`cne.quiz.recovery.v1:${employeeId}`;
export function readQuizRecovery(employeeId:string):QuizRecovery|null {
  try {const raw=sessionStorage.getItem(key(employeeId));if(!raw||raw.length>512)return null;const value=JSON.parse(raw);if(typeof value.attemptId!=='string'||!/^QUIZ-[A-Za-z0-9-]{1,100}$/.test(value.attemptId)||!['pending','committed','confirmed'].includes(value.phase))return null;return {attemptId:value.attemptId,phase:value.phase};}catch{return null;}
}
export function writeQuizRecovery(employeeId:string,recovery:QuizRecovery){try{sessionStorage.setItem(key(employeeId),JSON.stringify(recovery));}catch{/* recovery still works using current state or My History */}}
export function clearQuizRecovery(employeeId:string,attemptId:string){try{if(readQuizRecovery(employeeId)?.attemptId===attemptId)sessionStorage.removeItem(key(employeeId));}catch{/* storage unavailable */}}
