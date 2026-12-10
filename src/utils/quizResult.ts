import type { QuizQuestion, QuizResult } from '../types';
import { isValidResponse } from './quizResponse';

const object = (v:unknown): v is Record<string,unknown> => Boolean(v && typeof v==='object' && !Array.isArray(v));
const integer = (v:unknown): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0;
const formats = new Set(['SINGLE_SELECT','MULTI_SELECT','ORDERED_RESPONSE']);
const countRow = (v:unknown): v is Record<string,unknown> & {total:number;correct:number;wrong:number} => object(v) && integer(v.total) && integer(v.correct) && integer(v.wrong) && v.total===v.correct+v.wrong;
const formatLabel:Record<string,string>={SINGLE_SELECT:'Single select',MULTI_SELECT:'Multiple select',ORDERED_RESPONSE:'Ordered response',UNKNOWN:'Other / unspecified'};
export const quizResultFormatLabel=(format:string)=>formatLabel[format] || formatLabel.UNKNOWN;

// Only the server's completed-attempt score is accepted. Never synthesize marks
// or use a malformed/partial response to infer a successful submission.
export function validateQuizResult(input:unknown,attemptId:string):QuizResult {
  if(!countRow(input)||input.attemptId!==attemptId||input.total<1||input.total>50||typeof input.percentage!=='number'||!Number.isFinite(input.percentage)||input.percentage<0||input.percentage>100||Math.abs(input.percentage-input.correct/input.total*100)>0.051||!Array.isArray(input.review)||input.review.length!==input.total)throw new Error('The saved result could not be displayed. Check the saved attempt again.');
  const ids=new Set<string>();
  const review=input.review.map((r:unknown)=>{
    if(!object(r)||!object(r.question)||typeof r.selectedOption!=='string')throw new Error('Question review is unavailable. Check the saved result again.');
    const q=r.question;
    if(typeof q.questionId!=='string'||!q.questionId||ids.has(q.questionId)||typeof q.question!=='string'||typeof q.unit!=='string'||!object(q.options)||!Object.values(q.options).every(v=>typeof v==='string')||(q.questionType!=='TEXT'&&q.questionType!=='IMAGE')||(q.responseFormat!==undefined&&!formats.has(String(q.responseFormat)))||(q.orderedItems!==undefined&&(!Array.isArray(q.orderedItems)||!q.orderedItems.every(v=>typeof v==='string')))||typeof q.correctOption!=='string'||(q.explanation!==undefined&&typeof q.explanation!=='string')||(q.imageFileId!==undefined&&typeof q.imageFileId!=='string')||(r.correct!==undefined&&typeof r.correct!=='boolean'))throw new Error('Question review is unavailable. Check the saved result again.');
    ids.add(q.questionId);
    const question={...q,responseFormat:q.responseFormat||'SINGLE_SELECT'} as unknown as QuizQuestion;
    if(!isValidResponse(question,r.selectedOption)||!isValidResponse(question,question.correctOption||''))throw new Error('Question review is unavailable. Check the saved result again.');
    return {question,selectedOption:r.selectedOption,correct:typeof r.correct==='boolean'?r.correct:undefined};
  });
  // Optional summaries can be omitted by older servers. Invalid optional rows
  // are not displayed; the authoritative overall score remains unchanged.
  const unitScores=Array.isArray(input.unitScores)?input.unitScores.filter(countRow).filter(x=>typeof x.unit==='string').map(x=>({unit:x.unit as string,total:x.total,correct:x.correct,wrong:x.wrong})):[];
  const formatScores=Array.isArray(input.formatScores)?input.formatScores.filter(countRow).map(x=>{
    const format=typeof x.responseFormat==='string'?x.responseFormat:typeof x.format==='string'?x.format:'';
    return {responseFormat:formats.has(format)?format:'UNKNOWN',total:x.total,correct:x.correct,wrong:x.wrong};
  }):[];
  return {attemptId,correct:input.correct,wrong:input.wrong,total:input.total,percentage:input.percentage,review,unitScores,formatScores};
}
