import { LearningAnalysis, BookmarkControl, QuestionFeedback, useLearningBookmarks, ScoredQuestionFlag } from './learning/LearningTools';
import { QuizElapsedTime, elapsedQuizSeconds, formatQuizElapsed, rememberQuizStart, restoreQuizStart, forgetQuizStart } from './common/QuizElapsedTime';
import { RenderRecoveryBoundary } from './common/RenderRecoveryBoundary';
import { validateQuizResult, quizResultFormatLabel } from '../utils/quizResult';
import { readQuizRecovery, writeQuizRecovery, clearQuizRecovery, type QuizRecovery } from '../services/quizRecovery';
import { measureQuizAction, recordQuizDiagnostic } from '../services/quizDiagnostics';
import { PageHeader } from './common/PageHeader';
import {TimedToast,ToastLayer,TOAST_DURATION} from './common/TimedToast';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Award, BookOpenCheck, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Image as ImageIcon, Loader2, RefreshCw, Trophy, XCircle, HeartPulse, Hourglass, Lightbulb, Target, ShieldCheck, Medal, CalendarDays, History, ListOrdered, ListChecks, CircleDot } from 'lucide-react';
import { ApiService } from '../services/api';
import type { QuizAttempt, QuizHomeData, QuizQuestion, QuizResult, QuizHistoryItem, SessionUser } from '../types';
import {normalizeResponse, isValidResponse, isCorrectResponse, responseFormat} from '../utils/quizResponse';
import { QuizResponseInput } from './QuizResponseInput';
import { QuizClinicalExplanation } from './QuizClinicalExplanation';
import { useAccessibleDialog } from './common/useAccessibleDialog';
import { formatEventTimestampIST } from '../utils';

type Page = 'home' | 'scored-setup' | 'practice-setup' | 'scored' | 'practice' | 'result';
const SCORED_BATCH_SIZE = 10;
// Limit secure Drive image fetches, including preloads, to two simultaneous requests.
const MAX_PARALLEL_QUIZ_IMAGES = 2;
// Bound retained Base64 images so a long scored Quiz does not exhaust phone memory.
const MAX_CACHED_QUIZ_IMAGES = 12;
// 5 MiB source images can expand to >6.6 MiB Base64. Estimate two bytes
// per JS character, and cap retained resolved strings separately from request slots.
const MAX_RETAINED_QUIZ_IMAGE_BYTES = 24*1024*1024;
type PracticeGroup = {questions:QuizQuestion[];exhausted:boolean;lastImageAt:number;unitCounts:Record<string,number>;formatCounts:Record<string,number>};
const batchMessages = ['Great progress — giving your neurons a moment to recharge!', 'Your answers are being saved securely. Stay sharp!', 'Clinical knowledge grows one question at a time.', 'Mental stretch! Your next set of questions is almost ready.'];

const QuizImage: React.FC<{
  question: QuizQuestion;
  attemptId?: string;
  getImage: (q: QuizQuestion, attemptId?: string, background?: boolean) => Promise<string>;
  onAvailabilityChange?: (questionId: string, available: boolean) => void;
  invalidateImage?: (q: QuizQuestion, attemptId?: string) => void;
}> = ({ question, attemptId, getImage, onAvailabilityChange, invalidateImage }) => {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [rendered, setRendered] = useState(false);
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const imageDialogRef = useAccessibleDialog({isOpen: expanded && rendered, onRequestClose: () => setExpanded(false), initialFocus: '[data-quiz-image-close]'});
  useEffect(() => {
    if (question.questionType !== 'IMAGE') return;
    let active = true;
    setSource(''); setError(''); setRendered(false); setExpanded(false);
    onAvailabilityChange?.(question.questionId, false);
    void getImage(question, attemptId).then(src => {
      if (active) setSource(src);
    }).catch(e => {
      if (active) { setError(e instanceof Error ? e.message : 'Image unavailable'); onAvailabilityChange?.(question.questionId, false); }
    });
    return () => { active = false; };
    // Availability callback is stable; it intentionally does not trigger another download.
  }, [question.questionId, question.imageFileId, question.questionType, attemptId, getImage, retry]);
  if (question.questionType !== 'IMAGE') return null;
  if (error) return <div role="alert" className="my-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
    <p>Clinical image could not be loaded: {error}</p>
    <button type="button" onClick={() => {invalidateImage?.(question,attemptId);setRetry(n => n + 1);}} className="mt-2 min-h-11 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-800">Retry Image</button>
  </div>;
  return <>
    {(!source || !rendered) && <div role="status" aria-live="polite" className="my-3 flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
      <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-teal-700" />
      <span className="font-semibold">Loading clinical image…</span>
      <span className="text-center text-xs">Please wait before answering this image question.</span>
    </div>}
    {source && <button type="button" className={`my-3 max-w-full rounded-xl border border-slate-200 bg-white p-2 text-left ${rendered ? 'block' : 'hidden'}`} onClick={() => setExpanded(true)}>
      <img src={source} alt="Clinical question illustration" onLoad={() => { setRendered(true); onAvailabilityChange?.(question.questionId, true); }} onError={() => { setError('The browser could not display the image.'); setRendered(false); onAvailabilityChange?.(question.questionId, false); }} className="max-h-64 max-w-full rounded object-contain" />
      <span className="block pt-1 text-xs text-teal-700">Tap image to enlarge</span>
    </button>}
    {expanded && rendered && <div ref={imageDialogRef} role="dialog" aria-modal="true" aria-label="Enlarged clinical question image" tabIndex={-1} className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)setExpanded(false);}}>
      <button type="button" data-quiz-image-close className="absolute right-3 top-3 z-10 inline-flex min-h-11 items-center rounded-lg bg-white px-4 py-2 text-sm font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 sm:right-5 sm:top-5" onClick={()=>setExpanded(false)}>Close ✕</button>
      <img src={source} alt="Enlarged clinical question illustration" className="max-h-[80dvh] max-w-[96vw] object-contain sm:max-h-[85dvh]"/>
    </div>}
  </>;
};

// Keep response-format guidance consistent across Practice, Scored Quiz, and completed reviews.
const QuizFormatBadge: React.FC<{question:QuizQuestion}> = ({question}) => {
  const format=responseFormat(question);
  const {label,Icon}=format==='MULTI_SELECT'
    ? {label:'Select all that apply',Icon:ListChecks}
    : format==='ORDERED_RESPONSE'
      ? {label:'Ordered response',Icon:ListOrdered}
      : {label:'Single select',Icon:CircleDot};
  return <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-100 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-900" aria-label={`Response format: ${label}`}>
    <Icon className="h-3.5 w-3.5" aria-hidden="true"/>{label}
  </span>;
};

const QUIZ_FORMAT_LABELS: Record<string,string> = {
  ALL:'All Response Formats (Mixed)', SINGLE_SELECT:'Single Select',
  MULTI_SELECT:'Multiple Select', ORDERED_RESPONSE:'Ordered Response'
};

// Each dashboard card owns its own visible loading state; no Quiz progress bar.
const QuizCardPending: React.FC<{label:string; error?:string; onRetry?:()=>void}> = ({label,error,onRetry}) => (
  <div className="flex min-h-14 items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600" role={error?'alert':'status'} aria-live="polite">
    {error ? <XCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-rose-600"/> : <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin text-teal-700"/>}
    <span className="min-w-0 flex-1">{error || label}</span>
    {error && onRetry && <button type="button" className="min-h-9 shrink-0 rounded-lg border border-teal-200 bg-white px-2.5 font-bold text-teal-800" onClick={onRetry}>Retry</button>}
  </div>
);

// Keep response validation explicit at every submission boundary; the backend is authoritative.
const validQuizResponse = (q: QuizQuestion, value: string) => isValidResponse(q, value);
const quizAnswerText = (q: QuizQuestion, value: string): string => {
  const tokens=String(value||'').split(',').filter(Boolean);
  if(!tokens.length)return 'Not answered';
  const choices=tokens.map(letter => `${letter}. ${q.options[letter as keyof QuizQuestion['options']] || letter}`);
  return choices.join(responseFormat(q)==='ORDERED_RESPONSE'?' → ':'; ');
};

// Render the result under the boundary, not while creating its parent JSX.
const QuizResultContent: React.FC<{render:()=>React.ReactNode}>=({render})=>{
  useEffect(()=>{recordQuizDiagnostic('result-render','success');},[]);
  return <>{render()}</>;
};

export const QuizPage: React.FC<{user: SessionUser}> = ({user}) => {
  const bookmarks=useLearningBookmarks(user.employeeId);
  const [learningCache,setLearningCache]=useState<import('../types').QuizLearningAnalysis|null>(null);
  const [page,setPage] = useState<Page>('home');
  // Render the static clinical dashboard on the first React paint.
  // A separate lightweight request identifies any unfinished scored attempt;
  // analytics, approved units and clinical insight arrive later.
  const [home,setHome] = useState<QuizHomeData>({units:[],total:0,imageCount:0,leaderboard:[],
    activeAttempt:null,myProgress:{completedTests:0,questionsAnswered:0,accuracy:0,recent:[]},clinicalInsight:null});
  const [coreReady,setCoreReady] = useState(false);
  const [dashboardLoading,setDashboardLoading] = useState(true);
  const [dashboardError,setDashboardError] = useState('');
  const [homeLoading,setHomeLoading] = useState(true);
  const [selectedUnits,setSelectedUnits] = useState<string[]>([]);
  const [selectedFormat,setSelectedFormat] = useState('ALL');
  const [count,setCount] = useState(10);
  const [attempt,setAttempt] = useState<QuizAttempt | null>(null);
  const [question,setQuestion] = useState<QuizQuestion | null>(null);
  const [index,setIndex] = useState(0);
  const [selected,setSelected] = useState('');
  const [scoredBatch,setScoredBatch] = useState<QuizQuestion[]>([]);
  const [batchAnswers,setBatchAnswers] = useState<Record<string,string>>({});
  const batchAnswersRef=useRef<Record<string,string>>({});
  // Ref gate closes the double-tap window before React commits disabled controls.
  const scoredOperation=useRef(false);
  const [recovery,setRecovery]=useState<QuizRecovery|null>(()=>readQuizRecovery(user.employeeId));
  const recoveryRef=useRef(recovery);
  const [resultRevision,setResultRevision]=useState(0);
  const [batchMessage,setBatchMessage] = useState('');
  const prefetchedBatches = useRef<Record<string,Promise<QuizQuestion[]>>>({});
  const [practiceCorrect,setPracticeCorrect] = useState(0);
  const [practiceWrong,setPracticeWrong] = useState(0);
  const [practiceSubmitted,setPracticeSubmitted] = useState(false);
  const practiceGate=useRef(false),practiceAnswerGate=useRef(false),practiceAdvanceGate=useRef(false);
  const [practiceSeen,setPracticeSeen] = useState<string[]>([]);
  const [lastPracticeImageAt,setLastPracticeImageAt] = useState(0);
  const [practiceBatch,setPracticeBatch] = useState<QuizQuestion[]>([]);
  const [practiceBatchIndex,setPracticeBatchIndex] = useState(0);
  const [practiceExhausted,setPracticeExhausted] = useState(false);
  const [practiceNextMessage,setPracticeNextMessage] = useState('');
  const [results,setResults] = useState<QuizResult | null>(null);
  const [showQuestionReview,setShowQuestionReview] = useState(false);
  const [resultElapsed,setResultElapsed] = useState<number|null>(null);
  const [showUnitPerformance,setShowUnitPerformance] = useState(false);
  const [showFormatPerformance,setShowFormatPerformance] = useState(false);
  const [resultFilter,setResultFilter] = useState<'all'|'incorrect'|'correct'>('all');
  const [expandedReview,setExpandedReview] = useState<number|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [cancelTarget,setCancelTarget] = useState<string | null>(null);
  const [cancelError,setCancelError] = useState('');
  const [cancellingId,setCancellingId] = useState<string | null>(null);
  const [resumingId,setResumingId] = useState<string | null>(null);
  const [confirmBack,setConfirmBack] = useState(false);
  const [showHistory,setShowHistory] = useState(false);
  const [history,setHistory] = useState<QuizHistoryItem[]>([]);
  const [historyMore,setHistoryMore] = useState(false);
  const [historyBusy,setHistoryBusy] = useState(false);
  const historyRequest = useRef(false);
  const [insightImage,setInsightImage] = useState('');
  const [insightImageError,setInsightImageError] = useState('');
  const [insightImageExpanded,setInsightImageExpanded] = useState(false);
  const insightDialogRef = useAccessibleDialog({isOpen:insightImageExpanded&&Boolean(insightImage),onRequestClose:()=>setInsightImageExpanded(false),initialFocus:'[data-quiz-insight-close]'});
  const leaveDialogRef = useAccessibleDialog({isOpen:confirmBack,onRequestClose:()=>setConfirmBack(false),canClose:!busy,initialFocus:'[data-quiz-stay]'});
  const cancelDialogRef = useAccessibleDialog({isOpen:Boolean(cancelTarget),onRequestClose:()=>{setCancelTarget(null);setCancelError('');},canClose:!busy,initialFocus:'[data-quiz-keep]'});

  const practiceUnitCounts = useRef<Record<string,number>>({});
  const practiceFormatCounts = useRef<Record<string,number>>({});
  const imageCache = useRef<Map<string,Promise<string>>>(new Map());
  const imageSizes=useRef<Map<string,number>>(new Map());
  const imageDownloadQueue = useRef<Array<{run: () => void; background: boolean}>>([]);
  const imageDownloadsRunning = useRef(0);
  const [imageReady, setImageReady] = useState<Record<string, boolean>>({});
  const handleImageAvailability = useCallback((id: string, ready: boolean) => {
    setImageReady(previous => previous[id] === ready ? previous : {...previous, [id]: ready});
  }, []);
  const isCurrentImageReady = !question || question.questionType !== 'IMAGE' || imageReady[question.questionId] === true;
  const mounted = useRef(true);
  const homeEpoch=useRef(0);
  const practiceEpoch = useRef(0);
  const preparedPractice = useRef<{epoch:number;promise:Promise<PracticeGroup>} | null>(null);

  useEffect(() => {
    const insightId=home?.clinicalInsight?.insightId;
    let valid=true;
    setInsightImage('');setInsightImageError('');
    if(insightId) void ApiService.getClinicalInsightImage(insightId,JSON.stringify([home?.clinicalInsight?.imageFileId,home?.clinicalInsight?.updatedAt])).then(res=>{
      if(!valid)return;
      if(res.success&&res.data?.base64Data&&res.data?.mimeType) setInsightImage(`data:${res.data.mimeType};base64,${res.data.base64Data}`);
      else setInsightImageError(res.message||'Unable to load clinical insight image.');
    }).catch(e=>{if(valid)setInsightImageError(e instanceof Error?e.message:'Unable to load clinical insight image.');});
    return ()=>{valid=false;};
  }, [home?.clinicalInsight?.insightId,home?.clinicalInsight?.imageFileId,home?.clinicalInsight?.updatedAt]);

  const drainImageDownloads = useCallback(() => {
    while (imageDownloadsRunning.current < MAX_PARALLEL_QUIZ_IMAGES && imageDownloadQueue.current.length) {
      const item = imageDownloadQueue.current.shift();
      if (!item) break;
      imageDownloadsRunning.current += 1;
      item.run();
    }
  }, []);

  // Cache the pending Promise as well as completed images to deduplicate calls.
  // Foreground images enter ahead of queued preloads; every network request goes
  // through one two-slot queue (not just the prefetch requests).
  const invalidateImage = useCallback((q: QuizQuestion, id?: string) => {
    const key=`${user.employeeId}|${id || 'practice'}|${q.questionId}`;
    imageCache.current.delete(key);imageSizes.current.delete(key);
  }, [user.employeeId]);

  const getImage = useCallback((q: QuizQuestion, id?: string, background = false): Promise<string> => {
    const key = `${user.employeeId}|${id || 'practice'}|${q.questionId}`;
    const cache = imageCache.current;
    const cached = cache.get(key);
    if (cached) {cache.delete(key);cache.set(key,cached);return cached;}
    const promise = new Promise<string>((resolve, reject) => {
      const run = () => {
        void ApiService.getQuizImage(q.questionId, id).then(res => {
          if (!res.success || !res.data?.base64Data || !res.data?.mimeType) throw new Error(res.message || 'Image unavailable');
          return `data:${res.data.mimeType};base64,${res.data.base64Data}`;
        }).then(resolve, reject).finally(() => {
          imageDownloadsRunning.current = Math.max(0, imageDownloadsRunning.current - 1);
          drainImageDownloads();
        });
      };
      const work = {run, background};
      if (background) imageDownloadQueue.current.push(work);
      else {
        const nextBackground = imageDownloadQueue.current.findIndex(item => item.background);
        if (nextBackground < 0) imageDownloadQueue.current.push(work);
        else imageDownloadQueue.current.splice(nextBackground, 0, work);
      }
      drainImageDownloads();
    }).then(source=>{
      if(cache.get(key)===promise){
        imageSizes.current.set(key,source.length*2);
        let retained=[...imageSizes.current.values()].reduce((a,b)=>a+b,0);
        for(const old of cache.keys()){
          if(retained<=MAX_RETAINED_QUIZ_IMAGE_BYTES)break;
          const bytes=imageSizes.current.get(old);if(bytes===undefined||old===key)continue;
          cache.delete(old);imageSizes.current.delete(old);retained-=bytes;
        }
        if(retained>MAX_RETAINED_QUIZ_IMAGE_BYTES){cache.delete(key);imageSizes.current.delete(key);}
      }
      return source;
    }).catch(e => { if (cache.get(key) === promise) {cache.delete(key);imageSizes.current.delete(key);} throw e; });
    cache.set(key, promise);
    while (cache.size > MAX_CACHED_QUIZ_IMAGES) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);imageSizes.current.delete(oldest);
    }
    return promise;
  }, [user.employeeId, drainImageDownloads]);

  // Prefetch at most the next two IMAGE questions, never the whole question bank.
  const prefetchUpcomingImages = useCallback((questions: QuizQuestion[], currentIndex: number, id?: string) => {
    const upcoming = questions.slice(currentIndex + 1).filter(q => q.questionType === 'IMAGE').slice(0, 2);
    upcoming.forEach(q => { void getImage(q, id, true).catch(() => {}); });
  }, [getImage]);

  const refreshHome = useCallback(async (forceFresh = true) => {
    const epoch=++homeEpoch.current, current=()=>mounted.current&&homeEpoch.current===epoch;
    if (current()) { setHomeLoading(true); setDashboardLoading(true); setDashboardError(''); setCoreReady(false); }
    // Do not wait for the expensive Question Bank/leaderboard calculations to
    // resolve before exposing the page and Resume Unfinished Quiz control.
    const corePromise = ApiService.getQuizHomeCore(forceFresh).then(res => {
      if (!res.success || !res.data) throw new Error(res.message || 'Unable to check unfinished Quiz.');
      if (current()) {
        setHome(prev => ({...prev, activeAttempt:res.data!.activeAttempt}));
        setCoreReady(true);
        setHomeLoading(false);
      }
      return res.data;
    }).catch(err => {
      if (current()) { setCoreReady(false); setHomeLoading(false); setError(err?.message || 'Unable to check unfinished Quiz.'); }
      throw err;
    });
    const dashboardPromise = ApiService.getQuizHomeDashboard(forceFresh).then(res => {
      if (!res.success || !res.data) throw new Error(res.message || 'Quiz dashboard is unavailable.');
      if (current()) setHome(prev => ({...prev, ...res.data}));
      return res.data;
    }).catch(err => {
      if (current()) setDashboardError(err?.message || 'Unable to load Quiz summary.');
      throw err;
    }).finally(() => { if (current()) setDashboardLoading(false); });
    // Keep prior refresh callers awaiting both parts, but settle both even if
    // one fails. Every section can show its own retry without blanking the page.
    const [core,dashboard] = await Promise.allSettled([corePromise,dashboardPromise]);
    if (core.status==='rejected') throw core.reason;
    if (dashboard.status==='rejected') return {...home, activeAttempt:core.value.activeAttempt};
    return {...dashboard.value,activeAttempt:core.value.activeAttempt};
  }, []);
  useEffect(() => {
    mounted.current=true;
    void refreshHome(false).catch(e => {if(mounted.current)setError(String(e.message || e));});
    return () => { mounted.current=false;homeEpoch.current++;practiceEpoch.current+=1;imageDownloadQueue.current=[];imageCache.current.clear();imageSizes.current.clear(); };
  },[refreshHome]);

  const draftKey = (a:QuizAttempt) => `cne.quiz.batch.v1:${user.employeeId}:${a.attemptId}`;
  const clearDraft = (a:QuizAttempt) => {try{window.sessionStorage.removeItem(draftKey(a));}catch(_ignored){/* private-mode storage */}};
  const persistDraft=(a:QuizAttempt,answers:Record<string,string>)=>{try{window.sessionStorage.setItem(draftKey(a),JSON.stringify({start:a.committedCount,answers}));}catch(_ignored){/* storage unavailable; keep current RAM draft */}};
  const replaceBatchAnswers=(answers:Record<string,string>)=>{batchAnswersRef.current=answers;setBatchAnswers(answers);};
  const markRecovery=(id:string,phase:QuizRecovery['phase'])=>{const value={attemptId:id,phase};recoveryRef.current=value;writeQuizRecovery(user.employeeId,value);if(mounted.current)setRecovery(value);};
  const forgetRecovery=(id:string)=>{clearQuizRecovery(user.employeeId,id);if(recoveryRef.current?.attemptId===id)recoveryRef.current=null;if(mounted.current)setRecovery(old=>old?.attemptId===id?null:old);};
  const acceptResult=(data:unknown,id:string,startedAt?:string)=>{
    // A successful result response with matching ID confirms completion even
    // if optional review data is malformed. Never claim this on timeout.
    if(data&&typeof data==='object'&&(data as {attemptId?:unknown}).attemptId===id){
      const current=readQuizRecovery(user.employeeId)||recoveryRef.current;
      if(!current||current.attemptId===id||current.phase==='confirmed')markRecovery(id,'confirmed');
      clearDraft({attemptId:id} as QuizAttempt);forgetQuizStart(user.employeeId,id);
    }
    let result:QuizResult;
    try{result=validateQuizResult(data,id);}catch(e){recordQuizDiagnostic('result-render','invalid-response');throw e;}
    if(!mounted.current)return;
    setResults(result);setLearningCache(null);setResultElapsed(elapsedQuizSeconds(startedAt));setShowQuestionReview(false);setShowUnitPerformance(false);setShowFormatPerformance(false);setResultFilter('all');setExpandedReview(null);setResultRevision(n=>n+1);
    setAttempt(null);setScoredBatch([]);replaceBatchAnswers({});setQuestion(null);setBatchMessage('');setPage('result');
    prefetchedBatches.current={};
    setHome(prev=>({...prev,activeAttempt:prev.activeAttempt?.attemptId===id?null:prev.activeAttempt}));
  };


  const fetchBatch = useCallback((a:QuizAttempt,start:number):Promise<QuizQuestion[]> => {
    const key=`${a.attemptId}:${start}`;
    if(!prefetchedBatches.current[key]){
      const pending=ApiService.getQuizScoredBatch(a.attemptId,start).then(res=>{
        if(!res.success||!res.data||res.data.start!==start||res.data.total!==a.questionCount||!Array.isArray(res.data.questions)||res.data.questions.length!==Math.min(SCORED_BATCH_SIZE,a.questionCount-start)||res.data.questions.some((q,i)=>q?.questionId!==a.questionIds[start+i]))
          throw new Error(res.message||'Could not load scored questions.');
        return res.data.questions;
      }).catch(e=>{if(prefetchedBatches.current[key]===pending)delete prefetchedBatches.current[key];throw e;});
      prefetchedBatches.current[key]=pending;
    }
    return prefetchedBatches.current[key];
  },[]);

  const loadScoredBatch = useCallback(async(a:QuizAttempt) => {
    const start=a.committedCount;
    const startedAt=restoreQuizStart(user.employeeId,a.attemptId,a.startedAt);
    // Keep the confirmed starting point through batches and refreshes.
    a={...a,startedAt};
    if(startedAt)rememberQuizStart(user.employeeId,a.attemptId,startedAt);
    setAttempt(a);setQuestion(null);setScoredBatch([]);replaceBatchAnswers({});setPage('scored');
    setBusy(true);setError('');
    try{
      if(start>=a.questionCount){
        markRecovery(a.attemptId,'committed');
        const completed=await measureQuizAction('complete',()=>ApiService.completeQuizScored(a.attemptId));
        if(!completed.success||!completed.data)throw new Error(completed.message||'Could not confirm completion. Check the saved attempt.');
        acceptResult(completed.data,a.attemptId,a.startedAt);
        if(mounted.current)void refreshHome(false).catch(()=>{});return;
      }
      const questions=await fetchBatch(a,start);
      const draft:Record<string,string>={};
      try{
        const raw=window.sessionStorage.getItem(draftKey(a));
        if(raw){const data=JSON.parse(raw);if(data.start===start && data.answers && typeof data.answers==='object'){
          questions.forEach(q=>{const answer=data.answers[q.questionId];if(typeof answer==='string'&&isValidResponse(q,answer))draft[q.questionId]=normalizeResponse(q,answer);});
        }}
      }catch(_ignored){/* storage unavailable */}
      if(!mounted.current)return;
      setAttempt(a);setScoredBatch(questions);replaceBatchAnswers(draft);
      forgetRecovery(a.attemptId);
      setIndex(start);setQuestion(questions[0]);setSelected(draft[questions[0].questionId]||'');setPage('scored');setBatchMessage('');
      if(questions[0].questionType === 'IMAGE') void getImage(questions[0], a.attemptId).catch(() => {});
      prefetchUpcomingImages(questions, 0, a.attemptId);
      if(start+questions.length<a.questionCount){void fetchBatch(a,start+questions.length).catch(()=>{});}
    }catch(e){if(mounted.current){setError(String((e as Error).message||e));setQuestion(null);setScoredBatch([]);setPage('scored');}}
    finally{if(mounted.current)setBusy(false);}
  },[fetchBatch,refreshHome,user.employeeId,getImage,prefetchUpcomingImages]);

  const retryScoredBatch=async(a:QuizAttempt)=>{if(scoredOperation.current||busy)return;scoredOperation.current=true;try{await loadScoredBatch(a);}finally{scoredOperation.current=false;}};

  const beginScored = async() => {
    if(busy||scoredOperation.current||recovery?.phase==='pending'||recovery?.phase==='committed')return;
    scoredOperation.current=true;setBusy(true);setError('');setImageReady({});
    try{
      const res=await ApiService.startQuizScored(selectedUnits,count,selectedFormat);
      if(!res.success||!res.data)throw new Error(res.message || 'Could not start quiz.');
      if(!mounted.current)return;
      prefetchedBatches.current={};
      const startedAt=elapsedQuizSeconds(res.data.startedAt)!==null?res.data.startedAt!:new Date().toISOString();
      rememberQuizStart(user.employeeId,res.data.attemptId,startedAt);
      await loadScoredBatch({...res.data,startedAt});
    }catch(e){setError(String((e as Error).message||e));}
    finally{scoredOperation.current=false;if(mounted.current)setBusy(false);}
  };
  const resume = async(a:QuizAttempt) => {
    if(busy||resumingId||scoredOperation.current)return;
    scoredOperation.current=true;setBusy(true);setResumingId(a.attemptId);
    setImageReady({});
    prefetchedBatches.current={};
    try {
      // The cached Home state is advisory. Resume against the current committed offset
      // (another device may have advanced or cancelled the attempt).
      const live=await ApiService.getQuizHomeCore(true);
      if(!live.success||!live.data)throw new Error(live.message||'Unable to verify unfinished Quiz.');
      if(!mounted.current)return;
      setHome(prev=>({...prev,activeAttempt:live.data!.activeAttempt}));
      if(!live.data.activeAttempt||live.data.activeAttempt.attemptId!==a.attemptId)throw new Error('The unfinished Quiz changed. Check the dashboard and resume again.');
      await loadScoredBatch(live.data.activeAttempt);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally { scoredOperation.current=false;if(mounted.current){setBusy(false);setResumingId(null);} }
  };
  const cancelScored = async(id:string) => {
    if(busy||scoredOperation.current)return;
    scoredOperation.current=true;setBusy(true);setCancellingId(id);setError('');setCancelError('');
    try{
      const res=await ApiService.cancelQuizScored(id);
      if(!res.success)throw new Error(res.message||'Could not cancel the quiz.');
      clearDraft({attemptId:id} as QuizAttempt);forgetRecovery(id);forgetQuizStart(user.employeeId,id);
      if(!mounted.current)return;
      setAttempt(null);setQuestion(null);setScoredBatch([]);replaceBatchAnswers({});prefetchedBatches.current={};
      setPage('home');setCancelTarget(null);setHome(prev=>prev?{...prev,activeAttempt:null}:prev);
      setNotice('Scored quiz cancelled. It will not appear in the leaderboard.');
      try{await refreshHome(false);}catch(e){setError('Quiz cancelled, but the dashboard could not refresh. Reopen Quiz to reload your data.');}
    }catch(e){setCancelError((e as Error).message||'Cancellation failed.');}
    finally{scoredOperation.current=false;if(mounted.current){setBusy(false);setCancellingId(null);}}
  };
  const chooseScored = (choice:string) => {
    if(!question||!attempt||busy||scoredOperation.current||recovery?.phase==='pending'||!isCurrentImageReady)return;
    const answer=normalizeResponse(question,choice);
    const draft={...batchAnswersRef.current,[question.questionId]:answer};
    setSelected(answer);replaceBatchAnswers(draft);persistDraft(attempt,draft);
  };
  const chooseAnswer = (answer:string) => {
    if(!question || busy || !isCurrentImageReady || (page==='practice'&&practiceSubmitted))return;
    if(page==='scored')chooseScored(answer);else setSelected(normalizeResponse(question,answer));
  };
  const changeScoredQuestion = (position:number) => {
    if(!attempt||busy||scoredOperation.current)return;
    const relative=position-attempt.committedCount;
    if(relative<0||relative>=scoredBatch.length)return;
    const q=scoredBatch[relative];
    setImageReady(previous=>({...previous,[q.questionId]:false}));
    setQuestion(q);setIndex(position);setSelected(batchAnswersRef.current[q.questionId]||'');
    if(q.questionType === 'IMAGE') void getImage(q,attempt.attemptId).catch(()=>{});
    prefetchUpcomingImages(scoredBatch,relative,attempt.attemptId);
    setError('');
  };
  const submitScoredBatch = async() => {
    if(!attempt||busy||scoredOperation.current||recovery?.phase==='pending'||scoredBatch.length===0)return;
    const answers=scoredBatch.map(q=>batchAnswersRef.current[q.questionId]||'');
    if(!isCurrentImageReady){setError('Please wait for the clinical image to load before submitting.');return;}
    if(answers.some((x,i)=>!validQuizResponse(scoredBatch[i],x))){
      setError('Answer all questions in this batch before submitting.');return;
    }
    scoredOperation.current=true;
    persistDraft(attempt,batchAnswersRef.current);markRecovery(attempt.attemptId,'pending');
    setBusy(true);setError('');
    setBatchMessage(batchMessages[Math.floor(attempt.committedCount/SCORED_BATCH_SIZE)%batchMessages.length]);
    try{
      const res=await measureQuizAction('save',()=>ApiService.saveQuizScoredBatch(attempt.attemptId,attempt.committedCount,answers));
      if(!res.success||!res.data||res.data.saved!==true)throw new Error(res.message||'Save was not confirmed. Check the saved attempt before retrying.');
      const committed=res.data.committedCount;
      if(!Number.isInteger(committed)||committed<attempt.committedCount+answers.length||committed>attempt.questionCount||(committed<attempt.questionCount&&committed%SCORED_BATCH_SIZE!==0)){recordQuizDiagnostic('save','invalid-response');throw new Error('Saved position could not be confirmed. Check the saved attempt.');}
      const updated={...attempt,committedCount:committed,answeredCount:committed,
        answers:{...attempt.answers,...Object.fromEntries(scoredBatch.map((q,i)=>[q.questionId,answers[i]]))}};
      clearDraft(attempt);markRecovery(attempt.attemptId,'committed');
      if(!mounted.current)return;
      delete prefetchedBatches.current[`${attempt.attemptId}:${attempt.committedCount}`];
      setAttempt(updated);replaceBatchAnswers({});setQuestion(null);setScoredBatch([]);
      await loadScoredBatch(updated);
    }catch(e){if(mounted.current){setError(String((e as Error).message||e));setBatchMessage('');}}
    finally{scoredOperation.current=false;if(mounted.current)setBusy(false);}
  };
  const loadPracticeGroup = useCallback(async(exclude:string[],loadedCount:number,imageAt:number,epoch:number,unitCounts:Record<string,number>):Promise<PracticeGroup> => {
    const res=await ApiService.getQuizPracticeBatch(selectedUnits,exclude.slice(-400),loadedCount,imageAt,unitCounts,selectedFormat,practiceFormatCounts.current);
    if(!res.success||!res.data)throw new Error(res.message||'Unable to load practice questions.');
    if(practiceEpoch.current!==epoch)throw new Error('Practice session changed.');
    return res.data;
  },[selectedUnits,selectedFormat]);
  const prefetchPracticeGroup = useCallback((exclude:string[],loadedCount:number,imageAt:number,epoch:number,unitCounts:Record<string,number>) => {
    const promise=loadPracticeGroup(exclude,loadedCount,imageAt,epoch,unitCounts);
    preparedPractice.current={epoch,promise};
    setPracticeNextMessage('Preparing the next group…');
    void promise.then(group=>{
      if(practiceEpoch.current!==epoch||preparedPractice.current?.promise!==promise)return;
      if(!group.questions.length)setPracticeExhausted(true);
      setPracticeNextMessage(group.questions.length?'Next group ready':'No additional questions after this group.');
      const first=group.questions[0];if(first?.questionType==='IMAGE')void getImage(first,undefined,true).catch(()=>{});
      prefetchUpcomingImages(group.questions,0);
    }).catch(e=>{
      if(practiceEpoch.current===epoch&&preparedPractice.current?.promise===promise){
        preparedPractice.current=null;
        setPracticeNextMessage((e as Error).message||'Could not prepare the next group. Retry.');
      }
    });
  },[getImage,loadPracticeGroup,prefetchUpcomingImages]);
  const beginPractice=async() => {
    if(busy||practiceGate.current)return;
    practiceGate.current=true;practiceAnswerGate.current=false;
    const epoch=++practiceEpoch.current;
    practiceFormatCounts.current={};
    setImageReady({});
    preparedPractice.current=null;
    setBusy(true);setError('');setPracticeNextMessage('');
    try{
      const group=await loadPracticeGroup([],0,0,epoch,{});
      if(!group.questions.length)throw new Error('No approved questions are available in the selected units.');
      const first=group.questions[0],ids=group.questions.map(q=>q.questionId);
      practiceUnitCounts.current=group.unitCounts;practiceFormatCounts.current=group.formatCounts||{};
      setPracticeBatch(group.questions);setPracticeBatchIndex(0);setPracticeExhausted(group.exhausted);
      setQuestion(first);setPracticeSeen(ids);setLastPracticeImageAt(group.lastImageAt);
      if(first.questionType==='IMAGE') void getImage(first).catch(()=>{});
      prefetchUpcomingImages(group.questions,0);
      setPracticeCorrect(0);setPracticeWrong(0);setPracticeSubmitted(false);setSelected('');setPage('practice');
      if(!group.exhausted)prefetchPracticeGroup(ids,ids.length,group.lastImageAt,epoch,{...group.unitCounts});
      else setPracticeNextMessage('All available questions loaded.');
    }catch(e){if(practiceEpoch.current===epoch)setError((e as Error).message);}
    finally{practiceGate.current=false;if(practiceEpoch.current===epoch)setBusy(false);}
  };
  const startRevision=async(ids:string[])=>{
    if(busy||practiceGate.current||!ids.length)return {success:false,message:'Questions are already being loaded or no questions selected.'};
    practiceGate.current=true;practiceAnswerGate.current=false;
    const epoch=++practiceEpoch.current;preparedPractice.current=null;setBusy(true);setError('');setImageReady({});
    try{const response=await ApiService.getQuizRevisionQuestions(ids.slice(0,50));if(!response.success||!response.data)throw new Error(response.message||'Revision unavailable.');
      if(practiceEpoch.current!==epoch||!mounted.current)return {success:false,message:'Retrieval was cancelled.'};
      const list=response.data.questions;if(!list.length)throw new Error('None of the selected questions are currently approved and available.');
      setPracticeBatch(list);setPracticeBatchIndex(0);setPracticeExhausted(true);setPracticeSeen(list.map(q=>q.questionId));setQuestion(list[0]);setSelected('');setPracticeCorrect(0);setPracticeWrong(0);setPracticeSubmitted(false);setPage('practice');
      setPracticeNextMessage(response.data.unavailable?`${response.data.unavailable} unavailable question(s) excluded. Current approved versions are used.`:'Revision uses current approved versions; historical scores are unchanged.');
      prefetchUpcomingImages(list,0);return {success:true,message:''};
    }catch(e){const message=(e as Error).message;if(practiceEpoch.current===epoch)setError(message);return {success:false,message};}finally{practiceGate.current=false;if(practiceEpoch.current===epoch)setBusy(false);}
  };
  const submitPractice=() => {
    if(!question||!validQuizResponse(question,selected)||practiceSubmitted||practiceAnswerGate.current||!isCurrentImageReady)return;
    practiceAnswerGate.current=true;
    const correct=isCorrectResponse(question,selected);
    if(correct)setPracticeCorrect(n=>n+1);else setPracticeWrong(n=>n+1);
    setPracticeSubmitted(true);
  };
  const finishPractice=() => {
    practiceEpoch.current+=1;preparedPractice.current=null;
    setPracticeBatch([]);setPracticeBatchIndex(0);setPracticeExhausted(false);setPracticeSeen([]);
    setQuestion(null);setSelected('');setPracticeSubmitted(false);
    setPracticeNextMessage('');setBusy(false);setError('');setPage('home');
    setNotice('Practice finished. No practice answers or scores were saved.');
  };
  const advancePractice=async() => {
    if(!question||!practiceSubmitted||busy||practiceAdvanceGate.current||!practiceAnswerGate.current)return;
    practiceAdvanceGate.current=true;
    const nextIndex=practiceBatchIndex+1;
    // Local movement: zero Google Apps Script requests between prefetched questions.
    if(nextIndex<practiceBatch.length){
      setImageReady(previous=>({...previous,[practiceBatch[nextIndex].questionId]:false}));
      setPracticeBatchIndex(nextIndex);setQuestion(practiceBatch[nextIndex]);
      const upcoming=practiceBatch[nextIndex];
      if(upcoming.questionType==='IMAGE')void getImage(upcoming).catch(()=>{});
      prefetchUpcomingImages(practiceBatch,nextIndex);
      setSelected('');setPracticeSubmitted(false);practiceAnswerGate.current=false;practiceAdvanceGate.current=false;
      return;
    }
    const epoch=practiceEpoch.current;
    setBusy(true);
    try{
      const pending=preparedPractice.current?.epoch===epoch?preparedPractice.current.promise:null;
      const group=pending?await pending:await loadPracticeGroup(practiceSeen,practiceSeen.length,lastPracticeImageAt,epoch,{...practiceUnitCounts.current});
      if(practiceEpoch.current!==epoch)return;
      if(!group.questions.length){setPracticeExhausted(true);setPracticeNextMessage('You have reached the end of the available questions.');return;}
      const ids=[...practiceSeen,...group.questions.map(q=>q.questionId)];
      practiceUnitCounts.current=group.unitCounts;practiceFormatCounts.current=group.formatCounts||{};
      setPracticeBatch(group.questions);setPracticeBatchIndex(0);setPracticeExhausted(group.exhausted);
      setImageReady(previous=>({...previous,[group.questions[0].questionId]:false}));
      setQuestion(group.questions[0]);setSelected('');setPracticeSubmitted(false);practiceAnswerGate.current=false;
      if(group.questions[0].questionType==='IMAGE')void getImage(group.questions[0]).catch(()=>{});
      prefetchUpcomingImages(group.questions,0);
      setPracticeSeen(ids);setLastPracticeImageAt(group.lastImageAt);
      preparedPractice.current=null;
      if(!group.exhausted)prefetchPracticeGroup(ids,ids.length,group.lastImageAt,epoch,{...group.unitCounts});
      else setPracticeNextMessage('All available questions loaded.');
    }catch(e){
      if(practiceEpoch.current===epoch){
        preparedPractice.current=null;
        setPracticeNextMessage((e as Error).message||'Could not load the next group. Retry.');
      }
    }finally{practiceAdvanceGate.current=false;if(practiceEpoch.current===epoch)setBusy(false);}
  };

  const fetchHistory = async (offset: number) => {
    if(historyRequest.current) return;
    historyRequest.current=true;
    setHistoryBusy(true);setError('');
    try {
      const response = await ApiService.getQuizMyHistory(offset);
      if(!response.success || !response.data)throw new Error(response.message || 'Could not load scored-quiz history.');
      if(!mounted.current)return;
      setHistory(old => offset===0?response.data!.items:[...old,...response.data!.items]);
      setHistoryMore(response.data.hasMore);
      setShowHistory(true);
    } catch(e) {if(mounted.current)setError((e as Error).message || 'Could not load quiz history.');}
    finally {historyRequest.current=false;if(mounted.current)setHistoryBusy(false);}
  };
  const openCompletedResult = async (id:string) => {
    if(busy||scoredOperation.current)return;
    scoredOperation.current=true;setBusy(true);setError('');
    try {
      const res = await measureQuizAction('recover-result',()=>ApiService.getQuizScoredResult(id));
      if(!res.success || !res.data)throw new Error(res.message || 'Result unavailable.');
      acceptResult(res.data,id);
    }catch(e){if(mounted.current)setError((e as Error).message||'Result unavailable.');}
    finally{scoredOperation.current=false;if(mounted.current)setBusy(false);}
  };
  const recoverSavedAttempt=async(id:string)=>{
    if(busy||scoredOperation.current)return;
    scoredOperation.current=true;setBusy(true);setError('');
    try{
      // Only an explicit recovery action performs this read. Never send answers
      // again if the attempt has completed, or trust an expired Home cache.
      const result=await measureQuizAction('recover-result',()=>ApiService.getQuizScoredResult(id));
      if(result.success&&result.data){acceptResult(result.data,id);if(mounted.current)void refreshHome(false).catch(()=>{});return;}
      if(recovery?.phase==='confirmed'||result.errorCode!=='QUIZ_NOT_COMPLETED')throw new Error(result.message||'Could not check the saved result. Try again.');
      const live=await measureQuizAction('recover-status',()=>ApiService.getQuizHomeCore(true));
      if(!live.success||!live.data)throw new Error(live.message||'Could not check saved answers.');
      if(!mounted.current)return;
      setHome(prev=>({...prev,activeAttempt:live.data!.activeAttempt}));
      if(live.data.activeAttempt?.attemptId!==id){forgetRecovery(id);setPage('home');throw new Error('No matching unfinished Quiz was found. Check My History or contact the administrator. No answers were resubmitted.');}
      prefetchedBatches.current={};setImageReady({});await loadScoredBatch(live.data.activeAttempt);
    }catch(e){if(mounted.current)setError((e as Error).message||'Unable to check the saved attempt.');}
    finally{scoredOperation.current=false;if(mounted.current)setBusy(false);}
  };
  const goHome=() => {if(page==='result'&&results)forgetRecovery(results.attemptId);practiceEpoch.current++;preparedPractice.current=null;setPage('home');setResults(null);setQuestion(null);setError('');setConfirmBack(false);void refreshHome(false).catch(e=>setError((e as Error).message));};
  const resetHome=() => {
    if(busy||scoredOperation.current)return;
    if(page==='scored' && Object.keys(batchAnswers).length>0){setConfirmBack(true);return;}
    goHome();
  };
  const batchAnswered=scoredBatch.filter(q=>Boolean(batchAnswers[q.questionId]&&validQuizResponse(q,batchAnswers[q.questionId]))).length;
  const batchRemaining=scoredBatch.length-batchAnswered;
  const allUnitNames=home?.units.map(u=>u.name)||[];
  const available=home?.units.reduce((n,u)=>n+(!selectedUnits.length||selectedUnits.includes(u.name)?u.available:0),0)||0;
  const quizMaxWidth =
    page === 'home'
      ? 'max-w-[1440px]'
      : page === 'scored-setup' || page === 'practice-setup'
      ? 'max-w-[1200px]'
      : page === 'scored' || page === 'practice'
      ? 'max-w-[900px]'
      : 'max-w-[1100px]';

  return <section className={`mx-auto w-full min-w-0 ${quizMaxWidth} ${page==='practice'?'space-y-3 sm:space-y-4':'space-y-4 sm:space-y-5'} pb-[calc(2rem+env(safe-area-inset-bottom))]`} aria-label="Quiz">
    <PageHeader title="Quiz & Clinical Learning" icon={<ShieldCheck className="h-3.5 w-3.5"/>} endIcon={<HeartPulse className="h-5 w-5"/>} decorative={page!=='practice'&&page!=='scored'} actions={page!=='home'&&page!=='practice'?<button type="button" onClick={resetHome} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white/90 px-3.5 py-2.5 text-xs font-bold text-teal-800 shadow-sm transition hover:border-teal-400 hover:bg-white hover:shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:cursor-wait disabled:opacity-50"><ChevronLeft className="h-4 w-4"/> Back to Quiz</button>:undefined}/>
    {page==='practice'&&<section aria-label="Current Practice Session" className="rounded-xl border border-teal-100 bg-white px-3 py-2 shadow-sm sm:px-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-5 sm:gap-x-4" aria-live="polite" aria-atomic="true">
        <h2 className="mr-1 whitespace-nowrap text-[11px] font-semibold text-slate-700">Current Practice Session</h2>
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-slate-600"><strong className="tabular-nums font-bold text-slate-900">{practiceCorrect+practiceWrong}</strong> Answered</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-emerald-700"><strong className="tabular-nums font-bold">{practiceCorrect}</strong> Correct</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-rose-700"><strong className="tabular-nums font-bold">{practiceWrong}</strong> Wrong</span>
        <span className="ml-auto whitespace-nowrap text-[10px] text-slate-400">Not saved</span>
      </div>
    </section>}
    {page==='scored'&&attempt&&question&&<section aria-label="Scored Quiz progress" className="space-y-2 rounded-xl border border-teal-100 bg-white px-3 py-2.5 shadow-sm sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <h2 className="font-bold text-slate-800">Scored Quiz · Batch {Math.floor(attempt.committedCount/SCORED_BATCH_SIZE)+1}/{Math.ceil(attempt.questionCount/SCORED_BATCH_SIZE)}</h2><QuizElapsedTime key={attempt.attemptId} startedAt={attempt.startedAt}/>
        <span className="font-semibold tabular-nums text-teal-800">{batchAnswered}/{scoredBatch.length} answered <span className="font-normal text-slate-500">· {attempt.committedCount} saved</span></span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Scored Quiz answer progress" aria-valuemin={0} aria-valuemax={attempt.questionCount} aria-valuenow={Math.min(attempt.questionCount,attempt.committedCount+batchAnswered)}>
        <div className="h-full rounded-full bg-teal-600 transition-all" style={{width:`${attempt.questionCount ? Math.min(100,Math.round((attempt.committedCount+batchAnswered)/attempt.questionCount*100)) : 0}%`}}/>
      </div>
    </section>}
    {(page==='home'||page==='scored'||page==='scored-setup')&&recovery&&<div role="status" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
      <p className="font-bold">{recovery.phase==='confirmed'?'Your Quiz has been completed':recovery.phase==='committed'?'Your last batch was confirmed saved':'Check the saved Quiz attempt'}</p>
      <p>{recovery.phase==='confirmed'?'Open the saved result without submitting again.':recovery.phase==='committed'?'Check the saved position or finish the attempt if all answers were saved.':'The last save or submission has not been confirmed here. Check its status before submitting again.'}</p>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void recoverSavedAttempt(recovery.attemptId)} className="min-h-11 rounded-lg bg-teal-700 px-3 py-2 font-bold text-white disabled:opacity-50">{recovery.phase==='confirmed'?'Retry Result':'Check saved attempt'}</button>{recovery.phase==='confirmed'&&<button type="button" disabled={busy} onClick={()=>forgetRecovery(recovery.attemptId)} className="min-h-11 rounded-lg border px-3 py-2 font-bold">Dismiss</button>}</div>
    </div>}
    {error&&home&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    {notice&&<ToastLayer><TimedToast key={notice} duration={TOAST_DURATION.success} onDismiss={()=>setNotice('')} className="flex items-start gap-2 rounded-xl border border-teal-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-xl">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true"/>
      <span role="status" className="flex-1">{notice}</span>
      <button type="button" aria-label="Dismiss notification" onClick={()=>setNotice('')} className="rounded-md p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><XCircle className="h-4 w-4"/></button>
    </TimedToast></ToastLayer>}
    {page === 'home' && !coreReady && !homeLoading && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      Unable to verify unfinished Quiz. <button type="button" className="font-bold underline" onClick={() => void refreshHome().catch(() => {})}>Retry</button>
    </div>}
    {page==='home'&&<>
      <div className="grid items-start gap-4 xl:grid-cols-12">
        <div className="min-w-0 space-y-4 xl:col-span-8">
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="group rounded-2xl border border-teal-200 bg-white p-4 text-left shadow-sm transition hover:border-teal-500 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-55" disabled={!coreReady || dashboardLoading || !!dashboardError || !!home.activeAttempt || busy} onClick={()=>{setSelectedUnits([]);setCount(10);setPage('scored-setup');}}>
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><ClipboardCheck className="h-5 w-5"/></div>
              <h2 className="font-bold text-slate-900">Scored Quiz</h2><p className="mt-1 min-h-9 text-xs leading-relaxed text-slate-500">1–50 approved questions · marks and explanations.</p>
              {(dashboardLoading || homeLoading || dashboardError) && <div className="my-2"><QuizCardPending label="Checking scored quiz availability…" error={dashboardError}/></div>}
              <span className="mt-3 inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white">Start Scored Quiz <ChevronRight className="h-3.5 w-3.5"/></span>
            </button>
            <button type="button" className="group rounded-2xl border border-violet-200 bg-white p-4 text-left shadow-sm transition hover:border-violet-500 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60" disabled={!coreReady || dashboardLoading || !!dashboardError || !!home.activeAttempt || busy} onClick={()=>{setSelectedUnits([]);setPage('practice-setup');}}>
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><BookOpenCheck className="h-5 w-5"/></div>
              <h2 className="font-bold text-slate-900">Practice Quiz</h2><p className="mt-1 min-h-9 text-xs leading-relaxed text-slate-500">Instant feedback · no scores or answers stored.</p>
              {(dashboardLoading || homeLoading || dashboardError) && <div className="my-2"><QuizCardPending label="Checking practice quiz availability…" error={dashboardError}/></div>}
              <span className="mt-3 inline-flex items-center gap-1 rounded-lg border border-violet-500 px-3 py-2 text-xs font-bold text-violet-700">Start Practice <ChevronRight className="h-3.5 w-3.5"/></span>
            </button>
          </div>
          {homeLoading && <QuizCardPending label="Checking unfinished scored Quiz…"/>}
          {home.activeAttempt&&<div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Hourglass className="h-5 w-5"/></div>
              <div><h3 className="font-bold text-slate-900">Resume Unfinished Quiz</h3><p className="text-xs text-slate-600">{home.activeAttempt.answeredCount} of {home.activeAttempt.questionCount} answers saved</p></div></div>
              <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50" onClick={()=>void resume(home.activeAttempt!)}>{resumingId===home.activeAttempt.attemptId?<><Loader2 className="h-3.5 w-3.5 animate-spin"/> Resuming Quiz…</>:"Resume Quiz"}</button>
              <button type="button" disabled={busy} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50" onClick={()=>{setCancelError('');setCancelTarget(home.activeAttempt!.attemptId);}}>Cancel Quiz</button></div></div>
          </div>}
          <div className="overflow-hidden rounded-2xl border border-teal-100 bg-white shadow-sm">
            <div className="border-b border-teal-100 bg-teal-50/60 px-4 py-3 sm:px-5"><h2 className="flex items-center gap-2 font-bold text-slate-900"><Lightbulb className="h-5 w-5 text-teal-700"/>Today's Clinical Insight</h2></div>
            {dashboardLoading || dashboardError ? <div className="p-3"><QuizCardPending label="Loading clinical insight…" error={dashboardError} onRetry={() => void refreshHome().catch(() => {})}/></div> : home.clinicalInsight ? <div className="p-3 sm:p-4">
              {insightImage ? <button type="button" className="block w-full overflow-hidden rounded-xl border border-teal-100 bg-slate-50" aria-label="Enlarge today's clinical insight poster" onClick={()=>setInsightImageExpanded(true)}><img src={insightImage} alt="Today's clinical nursing educational poster with embedded explanation" className="mx-auto max-h-[510px] w-full object-contain"/></button>
                : insightImageError ? <div role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{insightImageError}</div>
                  : <div role="status" className="flex flex-col items-center gap-2 py-16 text-slate-500"><Loader2 className="h-7 w-7 animate-spin text-teal-600"/><span className="text-xs">Loading today's insight…</span></div>}
            </div> : <p className="p-5 text-sm text-slate-500">Today's image will appear after the admin activates an insight in the image library.</p>}
          </div>
          {insightImageExpanded&&insightImage&&<div ref={insightDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Enlarged daily clinical insight" className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4" onMouseDown={e=>{if(e.target===e.currentTarget)setInsightImageExpanded(false);}}><button type="button" data-quiz-insight-close onClick={()=>setInsightImageExpanded(false)} className="absolute right-3 top-3 inline-flex min-h-11 items-center rounded-lg bg-white px-4 py-2 text-sm font-bold sm:right-4 sm:top-4">Close ✕</button><img src={insightImage} alt="Enlarged clinical nursing infographic" className="max-h-[85dvh] max-w-[96vw] object-contain"/></div>}
        </div>
        <aside className="min-w-0 space-y-4 xl:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="mb-4 flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Trophy className="h-5 w-5 text-amber-500"/> Top 5 Leaderboard</h2><span className="text-[10px] text-slate-500">Last 30 days</span></div>
            {dashboardLoading || dashboardError ? <QuizCardPending label="Loading leaderboard…" error={dashboardError} onRetry={() => void refreshHome().catch(() => {})}/> : home.leaderboard.length?<ol className="space-y-2">{home.leaderboard.map(p=><li key={`${p.rank}-${p.name}`} className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${p.rank===1?'bg-amber-100 text-amber-800':p.rank===2?'bg-slate-200 text-slate-700':p.rank===3?'bg-orange-100 text-orange-800':'bg-white text-slate-600'}`}>#{p.rank}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-slate-900">{p.name}</span><span className="block text-[10px] text-slate-500">{p.answered} unique answered</span></span><span className="shrink-0 text-xs font-bold text-teal-800">{p.accuracy.toFixed(1)}%</span></li>)}</ol>:<div className="flex flex-col items-center gap-2 py-8 text-center"><Medal className="h-9 w-9 text-slate-300"/><p className="text-sm font-semibold text-slate-700">Leaderboard awaits its first achievers</p><p className="max-w-48 text-xs text-slate-500">Completed scored quizzes will appear here.</p></div>}
            <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">Ranked by unique questions answered, then accuracy. Practice attempts never count.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-bold text-slate-900"><Activity className="h-5 w-5 text-teal-700"/> My Progress</h2><span className="text-[11px] text-slate-500">Scored quizzes only</span></div>
            {dashboardLoading || dashboardError ? <QuizCardPending label="Loading My Progress…" error={dashboardError} onRetry={() => void refreshHome().catch(() => {})}/> : <>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {([{label:'Completed Tests',value:home.myProgress?.completedTests??0,Icon:Award},{label:'Questions Answered',value:home.myProgress?.questionsAnswered??0,Icon:ClipboardCheck},{label:'Overall Accuracy',value:`${(home.myProgress?.accuracy??0).toFixed(1)}%`,Icon:Target}]).map(stat=><div className="min-w-0 rounded-xl bg-slate-50 p-3" key={stat.label}><stat.Icon className="mb-2 h-4 w-4 text-teal-700"/><p className="text-lg font-extrabold text-slate-900 sm:text-2xl">{stat.value}</p><p className="text-[10px] font-medium leading-4 text-slate-500 sm:text-xs">{stat.label}</p></div>)}
            </div>
            <div className="mt-4 flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-slate-700">Recent completed tests</h3><button type="button" className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-100 active:bg-teal-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 disabled:cursor-not-allowed disabled:opacity-60" disabled={historyBusy||!(home.myProgress?.completedTests)} aria-busy={historyBusy&&!showHistory} aria-expanded={showHistory} onClick={()=>showHistory?setShowHistory(false):void fetchHistory(0)}>{historyBusy&&!showHistory?<><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin"/>Loading…</>:<><History aria-hidden="true" className="h-3.5 w-3.5"/>{showHistory?'Hide history':'View history'}</>}</button></div>
            <div className="mt-2 space-y-2">{(showHistory?history:home.myProgress?.recent||[]).length?(showHistory?history:home.myProgress!.recent).map(r=><button type="button" key={r.attemptId} disabled={busy} onClick={()=>void openCompletedResult(r.attemptId)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50"><span className="flex min-w-0 items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0 text-slate-400"/><span className="truncate">{r.completedAt?formatEventTimestampIST(r.completedAt): 'Completed test'} · {r.correct}/{r.total} correct</span></span><strong className="shrink-0 text-teal-800">{r.percentage.toFixed(1)}%</strong></button>):<p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Your completed scored quizzes will appear here.</p>}
              {showHistory&&historyMore&&<button type="button" disabled={historyBusy} aria-busy={historyBusy} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 active:bg-teal-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 disabled:cursor-not-allowed disabled:opacity-60" onClick={()=>void fetchHistory(history.length)}>{historyBusy?<><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin"/>Loading…</>:'Load more results'}</button>}
            </div></>}
            {page==='home'&&<LearningAnalysis cache={learningCache} setCache={setLearningCache} bookmarks={bookmarks.ids} bookmarkTitles={bookmarks.titles} onPractice={startRevision} busy={busy||!coreReady||Boolean(home.activeAttempt)} onRemoveBookmark={bookmarks.toggle}/>}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><h2 className="mb-3 text-sm font-bold text-slate-900">Approved Question Bank</h2>
            {dashboardLoading || dashboardError ? <QuizCardPending label="Loading approved question summary…" error={dashboardError} onRetry={() => void refreshHome().catch(() => {})}/> : <><div className="grid grid-cols-3 gap-2">{[{value:home.total,label:'MCQs'},{value:home.units.length,label:'Units'},{value:home.imageCount,label:'Images'}].map(s=><div key={s.label} className="rounded-lg bg-slate-50 px-2 py-2.5 text-center"><p className="text-lg font-extrabold text-teal-800">{s.value}</p><p className="text-[10px] text-slate-500">{s.label}</p></div>)}</div><p className="mt-2 text-[11px] text-slate-500">Only clinically approved questions are available. Drafts are excluded.</p></>}</div>
        </aside>
      </div>
    </>}

    {(page==='scored-setup'||page==='practice-setup')&&home&&<div className="mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-teal-100 bg-gradient-to-r from-teal-50 via-white to-sky-50 px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2"><span className="rounded-lg bg-teal-700 p-2 text-white">{page==='scored-setup'?<ClipboardCheck className="h-4 w-4"/>:<BookOpenCheck className="h-4 w-4"/>}</span><div><h2 className="text-base font-extrabold text-slate-900">{page==='scored-setup'?'Scored Quiz':'Practice Quiz'} Setup</h2><p className="text-xs text-slate-600">Tap a section to change your selection.</p></div></div>
      </div>
      <div className="space-y-3 px-3 py-3 sm:px-4 sm:py-4">
        {(page==='scored-setup' ? ['count','format','units'] : ['format','units']).map((section,order)=> (
          <details key={section} className="group rounded-xl border border-slate-200 bg-white shadow-sm open:border-teal-200 open:bg-teal-50/30">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-extrabold text-teal-800">{order+1}</span>
              <span className="min-w-0 flex-1"><span className="block font-bold text-slate-900">{section==='count'?'Number of Questions':section==='format'?'Response Format':'Select Units'}</span>
              <span className="block truncate text-xs text-teal-800">{section==='count'?`${count} questions`:section==='format'?(QUIZ_FORMAT_LABELS[selectedFormat]||'All Response Formats'):selectedUnits.length?`${selectedUnits.length} units selected · ${selectedUnits.slice(0,2).join(', ')}${selectedUnits.length>2?'…':''}`:'All Units'}</span></span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"/>
            </summary>
            <div className="border-t border-slate-200 px-3 py-3">
              {section==='count'&&<section aria-label="Step 1 - Number of questions" className="space-y-3">
                <div className="grid grid-cols-5 gap-1.5">{[10,20,30,40,50].map(n=><button type="button" key={n} onClick={()=>setCount(n)} aria-pressed={count===n} className={`min-h-10 rounded-lg border px-1 text-sm font-bold transition ${count===n?'border-teal-600 bg-teal-50 text-teal-800 ring-1 ring-teal-600':'border-slate-200 bg-white text-slate-600 hover:border-teal-300'}`}>{n}</button>)}</div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Custom (1–50)<input aria-label="Custom number of questions" className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-2 text-base font-semibold text-slate-900" type="number" min={1} max={50} value={count} onChange={e=>setCount(Math.max(1,Math.min(50,Number(e.target.value)||1)))}/></label>
              </section>}
              {section==='format'&&<fieldset aria-label="Response Format"><div className="grid gap-2 sm:grid-cols-2">{[['ALL','All Response Formats (Mixed)'],['SINGLE_SELECT','Single Select'],['MULTI_SELECT','Multiple Select'],['ORDERED_RESPONSE','Ordered Response']].map(([key,label])=><label key={key} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><input type="radio" name="quiz-response-format" checked={selectedFormat===key} onChange={()=>setSelectedFormat(key)} className="accent-teal-700"/>{label}</label>)}</div></fieldset>}
              {section==='units'&&<fieldset aria-label="Select Units" className="space-y-2">
                <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-teal-100 bg-teal-50 p-2.5 text-sm font-semibold text-slate-800"><input type="checkbox" className="accent-teal-700" checked={!selectedUnits.length} onChange={()=>setSelectedUnits([])}/> All Units <span className="ml-auto text-xs font-normal text-teal-700">Default</span></label>
                <div className="grid max-h-52 gap-1.5 overflow-y-auto sm:grid-cols-2">{home.units.map(u=><label key={u.name} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-100 bg-white p-2.5 text-sm hover:bg-slate-50"><input type="checkbox" className="accent-teal-700" checked={selectedUnits.includes(u.name)} onChange={e=>setSelectedUnits(prev=>e.target.checked?(prev.length===allUnitNames.length-1?[]:[...prev,u.name]):prev.length===0?allUnitNames.filter(x=>x!==u.name):prev.filter(x=>x!==u.name))}/><span className="min-w-0 flex-1 text-slate-700">{u.name}</span><span className="text-xs text-slate-500">{u.available}</span></label>)}</div>
              </fieldset>}
            </div>
          </details>
        ))}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center justify-between gap-2 text-sm"><span className="font-bold text-slate-800">Your assessment</span><span className="font-bold text-teal-700">{page==='scored-setup'?`${count} questions`:'Practice mode'}</span></div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{available} clinically approved questions available. {page==='practice-setup'?'Answers and scores are not stored.':'Answer locally, then permanently submit each batch of up to 10 questions. Submitted answers cannot be changed.'}</p>
          <p className="mt-2 text-xs text-slate-500">Units are balanced with shortage redistribution. Image MCQs are spaced when available.</p>
        </div>
        {home.activeAttempt&&<p role="alert" className="text-sm text-amber-700">Resume or cancel your unfinished Scored Quiz on the dashboard first.</p>}
        <div className="flex justify-end border-t border-slate-100 pt-4">
          <button type="button" disabled={busy||!available||!!home.activeAttempt||(page==='scored-setup'&&(available<count||recovery?.phase==='pending'||recovery?.phase==='committed'))} onClick={()=>void(page==='scored-setup'?beginScored():beginPractice())} className="inline-flex min-w-[175px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:cursor-wait disabled:opacity-40" aria-busy={busy}>
            {busy?<><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/>{page==='scored-setup'?'Preparing Quiz…':'Loading Questions…'}</>:<>{page==='scored-setup'?'Start Scored Quiz':'Start Practice'}<ChevronRight className="h-4 w-4" aria-hidden="true"/></>}
          </button>
        </div>
      </div>
    </div>}
    {page==='scored'&&attempt&&!question&&<div className="mx-auto max-w-2xl space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      <Loader2 className={`mx-auto h-8 w-8 text-teal-600 ${busy?'animate-spin':''}`}/>
      <h2 className="text-base font-bold text-slate-900">{busy?'Loading your quiz…':recovery?.phase==='confirmed'?'Your Quiz has been completed':attempt.committedCount>0?'Your saved answers are retained':'Quiz questions could not be loaded'}</h2>
      <p className="text-sm text-slate-600">{busy?'Preparing your next group of questions.':recovery?'Check the saved attempt above before submitting again.':'Retry loading your questions. Confirmed saved batches remain locked.'}</p>
      {!busy&&!recovery&&<button type="button" onClick={()=>void retryScoredBatch(attempt)} className="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white">Retry loading quiz</button>}
    </div>}
    {(page==='scored'||page==='practice')&&question&&<div className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:space-y-4 sm:p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-bold text-slate-800">{page==='scored'?`Question ${index+1} of ${attempt?.questionCount}`:`Question ${Math.max(1,practiceCorrect+practiceWrong+(practiceSubmitted?0:1))}`}</span>
        <div className="ml-auto flex items-center gap-0.5"><BookmarkControl saved={bookmarks.ids.includes(question.questionId)} onToggle={()=>bookmarks.toggle(question.questionId,question.question)}/>{page==='practice'&&<QuestionFeedback key={question.questionId} question={question} source="PRACTICE" employeeId={user.employeeId}/>}{page==='scored'&&attempt&&<ScoredQuestionFlag key={question.questionId} employeeId={user.employeeId} attemptId={attempt.attemptId} questionId={question.questionId}/>}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2"><QuizFormatBadge question={question}/><span className="rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800">{question.unit}</span></div>
      {page==='scored'&&attempt&&<nav aria-label="Questions in current batch" className="space-y-2">
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {scoredBatch.map((q,n)=>{
            const answered=Boolean(batchAnswers[q.questionId]&&validQuizResponse(q,batchAnswers[q.questionId]));
            const current=question.questionId===q.questionId;
            return <button type="button" key={q.questionId} disabled={busy} onClick={()=>changeScoredQuestion(attempt.committedCount+n)} aria-label={`Question ${attempt.committedCount+n+1}, ${answered?'answered':'unanswered'}`} aria-current={current?'step':undefined} className={`relative inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-50 ${current?'border-teal-700 bg-teal-700 text-white':answered?'border-teal-300 bg-teal-50 text-teal-800':'border-slate-200 bg-white text-slate-600'}`}>{attempt.committedCount+n+1}{answered&&!current&&<span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-teal-700" aria-hidden="true"/>}</button>;
          })}
        </div>
        <p className="text-[11px] leading-4 text-slate-500">Filled: answered · Outline: unanswered · Submitted batches cannot be edited.</p>
      </nav>}
      <div className="rounded-lg bg-slate-50/70 px-3 py-3 sm:px-4"><h3 className="whitespace-pre-wrap break-words text-[15px] font-bold leading-[1.65] text-slate-900 sm:text-base">{question.question}</h3></div>

      <QuizImage question={question} attemptId={page==='scored'?attempt?.attemptId:undefined} getImage={getImage} invalidateImage={invalidateImage} onAvailabilityChange={handleImageAvailability}/>
      {!isCurrentImageReady && <p role="status" className="text-xs font-medium text-teal-800">Image question: answer options will unlock after the clinical image loads.</p>}
      <QuizResponseInput key={`${question.questionId}-${page}`} question={question} value={selected}
        onChange={chooseAnswer} seed={page==='scored'?attempt?.attemptId||'scored':'practice'}
        disabled={busy||!isCurrentImageReady||Boolean(page==='practice'&&practiceSubmitted)||Boolean(page==='scored'&&recovery?.phase==='pending')}
        review={page==='practice'&&practiceSubmitted}/>
      {page==='practice'&&practiceSubmitted&&<div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4" aria-label="Answer Review">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold text-slate-900">Answer Review</h4><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${isCorrectResponse(question,selected)?'bg-emerald-100 text-emerald-800':'bg-rose-100 text-rose-800'}`}>{isCorrectResponse(question,selected)?'Correct · 1/1 mark':'Incorrect · 0/1 mark'}</span></div>
        {responseFormat(question)==='MULTI_SELECT'&&<div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700">Selected: {selected||'None'}</span>
          <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-800">Correct: {question.correctOption||'Unavailable'}</span>
        </div>}
        <QuizClinicalExplanation question={question}/>
      </div>}
      {page==='scored'?<div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy||!attempt||index<=attempt.committedCount} onClick={()=>changeScoredQuestion(index-1)} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4"/> Previous</button>
            <button type="button" disabled={busy||!attempt||index>=attempt.committedCount+scoredBatch.length-1} onClick={()=>changeScoredQuestion(index+1)} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-teal-200 bg-white px-3 py-2.5 text-xs font-bold text-teal-800 transition hover:bg-teal-50 disabled:opacity-40">Next <ChevronRight className="h-4 w-4"/></button></div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" disabled={busy} onClick={()=>{if(attempt){setCancelError('');setCancelTarget(attempt.attemptId);}}} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-40"><XCircle className="h-4 w-4"/> Cancel Quiz</button>
            <button type="button" disabled={busy||recovery?.phase==='pending'||!isCurrentImageReady||scoredBatch.length===0||batchRemaining>0} onClick={()=>void submitScoredBatch()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-40">{busy?<><Loader2 className="h-4 w-4 animate-spin"/> Saving…</>:<>{attempt&&attempt.committedCount+scoredBatch.length>=attempt.questionCount?'Save & Finish':'Save & Next Batch'} <ChevronRight className="h-4 w-4"/></>}</button>
          </div>
        </div>
        {busy&&batchMessage&&<div role="status" className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-center text-sm font-medium text-teal-800"><Loader2 className="mr-2 inline h-4 w-4 animate-spin"/>{batchMessage}</div>}
        <p role="status" className="text-xs leading-relaxed text-slate-600">{batchRemaining>0?`Answer ${batchRemaining} remaining ${batchRemaining===1?'question':'questions'} to save this batch.`:'All questions answered. Ready to save this batch.'} Once submitted, this batch cannot be changed. Unsent answers are temporarily kept in this browser tab.</p>
      </div>:
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span role="status" className="text-[11px] leading-relaxed text-slate-500 sm:flex-1">{practiceSubmitted ? (practiceBatchIndex<practiceBatch.length-1?'Next question ready':practiceNextMessage||'Next group preloading…') : 'Practice results are not saved.'}</span>
          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
            {!practiceSubmitted?<button type="button" disabled={!question||!validQuizResponse(question,selected)||busy||!isCurrentImageReady} onClick={submitPractice} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50 sm:flex-none">Submit Answer</button>:(practiceBatchIndex===practiceBatch.length-1&&practiceExhausted?null:<button type="button" disabled={busy} onClick={()=>void advancePractice()} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-teal-800 disabled:opacity-50 sm:flex-none">{busy?<><Loader2 className="h-4 w-4 animate-spin"/> Loading…</>:<>Next Question <ChevronRight className="h-4 w-4"/></>}</button>)}
            <button type="button" disabled={busy} onClick={finishPractice} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:flex-none"><CheckCircle2 className="h-4 w-4"/> Finish Practice</button>
          </div>
        </div>}
      <p className="text-xs text-slate-500">{page==='scored'?'Answers and explanations appear only after completing the quiz. Submitted batches are recoverable.':'Practice answers and scores exist only in this page session.'}</p>
    </div>}
    {page==='result'&&results&&<RenderRecoveryBoundary key={`${results.attemptId}:${resultRevision}`} scope="result-render" fallback={()=> <div role="alert" className="space-y-3 rounded-xl border border-amber-200 bg-white p-4">
      <h2 className="font-bold">Your Quiz has been completed</h2><p className="text-sm">Your result was confirmed by the server, but the detailed display could not be opened. Do not submit again.</p>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void openCompletedResult(results.attemptId)} className="min-h-11 rounded-lg bg-teal-700 px-3 py-2 font-bold text-white">Retry Result</button><span className="self-center text-xs text-slate-600">Use the header’s Back button to return to the dashboard.</span></div>
    </div>}><QuizResultContent render={()=> <div data-cne-quiz-release="1.0.2" className="space-y-5">
      <div className="overflow-hidden rounded-2xl border border-teal-100 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-teal-100 bg-gradient-to-r from-teal-50 via-white to-cyan-50 px-3 py-2.5 sm:px-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white"><Award className="h-6 w-6" aria-hidden="true"/></span>
          <div><h2 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">Scored Quiz Results</h2><p className="text-xs text-slate-600">Clinical knowledge assessment summary{resultElapsed!==null&&<span className="ml-2 whitespace-nowrap font-semibold text-teal-800" title="Elapsed wall time from attempt start to confirmed completion">· Time taken: {formatQuizElapsed(resultElapsed)}</span>}</p></div>
        </div>
        <div className="space-y-5 p-4 sm:p-6">
          <button type="button" disabled={busy||!results.review.some(r=>(r.correct??isCorrectResponse(r.question,r.selectedOption))===false)} className="rounded-lg border border-teal-200 px-3 py-2 text-sm text-teal-800 disabled:opacity-50" onClick={()=>void startRevision(results.review.filter(r=>(r.correct??isCorrectResponse(r.question,r.selectedOption))===false).map(r=>r.question.questionId))}>{busy?'Loading Questions…':'Practice incorrect questions'}</button>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <div className="min-w-0 rounded-xl border border-teal-100 bg-teal-50/70 px-2 py-4 text-center sm:p-4">
              <div className="text-xl font-extrabold text-teal-800 sm:text-3xl">{results.percentage.toFixed(1)}%</div>
              <div className="mt-1 text-[11px] font-semibold text-slate-600 sm:text-xs">Overall Score</div>
            </div>
            <div className="min-w-0 rounded-xl border border-emerald-100 bg-emerald-50/70 px-2 py-4 text-center sm:p-4">
              <div className="text-xl font-extrabold text-emerald-700 sm:text-3xl">{results.correct}</div>
              <div className="mt-1 text-[11px] font-semibold text-slate-600 sm:text-xs">Correct</div>
            </div>
            <div className="min-w-0 rounded-xl border border-rose-100 bg-rose-50/70 px-2 py-4 text-center sm:p-4">
              <div className="text-xl font-extrabold text-rose-700 sm:text-3xl">{results.wrong}</div>
              <div className="mt-1 text-[11px] font-semibold text-slate-600 sm:text-xs">Incorrect</div>
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-bold text-slate-700">Overall Accuracy</span><span className="font-bold text-teal-800">{results.correct} / {results.total} correct · {results.percentage.toFixed(1)}%</span></div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Overall Quiz accuracy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0,Math.min(100,results.percentage))}>
              <div className="h-full rounded-full bg-teal-600 transition-all" style={{width:`${Math.max(0,Math.min(100,results.percentage))}%`}}/>
            </div>
          </div>
        </div>
      </div>
      {!!results.unitScores?.length&&<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <h3><button type="button" aria-expanded={showUnitPerformance} aria-controls="cne-quiz-unit-performance" onClick={()=>setShowUnitPerformance(v=>!v)} className="flex min-h-11 w-full items-center justify-between gap-2 bg-slate-50/70 px-4 py-3 text-left text-sm font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-teal-700 sm:px-6"><span className="flex items-center gap-2"><Activity className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true"/> Unit-wise Performance</span><ChevronDown className={`h-4 w-4 shrink-0 text-teal-700 ${showUnitPerformance?'rotate-180':''}`} aria-hidden="true"/></button></h3>
        <div id="cne-quiz-unit-performance" hidden={!showUnitPerformance}>{showUnitPerformance&&<div className="grid gap-4 border-t border-slate-100 p-4 sm:grid-cols-2 sm:p-6">{results.unitScores.map(u=><div key={u.unit} className="min-w-0 space-y-2 rounded-xl border border-slate-100 bg-white p-3.5">
          <div className="flex items-start justify-between gap-3"><span className="text-xs font-semibold leading-relaxed text-slate-800">{u.unit}</span><span className="shrink-0 text-xs font-bold text-teal-800">{u.correct}/{u.total}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`${u.unit} accuracy`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.total?Math.round(u.correct/u.total*100):0}>
            <div className="h-full rounded-full bg-teal-600" style={{width:`${u.total?Math.max(0,Math.min(100,u.correct/u.total*100)):0}%`}}/>
          </div>
        </div>)}</div>}</div>
      </div>}
      {!!results.formatScores?.length&&<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><h3><button type="button" aria-expanded={showFormatPerformance} aria-controls="cne-quiz-format-performance" onClick={()=>setShowFormatPerformance(v=>!v)} className="flex min-h-11 w-full items-center justify-between gap-2 bg-slate-50/70 px-4 py-3 text-left text-sm font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-teal-700 sm:px-6"><span className="flex items-center gap-2"><ListChecks className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true"/> Response Format Performance</span><ChevronDown className={`h-4 w-4 shrink-0 text-teal-700 ${showFormatPerformance?'rotate-180':''}`} aria-hidden="true"/></button></h3><div id="cne-quiz-format-performance" hidden={!showFormatPerformance}>{showFormatPerformance&&<div className="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-3">{results.formatScores.map((f,i)=><div key={`${f.responseFormat}:${i}`}  className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{quizResultFormatLabel(f.responseFormat)}</strong><p>{f.correct}/{f.total} correct</p></div>)}</div>}</div></div>}
      <section className="space-y-3" aria-label="Completed Scored Quiz question review">
        <h3 className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><button type="button" aria-expanded={showQuestionReview} aria-controls="cne-quiz-question-review" onClick={()=>{setShowQuestionReview(v=>!v);setExpandedReview(null);}} className="flex min-h-11 w-full items-center justify-between gap-2 bg-slate-50/70 px-4 py-3 text-left text-sm font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-teal-700 sm:px-6"><BookOpenCheck className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true"/><span className="min-w-0 flex-1">Question Review & Explanations <span className="block text-xs font-semibold text-slate-500">{results.review.length} questions</span></span><ChevronDown className={`h-4 w-4 shrink-0 text-teal-700 ${showQuestionReview?'rotate-180':''}`} aria-hidden="true"/></button></h3>
        <div id="cne-quiz-question-review" hidden={!showQuestionReview} className="space-y-3">{showQuestionReview&&<>
        {/* Filters appear only on the COMPLETED result page, never in a scored batch. */}
        <div role="group" aria-label="Filter completed question review" className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 sm:inline-flex sm:gap-2">
          {([
            {key:'all' as const,label:'All',total:results.review.length},
            {key:'incorrect' as const,label:'Incorrect',total:results.review.filter(r=>!(r.correct??isCorrectResponse(r.question,r.selectedOption))).length},
            {key:'correct' as const,label:'Correct',total:results.review.filter(r=>(r.correct??isCorrectResponse(r.question,r.selectedOption))).length}
          ]).map(item=><button key={item.key} type="button" aria-pressed={resultFilter===item.key} onClick={()=>{setResultFilter(item.key);setExpandedReview(null);}} className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:px-4 sm:text-sm ${resultFilter===item.key?'bg-teal-700 text-white shadow-sm':'text-slate-700 hover:bg-slate-100'}`}>
            {item.label} <span className={resultFilter===item.key?'text-teal-100':'text-slate-500'}>({item.total})</span>
          </button>)}
        </div>
        <p className="text-xs leading-relaxed text-slate-500">Select a question to expand its answer review and clinical explanation.</p>
        <div role="status" aria-live="polite" className="sr-only">Showing {resultFilter} question reviews</div>
        {results.review.map((r,i)=>({r,i,wasCorrect:(r.correct??isCorrectResponse(r.question,r.selectedOption))}))
          .filter(({wasCorrect})=>resultFilter==='all'||(resultFilter==='correct'?wasCorrect:!wasCorrect))
          .map(({r,i,wasCorrect})=>{
            const isExpanded=expandedReview===i;
            return <article key={`${r.question.questionId}-${i}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center pr-2"><h4 className="min-w-0 flex-1">
                <button type="button" aria-expanded={isExpanded} aria-controls={isExpanded?`cne-scored-review-${i}`:undefined} onClick={()=>setExpandedReview(isExpanded?null:i)} className="flex min-h-14 w-full min-w-0 items-center justify-between gap-3 px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:px-5">
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="shrink-0 rounded-lg bg-teal-50 px-2 py-1 text-xs font-bold text-teal-800">Q{i+1}</span>
                    <span className="min-w-0 flex-1"><span className="block line-clamp-2 break-words text-sm font-semibold leading-relaxed text-slate-900">{r.question.question}</span><span className="mt-0.5 block truncate text-[11px] text-slate-500">{r.question.unit} · {quizResultFormatLabel(responseFormat(r.question))}</span></span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span aria-label={wasCorrect?'Correct answer':'Incorrect answer'} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${wasCorrect?'bg-emerald-100 text-emerald-800':'bg-rose-100 text-rose-800'}`}>{wasCorrect?<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true"/>:<XCircle className="h-3.5 w-3.5" aria-hidden="true"/>}<span className="hidden min-[400px]:inline">{wasCorrect?'Correct':'Incorrect'}</span></span>
                    <ChevronRight className={`h-4 w-4 text-slate-500 transition-transform ${isExpanded?'rotate-90':''}`} aria-hidden="true"/>
                  </span>
                </button>
              </h4>{isExpanded&&<div className="flex shrink-0 items-center"><BookmarkControl saved={bookmarks.ids.includes(r.question.questionId)} onToggle={()=>bookmarks.toggle(r.question.questionId,r.question.question)}/><QuestionFeedback question={r.question} source="SCORED" attemptId={results.attemptId} employeeId={user.employeeId}/></div>}</div>
              {isExpanded&&<div id={`cne-scored-review-${i}`} className="space-y-3 border-t border-slate-100 px-3 pb-4 pt-3 sm:px-5 sm:pb-5">

                <QuizFormatBadge question={r.question}/>
                <QuizImage question={r.question} attemptId={results.attemptId} getImage={getImage} invalidateImage={invalidateImage}/>
                <QuizResponseInput key={`review-${r.question.questionId}`} question={r.question} value={r.selectedOption} review/>
                {responseFormat(r.question)==='MULTI_SELECT'&&<div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">Selected: {r.selectedOption||'None'}</span>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-emerald-800">Correct: {r.question.correctOption||'Unavailable'}</span>
                </div>}
                <QuizClinicalExplanation question={r.question}/>
              </div>}
            </article>;
          })}
        </>}</div>
      </section>
    </div>}/></RenderRecoveryBoundary>}
    {confirmBack&&<div ref={leaveDialogRef} tabIndex={-1} className="fixed inset-0 z-[155] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Leave unfinished scored quiz">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><h2 className="text-lg font-bold text-slate-900">Return to the Quiz dashboard?</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">This batch has unsent answers. They are saved temporarily in this browser session, but only submitted batches are permanently stored. Resume from the same browser to restore them.</p>
        <div className="mt-5 flex justify-end gap-2"><button type="button" data-quiz-stay onClick={()=>setConfirmBack(false)} className="min-h-11 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">Stay Here</button><button type="button" onClick={goHome} className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white">Leave Quiz</button></div>
      </div>
    </div>}
    {cancelTarget&&<div ref={cancelDialogRef} tabIndex={-1} className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Cancel unfinished quiz" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setCancelTarget(null);}}>
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><div className="mb-3 flex items-center gap-2"><XCircle className="h-6 w-6 text-rose-600"/><h2 className="text-lg font-bold text-slate-900">Cancel unfinished quiz?</h2></div>
        <p className="text-sm leading-relaxed text-slate-600">This scored attempt will be cancelled. Its answers will not count toward My Progress or the leaderboard. You cannot undo this action.</p>
        {cancelError&&<div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{cancelError}</div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" data-quiz-keep disabled={busy} onClick={()=>{setCancelTarget(null);setCancelError('');}} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Keep Quiz</button>
          <button type="button" disabled={busy} onClick={()=>void cancelScored(cancelTarget)} className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{cancellingId===cancelTarget?<><Loader2 className="h-4 w-4 animate-spin"/> Cancelling Quiz…</>:"Confirm Cancel"}</button></div>
      </div>
    </div>}
  </section>;
};
