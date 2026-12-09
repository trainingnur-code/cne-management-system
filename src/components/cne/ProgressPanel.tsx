import React from 'react';
import { BookOpen, HelpCircle, QrCode, ClipboardCheck, Users, CheckCircle, Lock, Loader2, AlertCircle } from 'lucide-react';
import { CNERecord, CNEActivityProgress, SessionUser } from '../../types';
import { CacheRefresh } from '../common/CacheRefresh';

export interface ProgressPanelProps {
  cne: CNERecord;
  user?: SessionUser | null;
  activityProgress: CNEActivityProgress | null;
  isActivityLoading: boolean;
  activityError: string | null;
  canOperate: boolean;
  canLifecycle: boolean;
  canManagePostTest: boolean;
  disabled?: boolean;
  onRetryProgress: () => void;
  onOpenMaterial: (cne: CNERecord) => void;
  onOpenQuestions: (cne: CNERecord) => void;
  onOpenQR: (cne: CNERecord) => void;
  onOpenPostTest: (cne: CNERecord) => void;
  onOpenParticipants: (cne: CNERecord) => void;
  onOpenFinalize: (cne: CNERecord) => void;
}

type Tone = 'ready' | 'pending' | 'info' | 'neutral' | 'warning';
type CardState = { label: string; status: string; detail: string; tone: Tone; access?: string; disabled: boolean; onClick: () => void; icon: typeof BookOpen };
const tones: Record<Tone,string> = {
  ready:'bg-emerald-50 border-emerald-200 text-emerald-900',
  pending:'bg-amber-50 border-amber-200 text-amber-900',
  info:'bg-sky-50 border-sky-200 text-sky-900',
  neutral:'bg-white border-slate-200 text-slate-600',
  warning:'bg-rose-50 border-rose-200 text-rose-900'
};

/** Presentation only: preserve original status evidence and action permissions. */
export const CneProgressCard: React.FC<CardState> = ({label,status,detail,tone,access,disabled,onClick,icon:Icon}) => {
  const attendanceCount=label==='Attendance' && /^\d+$/.test(status);
  const percentage=label==='Post-Test'?detail.match(/\b\d+%/g)?.[0]:undefined;
  const error=status==='Unable to verify'||status==='Correction required';
  const visibleTone=error?'warning':tone;
  const explanation=[label,status,detail,access].filter(Boolean).join(', ');
  return <div className="min-w-0 h-full" title={explanation}>
    <button type="button" disabled={disabled} onClick={onClick} title={explanation}
      aria-label={explanation}
      className={`cne-progress-card w-full h-full min-w-0 min-h-[64px] rounded-lg border p-2 text-left flex flex-col gap-1 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 ${tones[visibleTone]} ${disabled?'cursor-default':'cursor-pointer hover:shadow-sm'}`}>
      <span className="flex w-full items-start gap-1.5 text-sm font-medium leading-tight text-slate-700">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true"/><span className="min-w-0 break-words">{label}</span>
        {access && <Lock className="h-3 w-3 shrink-0 ml-auto text-slate-500" aria-hidden="true"/>}
      </span>
      <span className={`text-xs leading-snug break-words ${attendanceCount?'font-medium':'font-normal'}`}>{attendanceCount?`${status} Attended`:status}{percentage?` · ${percentage}`:''}</span>
    </button>
  </div>;
};

export function buildCneProgressState({
  cne,user,activityProgress:p,isActivityLoading,activityError,canOperate,canLifecycle,canManagePostTest,
  onRetryProgress,onOpenMaterial,onOpenQuestions,onOpenQR,onOpenPostTest,onOpenParticipants,onOpenFinalize
}: ProgressPanelProps) {
  const localStatus=String(cne.status||'').trim().toLowerCase();
  const matchingSnapshot=p?.progressVersion===2 && p.cneId===cne.cneId;
  const serverStatus=matchingSnapshot?String(p?.lifecycleStatus||'').toLowerCase():'';
  const isCancelled=[localStatus,serverStatus].some(s=>s==='canceled'||s==='cancelled');
  const isFinalized=!isCancelled && (localStatus==='completed'||serverStatus==='completed'||(matchingSnapshot&&p?.finalizationStatus==='Finalized'));
  const isClosed=isCancelled||isFinalized;
  const isScheduled=localStatus==='scheduled' && (!serverStatus||serverStatus==='scheduled');
  // Older responses have no assessment evidence. Do not infer it from the old Completed flag.
  const verified=Boolean(matchingSnapshot && !activityError && !isActivityLoading);
  const canManageMaterial=canOperate&&!isClosed;
  const canManageQuestions=canOperate&&!isClosed;
  const canManageQR=canOperate&&!isClosed;
  const canManagePT=canManagePostTest&&!isClosed;
  const canManageAttendance=!isCancelled&&((isFinalized&&user?.role==='ADMIN')||(!isFinalized&&(canOperate||canLifecycle)));
  const questionsCount=p?.finalizedQuestionsCount;
  const questionsReady=verified&&p?.questionsStatus==='Generated'&&typeof questionsCount==='number'&&questionsCount>=5&&questionsCount<=10;
  const materialReady=verified&&p?.materialStatus==='Added';
  const qrReady=verified&&p?.qrStatus==='Generated'&&questionsReady;
  const attendance=p?.participantsCount;
  const attendanceKnown=verified&&typeof attendance==='number'&&Number.isFinite(attendance)&&attendance>=0;
  const canFinalize=verified&&isScheduled&&!isClosed&&canLifecycle&&attendanceKnown&&attendance!>0;
  const completed=p?.postTestCompletedCount;
  const submissionsKnown=verified&&typeof completed==='number'&&Number.isFinite(completed)&&completed>=0;
  const eligible=p?.postTestEligibleCount;
  const ratio=submissionsKnown&&typeof eligible==='number'&&eligible>0&&completed!<=eligible;
  const unavailable='Unable to verify';
  const loading=isActivityLoading?'Loading…':unavailable;
  const cards: CardState[] = [
    {label:'Material',icon:BookOpen,status:!verified?loading:p?.materialStatus==='Unavailable'?unavailable:materialReady?'Available':isClosed?'Not recorded':'Not added',
      detail:!verified||p?.materialStatus==='Unavailable'?'Refresh to verify':materialReady?'Learning material found':isClosed?'No material evidence':'Add learning material',
      tone:!verified||p?.materialStatus==='Unavailable'?'neutral':materialReady?'ready':isClosed?'neutral':'pending',access:canManageMaterial?undefined:'View only',disabled:!verified,onClick:()=>onOpenMaterial(cne)},
    {label:'Questions',icon:HelpCircle,status:!verified||p?.questionsStatus==='Unavailable'||questionsCount==null?loading:p?.questionsStatus==='Correction Required'||questionsCount>10?'Correction required':questionsReady?`${questionsCount} finalized`:questionsCount>0?`${questionsCount} / 5`:isClosed?'Not recorded':'0 finalized',
      detail:!verified||p?.questionsStatus==='Unavailable'?'Refresh to verify':p?.questionsStatus==='Correction Required'||(questionsCount??0)>10?'Verify question set (5–10)':questionsReady?'Required: 5–10':isClosed?'No valid complete set':`Finalize ${Math.max(0,5-(questionsCount??0))} more`,
      tone:!verified||p?.questionsStatus==='Unavailable'?'neutral':questionsReady?'ready':p?.questionsStatus==='Correction Required'?'warning':isClosed?'neutral':'pending',access:canManageQuestions?undefined:'View only',disabled:!verified,onClick:()=>onOpenQuestions(cne)},
    {label:'QR Code',icon:QrCode,status:isClosed?'Closed':!verified||p?.qrStatus==='Unavailable'?loading:qrReady?'Active':p?.questionsStatus==='Unavailable'?unavailable:!questionsReady?'Waiting for questions':'Not generated',
      detail:isClosed?'Participant access closed':!verified||p?.qrStatus==='Unavailable'||p?.questionsStatus==='Unavailable'?'Refresh to verify':qrReady?'Token and questions ready':!questionsReady?(p?.qrStatus==='Generated'?'Token exists · verify questions':'Verify 5–10 questions'):'Generate QR',
      tone:isClosed||!verified||p?.qrStatus==='Unavailable'||p?.questionsStatus==='Unavailable'?'neutral':qrReady?'ready':'pending',access:canManageQR?undefined:isClosed?'Access closed':'Authorized users only',disabled:!verified||!canManageQR,onClick:()=>onOpenQR(cne)},
    {label:'Post-Test',icon:ClipboardCheck,status:!submissionsKnown?loading:completed!>0?(ratio?`${completed} / ${eligible}`:`${completed} submitted`):isCancelled?'Closed':isFinalized?'Not recorded':p?.postTestStatus==='Available'?'Available':p?.postTestStatus==='Unavailable'?unavailable:'Not available',
      detail:!submissionsKnown?'Refresh to verify':completed!>0?(ratio?`${Math.round(100*completed!/eligible!)}% of confirmed eligible attendees${isClosed?' · Closed':''}`:`Completion rate unavailable${isClosed?' · Closed':''}`):isClosed?(ratio?`0 / ${eligible} eligible · 0% · Closed`:'No submission evidence'):p?.postTestStatus==='Available'?(ratio?`0 / ${eligible} eligible · 0%`:'No submissions yet'):p?.postTestStatus==='Unavailable'?'Availability unverified':'QR and questions required',
      tone:!submissionsKnown?'neutral':completed!>0?(ratio&&completed===eligible?'ready':'info'):isClosed||p?.postTestStatus==='Unavailable'?'neutral':p?.postTestStatus==='Available'?'info':'pending',access:canManagePT?undefined:isClosed?'Access closed':'Authorized users only',disabled:!verified||!canManagePT,onClick:()=>onOpenPostTest(cne)},
    {label:'Attendance',icon:Users,status:attendanceKnown?String(attendance):loading,detail:attendanceKnown?'Confirmed attendees':'Refresh to verify',tone:!attendanceKnown?'neutral':attendance!>0?'ready':isClosed&&!isCancelled?'warning':'neutral',access:canManageAttendance?undefined:'View only',disabled:!verified,onClick:()=>onOpenParticipants(cne)},
    {label:'Finalize CNE',icon:CheckCircle,status:isCancelled?'Canceled':isFinalized?'Completed':!attendanceKnown||!isScheduled?loading:attendance!>0?'Ready to finalize':'Waiting',detail:isCancelled?'Cannot finalize':isFinalized?(attendanceKnown&&attendance===0?'No confirmed attendance remains':'Session finalized'):!attendanceKnown||!isScheduled?'Refresh to verify':attendance!>0?'Confirmed attendance recorded':'Attendance required',tone:isCancelled?'warning':isFinalized?'ready':!attendanceKnown?'neutral':'pending',access:!isClosed&&!canLifecycle?'Authorized users only':undefined,disabled:!canFinalize,onClick:()=>onOpenFinalize(cne)}
  ];
  const ready=[materialReady,questionsReady,qrReady].filter(Boolean).length;
  const prepUnknown=!verified||p?.materialStatus==='Unavailable'||p?.questionsStatus==='Unavailable'||p?.qrStatus==='Unavailable';
  return {cards, ready, prepUnknown, verified, isCancelled, isFinalized, isScheduled, isClosed};
}

export const ProgressPanel: React.FC<ProgressPanelProps> = (props) => {
  const {activityProgress:p, isActivityLoading, activityError, onRetryProgress} = props;
  const {cards, ready, prepUnknown, verified, isCancelled, isFinalized, isScheduled, isClosed} = buildCneProgressState(props);
  return <section className="cne-progress-panel bg-slate-50/70 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex flex-col gap-2" aria-label="CNE Progress" aria-busy={isActivityLoading}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
      <div><h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">CNE Progress</h3><p className="text-xs font-medium text-slate-600">{isCancelled?'Canceled':isFinalized?'Completed':isScheduled?'Scheduled':'Lifecycle unverified'}</p></div>
      <CacheRefresh retrievedAt={verified?p?.checkedAt??null:null} busy={isActivityLoading} onRefresh={onRetryProgress} timestampNote="Progress snapshot checked by server" iconOnly/>
    </div>
    {isActivityLoading&&<div role="status" className="flex items-center gap-2 text-xs text-teal-800"><Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true"/>Loading progress…</div>}
    {!isActivityLoading&&!verified&&<div role="alert" className="flex items-start gap-2 text-xs text-rose-800"><AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true"/>{activityError||'Progress evidence unavailable. Refresh after the backend update.'}</div>}
    <div className="grid grid-cols-2 sm:grid-cols-3 auto-rows-fr gap-2">{cards.map(card=><CneProgressCard key={card.label} {...card}/>)}</div>
    <details className="text-xs text-slate-600">
      <summary className="w-fit min-h-8 sm:min-h-6 flex items-center gap-1 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-teal-600 list-none">Status details <span aria-hidden="true">▾</span></summary>
      <dl className="mt-1 grid gap-2 rounded-lg border border-slate-200 bg-white p-2">
        {cards.map(card=><div key={card.label}><dt className="font-medium text-slate-700">{card.label}: {card.status}</dt><dd className="break-words">{card.detail}{card.access?` · ${card.access}`:''}</dd></div>)}
      </dl>
    </details>
    {!isClosed&&<div className="border-t border-slate-200 pt-2 mt-auto text-xs text-slate-600">
      <div className="flex flex-wrap justify-between gap-1"><span className="font-medium">Preparation (Material, Questions, QR)</span><span className="font-bold">{prepUnknown?'Not fully verified':`${ready} / 3 ready`}</span></div>
      {!prepUnknown&&<progress className="w-full h-2 mt-1 accent-teal-700" max={3} value={ready} aria-label="Preparation readiness"/>}
      <p className="mt-1 text-[11px]">Preparation is separate from finalization eligibility.</p>
    </div>}
  </section>;
};
