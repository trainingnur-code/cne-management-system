import React, { useState } from 'react';
import { Award, AlertTriangle, CheckCircle2, XCircle, ChevronDown, ChevronUp, MinusCircle } from 'lucide-react';
import type { PostTestSubmissionResult, QuizQuestion } from '../../types';
import { formatEventTimestampIST } from '../../utils';
import { QuizClinicalExplanation } from '../QuizClinicalExplanation';
import { CNEQuestionImage } from './CNEQuestionImage';

const LETTERS = ['A','B','C','D','E','F'] as const;
type Item = PostTestSubmissionResult['review'][number];
type Filter = 'all' | 'correct' | 'incorrect' | 'unanswered';
export function postTestReviewStatus(item: Item): Exclude<Filter, 'all'> {
  return item.isCorrect ? 'correct' : !String(item.userAnswer || '').trim() ? 'unanswered' : 'incorrect';
}
export function postTestReviewCounts(review: Item[]) {
  const counts = {correct:0, incorrect:0, unanswered:0};
  for (const item of review) counts[postTestReviewStatus(item)]++;
  return counts;
}
function explanationQuestion(item: Item): QuizQuestion {
  return {questionId:item.questionId, unit:'', topic:'', questionType:item.questionType || 'TEXT', question:item.question,
    options:{A:item.options?.A||'', B:item.options?.B||'', C:item.options?.C||'', D:item.options?.D||'', E:item.options?.E||'', F:item.options?.F||''},
    responseFormat:item.responseFormat, scoringMethod:'EXACT_MATCH', correctOption:item.correctAnswer, explanation:item.explanation};
}

export function PostTestResults({result,topic,participantLabel,qrToken,participantVerificationToken}: {
  result:PostTestSubmissionResult; topic:string; participantLabel:string; qrToken?:string; participantVerificationToken?:string;
}) {
  const [filter,setFilter]=useState<Filter>('all');
  const [expanded,setExpanded]=useState<string[]>([]);
  // Keep an explicitly opened image mounted until this result is closed, even when filtered/collapsed.
  // This is component-local only; never persist protected image bytes in browser storage.
  const [openedImages,setOpenedImages]=useState<string[]>([]);
  const items=result.review.map((item,index)=>({...item,index,key:`${item.questionId}:${index}`}));
  const counts=postTestReviewCounts(items);
  const complete=items.length===result.totalQuestions && counts.correct===result.score;
  const passed=Boolean(result.passed ?? result.percentage>=60);
  const visible=items.filter(i=>filter==='all'||postTestReviewStatus(i)===filter);
  const changeExpansion=(keys:string[])=>{
    setExpanded(keys);
    setOpenedImages(old=>Array.from(new Set([...old,...keys.filter(k=>items.some(i=>i.key===k&&i.questionType==='IMAGE'&&i.imageFileId))])));
  };
  const submitted=formatEventTimestampIST(result.submittedAt);
  return <div className="mx-auto max-w-5xl min-w-0 space-y-5">
    {result.recovered && <p role="status" className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5 shrink-0"/>Your previously saved Post-Test result has been retrieved. No new attempt was created.</p>}
    <section aria-label="Post-Test result summary" className="space-y-4 rounded-2xl border border-teal-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1"><h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Award className="h-6 w-6 shrink-0 text-teal-700"/>Post-Test Results</h3><p className="mt-1 break-words [overflow-wrap:anywhere] text-sm font-medium text-slate-700">{topic || result.cneId}</p></div>
        <span className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${passed?'bg-emerald-100 text-emerald-800':'bg-amber-100 text-amber-900'}`}>{passed?<CheckCircle2 className="h-4 w-4"/>:<AlertTriangle className="h-4 w-4"/>}{passed?'Passed':'Needs Improvement'}</span>
      </div>
      <div className="grid gap-2 border-y border-slate-100 py-3 text-sm sm:grid-cols-2"><div className="min-w-0"><span className="block text-xs text-slate-500">Participant</span><strong className="break-words [overflow-wrap:anywhere]">{participantLabel || result.participantName || 'Verified participant'}</strong></div><div><span className="block text-xs text-slate-500">Submitted</span><strong>{submitted==='—'?'Timestamp unavailable':submitted}</strong></div></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([{label:'Overall score',value:`${result.percentage}%`,color:'bg-teal-50 text-teal-900'}, {label:'Correct',value:result.score,color:'bg-emerald-50 text-emerald-900'}, {label:'Incorrect',value:complete?counts.incorrect:'—',color:'bg-rose-50 text-rose-900'}, {label:'Unanswered',value:complete?counts.unanswered:'—',color:'bg-slate-100 text-slate-800'}]).map(stat=><div key={stat.label} className={`rounded-xl px-2 py-3 text-center ${stat.color}`}><strong className="block text-2xl tabular-nums sm:text-3xl">{stat.value}</strong><span className="text-xs font-semibold">{stat.label}</span></div>)}
      </div>
      <div><div className="mb-1 flex justify-between gap-2 text-sm font-semibold text-slate-700"><span>Overall accuracy</span><span>{result.score} / {result.totalQuestions}</span></div><div role="progressbar" aria-label="Overall accuracy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={result.percentage} className="h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{width:`${Math.max(0,Math.min(100,result.percentage))}%`}}/></div></div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600"><span>Pass threshold: 60%</span>{result.attendanceConfirmed===true&&<span className="flex items-center gap-1 font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4"/>Attendance recorded</span>}</div>
      {!complete&&<p className="text-sm text-amber-800">Detailed counts are unavailable; your saved score is unchanged.</p>}
    </section>
    <section aria-label="Detailed Answer Review & Clinical Rationales" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-base font-bold text-slate-900">Question Review &amp; Clinical Rationales</h4><div className="flex flex-wrap gap-1 text-xs"><button type="button" onClick={()=>changeExpansion(Array.from(new Set([...expanded,...visible.map(i=>i.key)])))} className="min-h-9 rounded-lg border border-teal-200 px-2 text-teal-800">Expand All</button><button type="button" onClick={()=>changeExpansion(expanded.filter(k=>!visible.some(i=>i.key===k)))} className="min-h-9 rounded-lg border border-teal-200 px-2 text-teal-800">Collapse All</button></div></div>
      <div role="group" aria-label="Filter answer review" className="flex flex-wrap gap-2">{(['all','incorrect','correct','unanswered'] as const).map(f=><button type="button" key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)} className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${filter===f?'border-teal-700 bg-teal-700 text-white':'border-slate-200 bg-white text-slate-700'}`}>{f[0].toUpperCase()+f.slice(1)} ({f==='all'?items.length:counts[f]})</button>)}</div>
      {!visible.length&&<p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">No questions match this filter.</p>}
      {items.map(item=>{const status=postTestReviewStatus(item),open=expanded.includes(item.key),show=filter==='all'||filter===status;return <article key={item.key} hidden={!show} className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <button type="button" aria-expanded={open} aria-controls={`post-test-review-${item.index}`} onClick={()=>changeExpansion(open?expanded.filter(k=>k!==item.key):[...expanded,item.key])} className="flex w-full items-start gap-2 p-3 text-left sm:p-4">
          <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-xs font-bold">Q{item.index+1}</span><span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-sm font-semibold leading-relaxed sm:text-base">{item.question}<span className={`mt-1 flex items-center gap-1 text-xs font-bold ${status==='correct'?'text-emerald-800':status==='incorrect'?'text-rose-800':'text-amber-800'}`}>{status==='correct'?<CheckCircle2 className="h-4 w-4"/>:status==='incorrect'?<XCircle className="h-4 w-4"/>:<MinusCircle className="h-4 w-4"/>}{status[0].toUpperCase()+status.slice(1)}</span></span>{open?<ChevronUp className="h-5 w-5 shrink-0"/>:<ChevronDown className="h-5 w-5 shrink-0"/>}
        </button>
        <div id={`post-test-review-${item.index}`} hidden={!open} className="space-y-3 border-t border-slate-100 p-3 sm:p-4">
          {openedImages.includes(item.key)&&item.questionType==='IMAGE'&&item.imageFileId&&<CNEQuestionImage cneId={result.cneId} questionId={item.questionId} imageFileId={item.imageFileId} qrToken={qrToken} participantVerificationToken={participantVerificationToken}/>}
          {item.questionType==='IMAGE'&&!item.imageFileId&&<p className="text-sm text-slate-600">Clinical image unavailable.</p>}
          {item.options ? LETTERS.filter(letter=>Boolean(item.options?.[letter])).map(letter=>{const right=item.correctAnswer.split(',').includes(letter),chosen=item.userAnswer.split(',').includes(letter);return <div key={letter} className={`flex min-w-0 items-start gap-2 rounded-lg border p-3 text-sm sm:text-base ${right?'border-emerald-300 bg-emerald-50 text-emerald-900':chosen?'border-rose-300 bg-rose-50 text-rose-900':'border-slate-200 text-slate-700'}`}><strong>{letter}.</strong><div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]"><span className="whitespace-pre-wrap">{item.options?.[letter] || 'Option text unavailable'}</span>{(right||chosen)&&<span className="mt-1 block text-xs font-bold">{right?'Correct answer':''}{right&&chosen?' · ':''}{chosen?'Your answer':''}</span>}</div>{right?<CheckCircle2 className="h-5 w-5 shrink-0"/>:chosen?<XCircle className="h-5 w-5 shrink-0"/>:null}</div>}) : <p className="rounded-lg bg-slate-50 p-3 text-sm">Your answer: {item.userAnswer||'Unanswered'} · Correct answer: {item.correctAnswer} · Full option text unavailable.</p>}
          {status==='unanswered'&&<p className="text-sm font-medium text-amber-800">You did not answer this question.</p>}
          <QuizClinicalExplanation question={explanationQuestion(item)}/>
        </div>
      </article>})}
    </section>
  </div>;
}
