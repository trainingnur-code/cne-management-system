import { WorkspacePage } from '../common/WorkspacePage';
import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  X,
  Plus,
  Trash2,
  Lock,
  CheckCircle2,
  Loader2,
  HelpCircle,
  AlertTriangle,
  Edit3,
  CheckCheck,
  BookOpen,
  History,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  ImageUp,
  Undo2,
  FileCheck2
} from 'lucide-react';
import { CNERecord, CNEQuestion, CNEAiQuotaInfo, CNEReferenceBankItem, CNEClinicalBankSearchInfo } from '../../types';
import { ApiService } from '../../services/api';
import { useToast } from '../Toast';
import { CNEQuestionImage } from './CNEQuestionImage';
import { AiOriginalComparison } from './AiOriginalComparison';
import { CNEQuestionHeaderStatusTag } from './CNEQuestionHeaderStatusTag';
import { ProcessingSteps, ProcessingProgress, useProcessingClock, formatProcessingTime } from './ProcessingSteps';
import { runTopicGenerationStages, mergeTopicGenerationProgress, topicVisibleStage, topicVisibleDetails, hasConfirmedTopicBatch, resolveTopicSavedReview, type TopicGenerationStage, type TopicSavedReview } from './topicGenerationStages';
import { QuestionActionConfirmation, type QuestionConfirmation } from './QuestionActionConfirmation';

interface CNEQuestionsModalProps {
  cne: CNERecord;
  isAuthorized: boolean;
  onClose: () => void;
  onUpdated?: () => void;
  onNavigateToQR?: () => void;
  onNavigateToMaterial?: () => void;
}


const normalizeQuestionStatus = (status?: string) => {
  const normalized = String(status || 'ACTIVE').trim().toUpperCase();
  return normalized === 'INACTIVE' || normalized === 'REPLACED' ? normalized : 'ACTIVE';
};

const isActiveQuestion = (q: CNEQuestion) => normalizeQuestionStatus(q.status) === 'ACTIVE';

const isQuestionComplete = (q: CNEQuestion) => {
  const options = q.options || ({} as CNEQuestion['options']);
  const keys=String(q.correctOption||'').trim().toUpperCase().split(/\s*,\s*/);
  const present=(['A','B','C','D','E','F'] as const).filter(k=>String(options[k]||'').trim());
  const validKey=(q.responseFormat==='SINGLE_SELECT'||q.responseFormat==='MULTI_SELECT')&&keys.every(k=>present.includes(k as typeof present[number]))&&new Set(keys).size===keys.length&&new Set(present.map(k=>String(options[k]).trim().toLowerCase())).size===present.length&&(q.responseFormat==='MULTI_SELECT'?keys.length>=2&&keys.length<present.length:keys.length===1);
  return Boolean(
    String(q.question || '').trim().length >= 8 &&
    String(options.A || '').trim() &&
    String(options.B || '').trim() &&
    String(options.C || '').trim() &&
    String(options.D || '').trim() &&
    validKey &&
    String(q.explanation || '').trim().length >= 5 &&
    // Educator-authored manual questions can be saved without a citation; AI/bank questions retain source provenance.
    (String(q.id || '').startsWith('q_manual_') || String(q.authoritativeSource || '').trim().length >= 3) &&
    (q.questionType === 'TEXT' || (q.questionType === 'IMAGE' && Boolean(q.imageFileId)))
  );
};

const isBlankUnsavedQuestion = (q: CNEQuestion) => {
  const options = q.options || ({} as CNEQuestion['options']);
  return !String(q.question || '').trim() &&
    !String(options.A || '').trim() &&
    !String(options.B || '').trim() &&
    !String(options.C || '').trim() &&
    !String(options.D || '').trim() &&
    !String(q.explanation || '').trim() &&
    !String(q.authoritativeSource || '').trim() && !q.imageFileId;
};

const isClosedCne = (cne: CNERecord) => {
  const status = String(cne.status || '').trim().toLowerCase();
  return status === 'completed' || status === 'canceled' || status === 'cancelled';
};

export const CNEQuestionsModal: React.FC<CNEQuestionsModalProps> = ({
  cne,
  isAuthorized,
  onClose,
  onUpdated,
  onNavigateToQR,
  onNavigateToMaterial
}) => {
  const cneId = cne.cneId || '';
  const [questions, setQuestions] = useState<CNEQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [questionLoadError, setQuestionLoadError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pendingGenerationJob, setPendingGenerationJob] = useState(false);
  const [recoveryStatusMessage,setRecoveryStatusMessage]=useState('');
  const [resumeJob,setResumeJob]=useState<{runId:string;nextStage:'VERIFY'|'SAVE'}|null>(null);
  const generatingRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const [isLocked, setIsLocked] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [expandedQuestionIds,setExpandedQuestionIds]=useState<Set<string>>(()=>new Set());
  const originalComparisonCacheRef=useRef(new Map<string,import('../../types').AiOriginalComparisonResult>());
  const [showHistory, setShowHistory] = useState(false);
  // Two exclusive full-width views; local question edits remain mounted in state across tabs.
  const [activeView, setActiveView] = useState<'questions' | 'bank'>('questions');
  const [showManualTypePicker, setShowManualTypePicker] = useState(false);
  const [confirmation, setConfirmation] = useState<QuestionConfirmation | null>(null);
  const confirmationRef = useRef(false);
  const importingRef = useRef(false);
  const [visibleImageIds, setVisibleImageIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (editingIndex === null || activeView !== 'questions') return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`cne-posttest-question-${editingIndex}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingIndex, activeView, questions.length]);
  const [bankFormat,setBankFormat]=useState<'ALL'|'SINGLE_SELECT'|'MULTI_SELECT'>('ALL');
  const [bankMatches, setBankMatches] = useState<CNEReferenceBankItem[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankSearched, setBankSearched] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankClinicalSearch, setBankClinicalSearch] = useState<CNEClinicalBankSearchInfo | null>(null);
  const [bankSearchOverride, setBankSearchOverride] = useState('');
  const [editingBankConcept, setEditingBankConcept] = useState(false);
  const [importingBankId, setImportingBankId] = useState<string | null>(null);
  const [bankImagePreviewIds,setBankImagePreviewIds] = useState<Set<string>>(new Set());
  const bankRequestRef = useRef(0);
  const [partialAiCount, setPartialAiCount] = useState(0);
  const [aiResultSummary,setAiResultSummary]=useState<import('./topicGenerationStages').TopicReviewSummary|null>(null);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);
  const [localImagePreviews, setLocalImagePreviews] = useState<Record<string, string>>({});

  // Request guards prevent an older CNE response from overwriting the currently open CNE.
  const questionsRequestRef = useRef(0);
  const quotaRequestRef = useRef(0);
  const generationRequestRef = useRef(0);
  const currentCneIdRef = useRef(cneId);
  currentCneIdRef.current = cneId;

  // Persisted IDs let us distinguish a saved question from a temporary draft.
  // Manual/bank edits retain legacy history; AI edits use stable IDs and one preserved original.
  const persistedQuestionIdsRef = useRef<Set<string>>(new Set());
  const draftOriginSnapshotRef = useRef<Map<string, CNEQuestion>>(new Map());
  // Source snapshots guard against import-refresh discarding edits to an existing saved row.
  const persistedQuestionSnapshotRef = useRef<Map<string, string>>(new Map());
  const versionSequenceRef = useRef(0);

  // Real-time stage progress state for AI generation
  const [generationProgress, setGenerationProgress] = useState<ProcessingProgress|null>(null);
  const [generationStep, setGenerationStep] = useState(0);
  const [generationFinishedAt,setGenerationFinishedAt]=useState(0);
  const [generationProgressWarning,setGenerationProgressWarning]=useState(false);
  const [generationOutcome,setGenerationOutcome]=useState<'running'|'failed'|null>(null);
  const [confirmedSaveNeedsReview,setConfirmedSaveNeedsReview]=useState(false);
  const [reviewLoadingMessage,setReviewLoadingMessage]=useState('');
  const [reconciliationMessage,setReconciliationMessage]=useState('');
  const [showAiSetup,setShowAiSetup] = useState(false);
  const materialCheckRef = useRef(false);
  const [failureDialog, setFailureDialog] = useState<{
    title: string; message: string; type: 'material' | 'validation' | 'technical'; retrySafe: boolean; retryAction?: 'material-check' | 'generation';
  } | null>(null);
  const [generationStartedAt,setGenerationStartedAt]=useState(0);
  const generationNow=useProcessingClock(isGenerating);
  const progressPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const generationSteps = [
    'Checking eligibility & AI allowance',
    'Preparing CNE prompt',
    'Generating & validating questions',
    'Independent AI verification',
    'Saving & confirming drafts',
    'Loading questions for review'
  ];
  const stopProgressPolling = () => { if (progressPollRef.current) clearInterval(progressPollRef.current); progressPollRef.current = null; };

  // Authoritative AI generation quota; lightweight material presence is checked on first opening.
  const [quotaInfo, setQuotaInfo] = useState<CNEAiQuotaInfo | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(true);
  const [quotaLoadError, setQuotaLoadError] = useState<string | null>(null);

  const { success, error, warning } = useToast();

  useEffect(() => {
    // Reset all CNE-specific UI immediately so data from the previous CNE cannot flash or leak.
    questionsRequestRef.current += 1;
    quotaRequestRef.current += 1;
    bankRequestRef.current += 1;
    setBankMatches([]);setBankSearched(false);setActiveView('questions');setBankError(null);setBankLoading(false);
    setBankClinicalSearch(null);setBankSearchOverride('');setEditingBankConcept(false);setPartialAiCount(0);setAiResultSummary(null);
    materialCheckRef.current = false;
    generationRequestRef.current += 1;
    stopProgressPolling();
    generatingRef.current = false;
    savingRef.current = false;
    setQuestions([]);
    setExpandedQuestionIds(new Set());
    originalComparisonCacheRef.current=new Map();
    setQuotaInfo(null);
    setQuotaLoading(true);
    setQuotaLoadError(null);
    setQuestionLoadError(null);
    setFailureDialog(null);
    setConfirmation(null);
    confirmationRef.current = false;
    importingRef.current = false;
    setImportingBankId(null);
    setVisibleImageIds(new Set());
    setIsLocked(false);
    setEditingIndex(null);
    setShowManualTypePicker(false);
    setShowHistory(false);
    setGenerationProgress(null);
    setGenerationStep(0);
    setGenerationFinishedAt(0);setGenerationProgressWarning(false);setGenerationOutcome(null);
    setConfirmedSaveNeedsReview(false);setReviewLoadingMessage('');setReconciliationMessage('');
    setShowAiSetup(false);
    setGenerationStartedAt(0);
    setIsGenerating(false);
    setPendingGenerationJob(false);setResumeJob(null);setRecoveryStatusMessage('');
    setIsSaving(false);
    persistedQuestionIdsRef.current = new Set();
    draftOriginSnapshotRef.current = new Map();
    persistedQuestionSnapshotRef.current = new Map();

    void loadWorkspace(cneId);

    return () => {
      questionsRequestRef.current += 1;
      quotaRequestRef.current += 1;
        bankRequestRef.current += 1;
      generationRequestRef.current += 1;
      stopProgressPolling();
    };
  }, [cneId]);

  const editableQuestionFingerprint = (q: CNEQuestion): string => JSON.stringify({
    question: q.question, options: q.options, correctOption: q.correctOption,responseFormat:q.responseFormat,
    explanation: q.explanation, authoritativeSource: q.authoritativeSource,
    status: normalizeQuestionStatus(q.status), isFinalized: Boolean(q.isFinalized),
    questionType:q.questionType||'',imageFileId:q.imageFileId||''
  });

  const hasUnsavedQuestionEdits = (): boolean => questions.some((q) => {
    const id = String(q.id || '');
    if (!persistedQuestionIdsRef.current.has(id)) return true;
    return persistedQuestionSnapshotRef.current.get(id) !== editableQuestionFingerprint(q);
  });

  const applyQuestionList = (list:CNEQuestion[], locked=false) => {
    const normalized=list.map(q=>({...q,options:{...q.options},status:normalizeQuestionStatus(q.status) as CNEQuestion['status']}));
    setQuestions(normalized);
    setExpandedQuestionIds(new Set());
    originalComparisonCacheRef.current=new Map();
    setEditingIndex(null);
    persistedQuestionIdsRef.current=new Set(normalized.map(q=>String(q.id||'')).filter(Boolean));
    persistedQuestionSnapshotRef.current=new Map(normalized.map(q=>[String(q.id||''),editableQuestionFingerprint(q)]));
    draftOriginSnapshotRef.current=new Map();
    setIsLocked(locked||normalized.some(q=>Boolean(q.isLocked)));
    setQuestionLoadError(null);
  };

  // Parent refresh is independent of the confirmed review. Never turn a completed save into failure.
  const notifyQuestionUpdate = () => {
    try { void Promise.resolve(onUpdated?.()).catch(()=>{}); } catch(ignore) {}
  };

  const applySavedReview = (review:TopicSavedReview) => {
    // Invalidate any older local reads before applying this authoritative SAVE snapshot.
    ++questionsRequestRef.current; ++quotaRequestRef.current;
    applyQuestionList(review.questions,review.isLocked||Boolean(review.quota.isLocked));
    setQuotaInfo(review.quota);setQuotaLoadError(null);setLoading(false);setQuotaLoading(false);
  };

  const loadWorkspace = async (targetCneId=cneId,forceFresh=false) => {
    const qid=++questionsRequestRef.current, quotaId=++quotaRequestRef.current, jobId=generationRequestRef.current;
    const current=()=>qid===questionsRequestRef.current&&quotaId===quotaRequestRef.current&&jobId===generationRequestRef.current&&targetCneId===currentCneIdRef.current;
    setLoading(true);setQuotaLoading(true);setQuestionLoadError(null);setQuotaLoadError(null);
    try {
      const res=await ApiService.getCNEQuestionWorkspace(targetCneId,forceFresh);
      if(!current())return;
      if(!res.success||!res.data||!Array.isArray(res.data.questions))throw new Error(res.message||'Unable to load Question Management.');
      applyQuestionList(res.data.questions,res.data.isLocked);setQuotaInfo(res.data.quota);
      const job=res.data.job;
      setPendingGenerationJob(['GENERATING','UNCERTAIN','LEGACY_PARTIAL'].includes(job.state)||Boolean(job.canResume)||res.data.quota.status==='RESERVED');
      setRecoveryStatusMessage(job.message||'');
      setResumeJob(job.canResume&&job.runId&&job.nextStage?{runId:job.runId,nextStage:job.nextStage}:null);
    }catch(e:any){if(current()){setQuestionLoadError(e?.message||'Unable to load questions.');setQuotaLoadError(e?.message||'Unable to load AI allowance.');}}
    finally{if(current()){setLoading(false);setQuotaLoading(false);}}
  };

  const loadQuestions = async (requestId = ++questionsRequestRef.current, targetCneId = cneId, forceFresh=false) => {
    setLoading(true);
    setQuestionLoadError(null);
    try {
      const res = await ApiService.getCNEQuestions(targetCneId,forceFresh);
      const isCurrent = requestId === questionsRequestRef.current && targetCneId === currentCneIdRef.current;
      if (!isCurrent) return;

      if (res.success && res.data) {
        applyQuestionList(res.data);
      } else {
        setQuestionLoadError(res.message || 'Question list could not be loaded.');
      }
    } catch (e: any) {
      if (requestId === questionsRequestRef.current && targetCneId === currentCneIdRef.current) {
        console.warn('Failed to load CNE questions:', e);
        setQuestionLoadError(e?.message || 'Question list could not be loaded.');
      }
    } finally {
      if (requestId === questionsRequestRef.current && targetCneId === currentCneIdRef.current) {
        setLoading(false);
      }
    }
  };

  const loadQuota = async (requestId = ++quotaRequestRef.current, targetCneId = cneId) => {
    setQuotaLoading(true);
    setQuotaLoadError(null);
    try {
      const quotaRes = await ApiService.getAiQuota(targetCneId);
      const isCurrent = requestId === quotaRequestRef.current && targetCneId === currentCneIdRef.current;
      if (!isCurrent) return;
      if (quotaRes.success && quotaRes.data) {
        setQuotaInfo(quotaRes.data);
      } else {
        setQuotaInfo(null);
        setQuotaLoadError(quotaRes.message || 'Unable to load AI permissions. Retry loading.');
      }
    } catch (e: any) {
      if (requestId === quotaRequestRef.current && targetCneId === currentCneIdRef.current) {
        console.warn('Failed to load AI quota:', e);
        setQuotaInfo(null);
        setQuotaLoadError(e?.message || 'Unable to load AI permissions. Retry loading.');
      }
    } finally {
      if (requestId === quotaRequestRef.current && targetCneId === currentCneIdRef.current) {
        setQuotaLoading(false);
      }
    }
  };

  const closeAiGenerationSetup = () => { materialCheckRef.current=false; setShowAiSetup(false); };

  // One uncached authoritative workspace snapshot; never replay an AI/SAVE stage.
  const reconcileUncertainGeneration = async (targetCneId: string, isCurrent: () => boolean) => {
    try {
      const result=await ApiService.reconcileCNEQuestionWorkspace(targetCneId);
      if(!isCurrent())return {completed:false,safeToRetry:false,message:''};
      if(!result.success||!result.data||!Array.isArray(result.data.questions)||result.data.quota?.cneId!==targetCneId||!result.data.job)throw new Error(result.message||'Recovery status unavailable.');
      const {questions:stored,quota,job,isLocked:locked}=result.data;
      // Recheck is available even if an educator has unsaved edits; never replace them silently.
      if(!hasUnsavedQuestionEdits()){applyQuestionList(stored,locked);setQuestionLoadError(null);}
      setQuotaInfo(quota);setQuotaLoadError(null);
      const used=quota.status==='USED'||quota.status==='GENERATED'||quota.attemptsUsed>=1;
      const completed=used&&stored.filter(q=>isActiveQuestion(q)&&isQuestionComplete(q)).length>=5;
      const safeToRetry=Boolean(['NONE','FAILED','STALE'].includes(job.state)&&!job.canResume&&quota.canGenerate&&!used);
      const message=job.message||(safeToRetry?'No saved AI batch or active reservation found. You may generate again.':'Recovery status retrieved.');
      setRecoveryStatusMessage(message);
      setResumeJob(job.canResume&&job.runId&&job.nextStage?{runId:job.runId,nextStage:job.nextStage}:null);
      setPendingGenerationJob(!completed&&!safeToRetry&&!used);
      if(completed){
        if(!hasUnsavedQuestionEdits())applySavedReview({questions:stored,quota,isLocked:locked});
        setConfirmedSaveNeedsReview(false);setActiveView('questions');setPartialAiCount(0);
      }
      return {completed,safeToRetry,message};
    }catch(e:any){
      const message=e?.message||'Unable to retrieve recovery status.';
      if(isCurrent()){setPendingGenerationJob(true);setResumeJob(null);setRecoveryStatusMessage(message);}
      return {completed:false,safeToRetry:false,message};
    }
  };

  const loadSavedReview = async (targetCneId:string,isCurrent:()=>boolean,batch?:CNEQuestion[],receipt?:TopicSavedReview) => {
    setLoading(true);setQuotaLoading(true);setQuestionLoadError(null);setQuotaLoadError(null);
    const review=await resolveTopicSavedReview(receipt,batch,targetCneId,()=>ApiService.getCNEQuestions(targetCneId,true),()=>ApiService.getAiQuota(targetCneId));
    if(!isCurrent())return false;
    if(review){applySavedReview(review);return true;}
    setLoading(false);setQuotaLoading(false);
    setQuestionLoadError('Questions saved successfully — unable to load the confirmed question list and permissions. Retry Loading does not generate questions again.');
    return false;
  };
  const finishReview = (message:string) => {
    setConfirmedSaveNeedsReview(false);setPendingGenerationJob(false);setResumeJob(null);setPartialAiCount(0);
    setActiveView('questions');setGenerationStep(6);setGenerationFinishedAt(Date.now());setGenerationOutcome(null);
    setReviewLoadingMessage('');setReconciliationMessage('');setGenerationProgressWarning(false);
    success(message);notifyQuestionUpdate();
  };
  const retrySavedReview = async () => {
    if(generatingRef.current)return;
    const target=cneId,id=++generationRequestRef.current,isCurrent=()=>id===generationRequestRef.current&&target===currentCneIdRef.current;
    generatingRef.current=true;setIsGenerating(true);setGenerationStartedAt(Date.now());setGenerationFinishedAt(0);
    setGenerationStep(6);setGenerationOutcome('running');setReconciliationMessage('');setReviewLoadingMessage('Loading saved questions and permissions…');
    try {const ok=await loadSavedReview(target,isCurrent);if(isCurrent()&&ok)finishReview('Saved AI drafts are ready for educator review.');}
    catch(ignore){if(isCurrent()){setQuestionLoadError('Questions saved — unable to load review. Retry Loading.');setLoading(false);setQuotaLoading(false);}}
    finally {if(isCurrent()){generatingRef.current=false;setIsGenerating(false);setGenerationOutcome(null);setGenerationFinishedAt(Date.now());}}
  };
  const recheckSavedGeneration = async () => {
    if(generatingRef.current)return;
    const target=cneId,id=++generationRequestRef.current,isCurrent=()=>id===generationRequestRef.current&&target===currentCneIdRef.current;
    generatingRef.current=true;setIsGenerating(true);setGenerationStartedAt(Date.now());setGenerationFinishedAt(0);
    setGenerationStep(1);setGenerationOutcome('running');setReconciliationMessage('Checking saved questions, allowance and recovery status…');
    try {const result=await reconcileUncertainGeneration(target,isCurrent);if(isCurrent()&&result.completed)finishReview('Saved AI drafts recovered for educator review.');else if(isCurrent()&&result.safeToRetry)success(result.message);else if(isCurrent())warning(result.message);}
    catch(ignore){if(isCurrent())warning('Unable to confirm saved questions. Recheck before retrying generation.');}
    finally {if(isCurrent()){generatingRef.current=false;setIsGenerating(false);setGenerationOutcome(null);setGenerationFinishedAt(Date.now());setReconciliationMessage('');}}
  };

  const remainingAiQuestions=Math.max(0,5-new Set(questions.filter(q=>isActiveQuestion(q)&&isQuestionComplete(q)).map(q=>String(q.question||'').toLowerCase().replace(/[^a-z0-9]/g,''))).size);
  // Is the initial AI target already completed?
  const isAiGenerationUsed = Boolean(
    quotaInfo && (remainingAiQuestions===0 || quotaInfo.status === 'USED' || quotaInfo.status === 'GENERATED' || quotaInfo.attemptsUsed >= 1)
  );
  const isAiGenerationUnavailable = Boolean(quotaInfo && !quotaInfo.canGenerate && !isAiGenerationUsed);

  const sessionClosed = isClosedCne(cne) || Boolean(quotaInfo?.isClosed);
  const canModify = isAuthorized && !sessionClosed && !isLocked && !quotaInfo?.isLocked && !confirmedSaveNeedsReview;

  // Keep AI and Manual question actions disabled until the initial question list
  // and authoritative AI quota have both finished loading for the currently open CNE.
  // quotaInfo remains null while the quota request is still pending or if it fails,
  // so the question tools fail closed rather than becoming clickable prematurely.
  const isPageReady = !loading && !quotaLoading && !questionLoadError && !quotaLoadError && quotaInfo !== null;
  const canInteractWithQuestionTools = canModify && isPageReady && !materialCheckRef.current && !isGenerating && !generatingRef.current && !isSaving;

  const openQuestionBank = () => {
    if (!canModify || !isPageReady || isGenerating || isSaving || importingBankId) return;
    setActiveView('bank');
    // Load on demand; reuse the successful result while this workspace is open.
    if (!bankSearched && !bankLoading) void searchBank();
  };

  const searchBank = async (searchOverride?: string, format=bankFormat) => {
    if (!canModify || isGenerating || isSaving) return;
    const id = ++bankRequestRef.current;
    const target = cneId;
    setBankLoading(true);setBankError(null);
    try {
      const res=await ApiService.searchCNEReferenceQuestions(target, searchOverride !== undefined ? searchOverride : bankSearchOverride,format);
      if(id!==bankRequestRef.current || target!==currentCneIdRef.current)return;
      if(!res.success){setBankError(res.message || 'Question Bank search unavailable.');setBankMatches([]);setBankClinicalSearch(null);}
      else {setBankMatches((res.data || []).slice(0, 20));setBankClinicalSearch(res.clinicalSearch || null);setBankSearched(true);setEditingBankConcept(false);}
    }catch(e:any){if(id===bankRequestRef.current)setBankError(e?.message || 'Question Bank search failed.');}
    finally{if(id===bankRequestRef.current)setBankLoading(false);}
  };

  const importBankQuestion = async (q:CNEReferenceBankItem, confirmed = false) => {
    if(!canModify || !isPageReady || importingRef.current || importingBankId || isGenerating || generatingRef.current || isSaving || savingRef.current || !q.canImport)return;
    if(questions.some(item=>{const id='q_bank_'+q.questionId.replace(/[^a-zA-Z0-9_-]/g,'_');return item.id===id||String(item.id||'').startsWith(id+'__v');})){warning('This Question Bank item is already present.');return;}
    // Import reloads the authoritative question list: never silently discard *any*
    // unsaved change (including finalized flags, saved-row edits, and blank manual rows).
    if (hasUnsavedQuestionEdits()) {
      error('Save or discard edits in My Questions before importing. Your changes were not lost.');
      return;
    }
    if (!confirmed) {
      requestConfirmation({kind:'import',cneId,questionId:q.questionId});
      return;
    }
    importingRef.current = true;
    setImportingBankId(q.questionId);
    try{
      const result=await ApiService.importCNEReferenceQuestion(cneId,q.questionId);
      if (currentCneIdRef.current !== cneId) return;
      if(!result.success){
        error(result.message || 'Question Bank import failed.');
        if(['BACKEND_UNAVAILABLE','HTTP_ERROR','IMPORT_COMMIT_UNCERTAIN','QUESTION_ALREADY_IMPORTED'].includes(result.errorCode||'')){
          // Reconcile after an ambiguous outcome; never resubmit automatically.
          await loadQuestions(++questionsRequestRef.current,cneId,true);
          if(currentCneIdRef.current===cneId)setActiveView('questions');
        }
        return;
      }
      if(Array.isArray(result.data?.questions)&&result.data.questions.some(item=>item.id===result.data?.questionId)){
        ++questionsRequestRef.current;applyQuestionList(result.data.questions);
      }else await loadQuestions(++questionsRequestRef.current,cneId);
      if(currentCneIdRef.current!==cneId)return;
      success('Imported as Draft. Open My Questions to review, edit and finalize it.');
      if(onUpdated)onUpdated();
    }catch(e:any){error(e?.message || 'Question Bank import failed.');}
    finally{if(currentCneIdRef.current===cneId){importingRef.current=false;setImportingBankId(null);}}
  };

  const requestAiGeneration = async () => {
    if (!canInteractWithQuestionTools || materialCheckRef.current || isAiGenerationUsed || isAiGenerationUnavailable || showAiSetup || pendingGenerationJob) return;
    if (hasUnsavedQuestionEdits()) { error('Save or discard edits in My Questions before AI generation.'); return; }
    materialCheckRef.current = true;
    setFailureDialog(null);
    setShowAiSetup(true);
  };

  const handleGenerateAi = async (resume?:{runId:string;nextStage:'VERIFY'|'SAVE'}) => {
    if (
      generatingRef.current ||
      isGenerating ||
      !canModify ||
      !isPageReady || (!resume&&(pendingGenerationJob || isAiGenerationUnavailable)) || hasUnsavedQuestionEdits()
    ) {
      return;
    }

    // One successful AI generation is allowed per CNE. Failed generation does not consume the allowance.
    if (isAiGenerationUsed && !resume) {
      error('AI question generation has already been completed for this CNE.');
      return;
    }

    const requestCneId = cneId;
    const requestId = ++generationRequestRef.current;
    const isCurrent = () => requestId === generationRequestRef.current && requestCneId === currentCneIdRef.current;

    generatingRef.current = true;
    setFailureDialog(null);
    setIsGenerating(true);
    setGenerationStep(resume?.nextStage==='SAVE'?5:resume?4:1);
    setReviewLoadingMessage('');setReconciliationMessage('');setConfirmedSaveNeedsReview(false);setActiveView('questions');
    const startedAt = Date.now();
    setGenerationStartedAt(startedAt);setGenerationProgress(null);
    setGenerationFinishedAt(0);setGenerationProgressWarning(false);setGenerationOutcome('running');
    stopProgressPolling();
    // Poll only during this run. Real stage responses also advance the panel even if polling is delayed.
    const progressRunId=resume?.runId||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    setGenerationProgress({runId:progressRunId,stage:resume?.nextStage==='SAVE'?6:resume?5:1,message:resume?'Resuming protected checkpoint.':'Checking the current CNE generation request.',steps:{'1':{message:'Checking the current CNE generation request.'}}});
    let backendFinished=false,confirmedSaveReceived=false;
    const applyProgress=(p:ProcessingProgress,responseStage?:TopicGenerationStage)=>{
      if(!isCurrent()||!generatingRef.current||backendFinished||p.runId!==progressRunId)return;
      // PREPARE's protocol boundary is 3 for older clients; prompt construction is now in GENERATE.
      const shown=responseStage==='PREPARE'&&!p.terminal&&p.stage===3?{...p,stage:2}:p;
      setGenerationProgress(old=>mergeTopicGenerationProgress(old,shown));
      setGenerationStep(old=>Math.max(old,topicVisibleStage(shown.stage)));
    };
    const beginReview=(message:string)=>{
      backendFinished=true;stopProgressPolling();setGenerationStep(6);setGenerationProgressWarning(false);setReviewLoadingMessage(message);
    };
    const beginReconciliation=()=>{backendFinished=true;stopProgressPolling();setGenerationProgressWarning(false);setReconciliationMessage('Checking saved questions, allowance and recovery status…');};
    let inFlight=false;
    progressPollRef.current=setInterval(async()=>{
      if(!isCurrent()||!generatingRef.current||inFlight||backendFinished)return;
      inFlight=true;
      try{const p=await ApiService.getCNEAiGenerationProgress(requestCneId,progressRunId);
        if(!isCurrent()||!generatingRef.current||backendFinished)return;
        if(p.success&&p.data?.runId===progressRunId&&p.data.stage>=1&&p.data.stage<=7){
          // Completion is shown only after the final SAVE response or authoritative reconciliation.
          if(p.data.stage<7&&!p.data.terminal)applyProgress(p.data);
          setGenerationProgressWarning(false);
        }else setGenerationProgressWarning(true);
      }catch(ignore){if(isCurrent()&&generatingRef.current&&!backendFinished)setGenerationProgressWarning(true);}finally{inFlight=false;}
    },15000);
    try {
      const res = await runTopicGenerationStages(progressRunId,stage=>ApiService.runCNETopicGenerationStage(requestCneId,progressRunId,stage),isCurrent,(p,phase)=>{applyProgress(p,phase);setGenerationProgressWarning(false);},resume?.nextStage||'PREPARE');
      if (!isCurrent()) return;

      if (res && res.success && res.data && Array.isArray(res.data) && res.data.length >= 1 && res.data.length <= 5) {
        confirmedSaveReceived=true;setPendingGenerationJob(false);setResumeJob(null);setConfirmedSaveNeedsReview(true);
        setAiResultSummary(res.summary||null);
        beginReview(`${res.data.length} drafts saved. Loading questions and permissions…`);
        const ready=await loadSavedReview(requestCneId,isCurrent,res.data,res.review);
        if(!isCurrent())return;
        if(ready)finishReview(`${res.data.length} AI-reviewed drafts saved. Review before finalising.`);
        else setGenerationOutcome(null); // Dedicated saved-but-not-loaded state, not generation failure.
      } else {
        const code = res?.errorCode || 'UNKNOWN_GENERATION_FAILURE';
        const msg = res?.message || 'AI question generation could not be completed.';
        {
          beginReconciliation();
          const recovered = await reconcileUncertainGeneration(requestCneId, isCurrent);
          if (!isCurrent()) return;
          if (recovered.completed) {
            finishReview('The server saved Draft questions. They have been recovered for review.');
          } else {
            const overloaded = ['AI_TEMPORARILY_UNAVAILABLE', 'AI_RATE_LIMITED'].includes(code);
            const apiQuota = code === 'AI_QUOTA_LIMITED';
            const configurationError = ['AI_CONFIGURATION_ERROR', 'AI_MODEL_NOT_FOUND', 'AI_REQUEST_REJECTED'].includes(code) || /No eligible generation or verification model/i.test(msg);
            const retrySafe = recovered.safeToRetry && !apiQuota && !configurationError;
            const clinical=code==='TOPIC_REVIEW_FAILED';
            const educational=clinical&&/Independent educational review rejected/i.test(msg);
            const title = clinical ? (educational?'Educational Quality Rejection':'Independent Review Rejected the Batch') : apiQuota ? 'Gemini API Quota Limit Reached'
              : configurationError ? 'Gemini Configuration Needs Attention'
              : overloaded ? 'Gemini Is Temporarily Busy'
              : code === 'AI_INVALID_RESPONSE' ? 'Gemini Returned an Invalid Response'
              : 'AI Generation Could Not Be Confirmed';
            const advice = apiQuota ? 'Ask the administrator to check Gemini API quota and usage limits.'
              : configurationError ? 'Ask the administrator to retrieve and test generation and verification credentials separately in System Health → AI Models; check each stage’s eligible models and quotas.'
              : retrySafe ? 'The system found no completed AI batch and the application quota is available. You can retry later.'
              : recovered.message||'A safe retry cannot yet be confirmed. Recheck recovery status before another attempt.';
            setFailureDialog({title, message: `${msg} ${advice}`, type: clinical?'validation':'technical', retrySafe});
          }
        }
      }
    } catch (e: any) {
      if (isCurrent()) {
        if(backendFinished&&confirmedSaveReceived){
          setConfirmedSaveNeedsReview(true);setQuestionLoadError('Questions saved — unable to load review. Retry Loading.');setLoading(false);setQuotaLoading(false);setGenerationOutcome(null);return;
        }
        beginReconciliation();
        const recovered = await reconcileUncertainGeneration(requestCneId, isCurrent);
        if (!isCurrent()) return;
        if (recovered.completed) {
          finishReview('The server saved Draft questions. They have been recovered for review.');
        } else {
          setFailureDialog({title: 'Unable to Confirm AI Generation', message: `${e?.message || 'Network or server communication failed.'} ${recovered.safeToRetry ? 'No saved AI batch was found and quota remains available.' : 'The outcome cannot yet be confirmed. Refresh the question bank before retrying.'}`, type: 'technical', retrySafe: recovered.safeToRetry});
        }
      }
    } finally {
      if (isCurrent()) {
        stopProgressPolling();
        generatingRef.current = false;
        setIsGenerating(false);
        setGenerationFinishedAt(old=>old||Date.now());
        setReconciliationMessage('');
        setGenerationOutcome(old=>old==='running'?'failed':old);
      }
    }
  };

  const handleFinalizeAll = () => {
    if (!canModify) return;
    const active = questions.filter(isActiveQuestion);
    if (active.some((q) => !String(q.id || '').startsWith('q_manual_') && !q.isFinalized)) {
      error('AI and Question Bank questions must be reviewed and finalised individually.');
      return;
    }
    if(active.length>10){error('Finalize All would exceed the 10-question Post-Test maximum. Select up to 10 questions individually.');return;}
    const incomplete = active.filter((q) => !isQuestionComplete(q));
    if (incomplete.length > 0) {
      error(`Complete all active questions before Finalize All. Incomplete: ${incomplete.length}`);
      return;
    }
    setQuestions((prev) =>
      prev.map((q) => (isActiveQuestion(q) ? { ...q, isFinalized: true } : q))
    );
    success('All valid active questions marked as Finalized.');
  };

  const nextVersionId = (baseId?: string) => {
    versionSequenceRef.current += 1;
    const safeBase = String(baseId || 'question').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    return `${safeBase}__v${Date.now()}_${versionSequenceRef.current}`;
  };

  const cloneQuestion = (q: CNEQuestion): CNEQuestion => ({
    ...q,
    options: { ...q.options },
    status: normalizeQuestionStatus(q.status) as CNEQuestion['status']
  });

  /**
   * Manual/bank content edits keep legacy version history.
   * AI content edits retain one current ID; original preservation is an authoritative save operation.
   */
  const updateQuestionWithVersioning = (idx: number, updated: Partial<CNEQuestion>) => {
    if (!canModify || savingRef.current || generatingRef.current || importingRef.current) return;
    const target = questions[idx];
    if (!target || !isActiveQuestion(target)) return;

    const persisted = persistedQuestionIdsRef.current.has(String(target.id || ''));
    // AI questions keep their stable ID; the backend preserves the original on first content save.
    if (!persisted || /^q_ai_/i.test(String(target.id||''))) {
      setQuestions((prev) => {
        const copy = [...prev];
        if (!copy[idx]) return prev;
        copy[idx] = { ...copy[idx], ...updated, isFinalized: false };
        return copy;
      });
      return;
    }

    const originalSnapshot = cloneQuestion(target);
    const versionId = nextVersionId(target.id);
    const newVersion: CNEQuestion = {
      ...cloneQuestion(target),
      ...updated,
      id: versionId,
      status: 'ACTIVE',
      isFinalized: false
    };

    draftOriginSnapshotRef.current.set(versionId, originalSnapshot);
    setQuestions((prev) => {
      const currentIndex = prev.findIndex((q) => q.id === target.id && isActiveQuestion(q));
      if (currentIndex < 0) return prev;
      const copy = [...prev];
      copy[currentIndex] = { ...cloneQuestion(copy[currentIndex]), status: 'REPLACED', isFinalized: false };
      copy.splice(currentIndex + 1, 0, newVersion);
      return copy;
    });
    setEditingIndex(idx + 1);
  };

  const handleAddManualQuestion = (questionType: 'TEXT' | 'IMAGE') => {
    if (!canInteractWithQuestionTools || materialCheckRef.current || generatingRef.current) return;
    const newQ: CNEQuestion = {
      id: `q_manual_${Date.now()}_${versionSequenceRef.current++}`,
      question: '',
      options: { A: '', B: '', C: '', D: '', E:'', F:'' },
      responseFormat:'SINGLE_SELECT',
      correctOption: 'A',
      explanation: '',
      authoritativeSource: '',
      questionType, imageFileId:'',
      status: 'ACTIVE',
      isFinalized: false
    };
    setShowManualTypePicker(false);
    setQuestions((prev) => [...prev, newQ]);
    setEditingIndex(questions.length);
    setExpandedQuestionIds(prev=>new Set(prev).add(newQ.id));
  };

  const handleUpdateQuestion = (idx: number, updated: Partial<CNEQuestion>) => {
    updateQuestionWithVersioning(idx, updated);
  };

  const handleSelectManualQuestionType = (idx: number, next: 'TEXT' | 'IMAGE', confirmed = false) => {
    const target = questions[idx];
    if (!target || !canModify || !String(target.id || '').startsWith('q_manual_')) return;
    if (target.questionType === next) return;
    if (next === 'TEXT' && target.imageFileId) {
      if (!confirmed) { requestConfirmation({kind:'text',cneId,questionId:target.id}); return; }
      handleUpdateQuestion(idx, {questionType:'TEXT', imageFileId:''});
      return;
    }
    handleUpdateQuestion(idx, {questionType:next});
  };

  const handleUploadQuestionImage = async (idx: number, file: File) => {
    const target=questions[idx];
    if (!target || !canModify || !String(target.id).startsWith('q_manual_')) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 3*1024*1024 || file.size < 1) {
      error('Select a JPG, PNG or WebP image (maximum 3 MB).');return;
    }
    setUploadingImageId(target.id);
    try {
      const dataUrl = await new Promise<string>((resolve,reject) => {
        const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Unable to read image'));reader.readAsDataURL(file);
      });
      const res=await ApiService.uploadCNEQuestionImage({cneId,mimeType:file.type,base64Data:dataUrl.split(',')[1]||''});
      if(!res.success||!res.data?.imageFileId)throw new Error(res.message||'Image upload failed.');
      setLocalImagePreviews(prev=>({...prev,[res.data!.imageFileId]:dataUrl}));
      updateQuestionWithVersioning(idx,{questionType:'IMAGE',imageFileId:res.data.imageFileId});
      success('Image uploaded privately. Save the question to keep its reference.');
    }catch(e:any){error(e?.message||'Image upload failed.');}
    finally{setUploadingImageId(null);}
  };

  const handleOptionChange = (idx: number, optKey: 'A' | 'B' | 'C' | 'D' | 'E' | 'F', value: string) => {
    if (!canModify) return;
    const target = questions[idx];
    if (!target) return;
    updateQuestionWithVersioning(idx, {
      options: { ...target.options, [optKey]: value }
    });
  };

  const handleDeleteQuestion = (idx: number, confirmed = false) => {
    if (!canModify) return;
    const target = questions[idx];
    if (!target) return;

    const targetId = String(target.id || '');
    if (!confirmed) { requestConfirmation({kind:'delete',cneId,questionId:targetId,ordinal:questions.slice(0,idx+1).filter(isActiveQuestion).length}); return; }
    const isPersisted = persistedQuestionIdsRef.current.has(targetId);
    if (!isPersisted) {
      const originalSnapshot = draftOriginSnapshotRef.current.get(targetId);
      setQuestions((prev) => {
        const copy = prev.filter((_, i) => i !== idx);
        if (originalSnapshot) {
          const originIndex = copy.findIndex((q) => q.id === originalSnapshot.id);
          if (originIndex >= 0) copy[originIndex] = cloneQuestion(originalSnapshot);
        }
        return copy;
      });
      draftOriginSnapshotRef.current.delete(targetId);
      setEditingIndex(null);
      warning(originalSnapshot ? 'Unsaved replacement discarded; previous saved version restored.' : 'Unsaved manual question removed.');
      return;
    }

    // Persisted questions are never hard-deleted; preserve them as historical REPLACED rows.
    setQuestions((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], status: 'REPLACED', isFinalized: false };
      return copy;
    });
    if (editingIndex === idx) setEditingIndex(null);
    warning('Saved question moved to Question History.');
  };

  const handleToggleFinalized = (idx: number) => {
    if (!canModify) return;
    const target = questions[idx];
    if (!target || !isActiveQuestion(target)) return;
    if(!target.isFinalized && questions.filter(q=>isActiveQuestion(q)&&q.isFinalized).length>=10){error('A Post-Test can contain at most 10 finalized questions.');return;}
    if (!target.isFinalized && !isQuestionComplete(target)) {
      error('Complete the question, options A–D, any additional options, a valid answer key, and clinical rationale before marking it Finalized.');
      return;
    }
    setQuestions((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], isFinalized: !copy[idx].isFinalized };
      return copy;
    });
  };

  const performSaveQuestions = async (openQR = false, confirmedFingerprint?: string) => {
    if (savingRef.current || isSaving || generatingRef.current || isGenerating || importingRef.current || !!uploadingImageId || !canModify) return;

    // Purely blank unsaved drafts are UI scratch rows, not question history. Drop them before save.
    const payloadQuestions = questions.filter((q) => {
      const persisted = persistedQuestionIdsRef.current.has(String(q.id || ''));
      return persisted || !isBlankUnsavedQuestion(q);
    });
    if (!payloadQuestions.length) { warning('There are no questions to save.'); return; }
    const active = payloadQuestions.filter(isActiveQuestion);
    const validFinalized = active.filter((q) => q.isFinalized && isQuestionComplete(q));

    if (openQR && validFinalized.length < 5) {
      error(`At least 5 valid finalized questions are required before opening QR. Currently ready: ${validFinalized.length}/5.`);
      return;
    }

    if(validFinalized.length>10){error('A maximum of 10 questions can be finalized for the Post-Test.');return;}
    const incompleteActive = active.filter((q) => !isQuestionComplete(q));
    if (incompleteActive.length > 0) {
      error(`Complete or remove the remaining ${incompleteActive.length} incomplete active question(s) before saving.`);
      return;
    }

    const newlyReviewed = validFinalized.filter(q => /^(q_ai_|q_bank_)/i.test(String(q.id || '')) &&
      persistedQuestionSnapshotRef.current.get(String(q.id || '')) !== editableQuestionFingerprint(q));
    const fingerprint = JSON.stringify(payloadQuestions.map(q => [q.id, editableQuestionFingerprint(q)]));
    if (confirmedFingerprint !== undefined && fingerprint !== confirmedFingerprint) {
      warning('Questions changed. Review the current set and save again.'); return;
    }
    if ((newlyReviewed.length || openQR) && confirmedFingerprint === undefined) {
      requestConfirmation({kind:'save',cneId,openQR,fingerprint,reviewCount:newlyReviewed.length,finalised:validFinalized.length,drafts:active.length-validFinalized.length});
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      const res = await ApiService.saveCNEQuestions({
        cneId,
        questions: payloadQuestions
      });

      if (currentCneIdRef.current !== cneId) return;
      if (res.success) {
        if(Array.isArray(res.data?.questions))applyQuestionList(res.data.questions);
        else {
        persistedQuestionIdsRef.current = new Set(payloadQuestions.map((q) => String(q.id || '')).filter(Boolean));
        persistedQuestionSnapshotRef.current = new Map(payloadQuestions.map(q => [String(q.id || ''), editableQuestionFingerprint(q)]));
        draftOriginSnapshotRef.current = new Map();
        setQuestions(payloadQuestions);
        setExpandedQuestionIds(new Set());
        originalComparisonCacheRef.current=new Map();
        setEditingIndex(null);
        }
        success(openQR ? `Saved ${validFinalized.length} finalized questions. Opening QR.` : 'Draft question set saved. Post-Test needs 5–10 finalized questions.');
        if (onUpdated) onUpdated();
        if (openQR && onNavigateToQR) onNavigateToQR();
      } else {
        error(res.message || 'Failed to save question bank.');
      }
    } catch (e: any) {
      error(e?.message || 'Error occurred while saving questions.');
    } finally {
      if(currentCneIdRef.current===cneId){savingRef.current = false;setIsSaving(false);}
    }
  };

  const requestConfirmation = (action: QuestionConfirmation) => {
    if (confirmationRef.current || !canModify || isGenerating || generatingRef.current || isSaving || savingRef.current || importingRef.current || !!uploadingImageId) return;
    confirmationRef.current = true;
    setConfirmation(action);
  };
  const cancelConfirmation = () => { confirmationRef.current=false;setConfirmation(null); };
  const confirmAction = () => {
    if (!confirmationRef.current || !confirmation) return;
    const action=confirmation;
    cancelConfirmation();
    if (action.cneId !== cneId || currentCneIdRef.current !== cneId || !canModify || isGenerating || generatingRef.current || isSaving || savingRef.current || importingRef.current || !!uploadingImageId) return;
    if (action.kind==='save') { void performSaveQuestions(action.openQR,action.fingerprint); return; }
    if (action.kind==='import') {
      const item=bankMatches.find(q=>q.questionId===action.questionId);
      if(item) void importBankQuestion(item,true);
      return;
    }
    const idx=questions.findIndex(q=>q.id===action.questionId&&isActiveQuestion(q));
    if(idx<0) return;
    if(action.kind==='text') handleSelectManualQuestionType(idx,'TEXT',true);
    else handleDeleteQuestion(idx,true);
  };

  const activeQuestions = questions.filter(isActiveQuestion);
  const replacedQuestions = questions.filter((q) => !isActiveQuestion(q));
  const completeActiveCount = activeQuestions.filter(isQuestionComplete).length;
  const validFinalizedCount = activeQuestions.filter((q) => q.isFinalized && isQuestionComplete(q)).length;
  const incompleteActiveCount = activeQuestions.length - completeActiveCount;
  const hasUnsavedChanges = hasUnsavedQuestionEdits();
  const reviewControlsDisabled = isSaving || isGenerating || confirmedSaveNeedsReview || !!importingBankId || !!uploadingImageId || showAiSetup || Boolean(failureDialog);
  // The top-level editing dialog deliberately requires its explicit Close button:
  // Escape must not discard draft questions or interrupt image imports.
  useEffect(() => {
    if (!showAiSetup && !failureDialog) return;
    const frame=window.requestAnimationFrame(()=>{
      const panel=document.getElementById(failureDialog?"cne-questions-failure-title":"cne-ai-setup-heading");
      panel?.focus({preventScroll:true}); panel?.scrollIntoView({block:"nearest"});
    });
    return ()=>window.cancelAnimationFrame(frame);
  },[showAiSetup,failureDialog]);
  // The main-screen workspace owns page focus; small action confirmations retain their own dialog.

  return (
    <WorkspacePage title={'Question Management'} onBack={onClose} busy={isSaving || isGenerating || !!importingBankId || !!uploadingImageId || generatingRef.current || savingRef.current} dirty={hasUnsavedChanges}>
    <div className="cne-workspace-surface fixed inset-0 z-[60] overflow-hidden bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-stretch sm:items-center justify-center p-0 sm:p-5">
      <div role="region"  aria-labelledby="cne-questions-dialog-title" tabIndex={-1} className="cne-workspace-frame bg-white rounded-none sm:rounded-2xl w-full sm:w-[92vw] md:w-[86vw] lg:w-[82vw] max-w-[1050px] h-[100dvh] sm:h-auto sm:max-h-[88dvh] min-h-0 flex flex-col shadow-2xl border border-slate-200 relative overflow-hidden">
        {/* Compact title-only header. Finalization progress sits beside footer actions. */}
        <header className="z-10 shrink-0 border-b border-slate-200 bg-white px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700"><Sparkles className="h-4.5 w-4.5" /></div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-purple-800">Post-Test Questions</p>
                <h3 id="cne-questions-dialog-title" className="break-words text-sm font-bold leading-snug text-slate-950 sm:text-base">{cne.topic}</h3>
              </div>
              {isLocked && <CNEQuestionHeaderStatusTag tone="locked"><Lock className="h-3 w-3"/> Locked</CNEQuestionHeaderStatusTag>}
            </div>
            
          </div>
        </header>

        {showAiSetup && !isGenerating && (
          <div className="cne-workspace-inline">
            <div role="region" aria-labelledby="cne-ai-setup-heading" className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                <h3 id="cne-ai-setup-heading" tabIndex={-1} className="flex items-center gap-2 text-base font-bold text-slate-900"><Sparkles className="h-5 w-5 text-purple-700"/> AI Generate MCQs</h3>
                <button type="button" aria-label="Close AI setup" onClick={closeAiGenerationSetup} className="rounded-lg p-1 text-slate-600 hover:bg-slate-100"><X className="h-5 w-5"/></button>
              </header>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-xs">
                <section className="space-y-2 rounded-xl border border-slate-200 p-3" aria-label="AI CNE topic">
                  <p className="font-semibold text-slate-900">CNE topic</p>
                  <p className="text-sm font-semibold text-purple-900">{cne.topic}</p>
                  <p className="leading-relaxed text-slate-600">Only the remaining questions are generated from the scheduled topic, with curated reference facts when available. Do not include patient identifiers in the topic. Uploaded materials are not sent. Review every answer and rationale before finalising; AI checks are not independent clinical certification.</p>
                </section>
              </div>
              <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3">
                <button type="button" onClick={closeAiGenerationSetup} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">Cancel</button>
                <button type="button" disabled={isGenerating || !canModify || !isPageReady || isAiGenerationUsed || isAiGenerationUnavailable || pendingGenerationJob} onClick={()=>{closeAiGenerationSetup();void handleGenerateAi();}} className="rounded-lg bg-purple-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">{`Generate ${remainingAiQuestions} Question${remainingAiQuestions===1?'':'s'}`}</button>
              </footer>
            </div>
          </div>
        )}

        {failureDialog && (
          <div className="cne-workspace-inline" role="alert" aria-labelledby="cne-questions-failure-title">
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-rose-600" />
                <h3 id="cne-questions-failure-title" data-failure-heading tabIndex={-1} className="text-base font-bold text-slate-900">{failureDialog.title}</h3>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{failureDialog.message}</p>
              <div className="flex gap-2 justify-end flex-wrap">
                {failureDialog.retrySafe && <button type="button" onClick={() => { setFailureDialog(null); setGenerationOutcome(null); void requestAiGeneration(); }} className="px-3 py-2 rounded-lg bg-purple-700 text-white font-semibold text-xs">Retry AI Generation</button>}
                {!failureDialog.retrySafe && <button type="button" onClick={() => { setFailureDialog(null); void recheckSavedGeneration(); }} className="px-3 py-2 rounded-lg bg-purple-700 text-white font-semibold text-xs">Recheck Saved Questions & Quota</button>}
                <button type="button" onClick={() => {setFailureDialog(null);setGenerationOutcome(null);}} className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs">Close</button>
              </div>
            </div>
          </div>
        )}


        {activeView === 'bank' ? (
          <div role="region" id="cne-question-bank-panel" aria-label="Question Bank search and import"
            className="cne-workspace-body min-w-0 min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto bg-indigo-50/40 p-3 text-xs sm:p-4">
            <button type="button" onClick={()=>setActiveView('questions')} className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50"><ArrowRight className="h-3.5 w-3.5 rotate-180"/> Back to My Questions ({activeQuestions.length})</button>
            <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
              <div>
                <h4 className="text-sm font-bold text-indigo-950">Institutional Question Bank</h4>
                <p className="text-slate-600 mt-1">Up to 20 clinically relevant matches. Review and choose which questions to import as Drafts; manual and AI creation remain optional.</p>
              </div>

            </div>
            {bankClinicalSearch && <div className="bg-white border border-indigo-200 rounded-lg p-3 space-y-2" aria-label="Recognized clinical search concept">
              <div className="flex flex-wrap items-center gap-2 justify-between">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-indigo-800">Recognized clinical concept{bankClinicalSearch.concepts.length === 1 ? '' : 's'}</div>
                  <div className="font-semibold text-slate-900">{bankClinicalSearch.concepts.join(' · ') || 'Needs clarification'}</div>
                  {bankClinicalSearch.context.length > 0 && <div className="text-slate-500">Context: {bankClinicalSearch.context.join(', ')}</div>}
                </div>
                <button type="button" disabled={bankLoading || !!importingBankId} onClick={() => setEditingBankConcept(v => !v)}
                  className="px-2 py-1 border border-indigo-200 rounded-md text-indigo-800 font-semibold disabled:opacity-40">
                  <Edit3 className="w-3 h-3 inline-block mr-1" /> Edit concept
                </button>
              </div>
              {bankClinicalSearch.notice && <div role="status" className="text-amber-800">{bankClinicalSearch.notice}</div>}
            </div>}
            {editingBankConcept && <form className="flex flex-col sm:flex-row gap-2" onSubmit={(e) => {e.preventDefault();void searchBank();}}>
              <label className="flex-1 font-semibold text-slate-700">Clinical topic for Question Bank search
                <input value={bankSearchOverride} maxLength={120} onChange={e => setBankSearchOverride(e.target.value)}
                  placeholder="e.g. Guillain Barre syndrome, gastritis, wound care" disabled={bankLoading}
                  className="mt-1 w-full border border-slate-300 rounded-md px-3 py-2 bg-white text-slate-900 font-normal" />
              </label>
              <button type="submit" disabled={bankLoading || !!importingBankId || !canModify} className="self-end px-3 py-2 bg-indigo-700 text-white rounded-md font-semibold disabled:opacity-40">Search concept</button>
              {bankSearchOverride && <button type="button" onClick={() => {setBankSearchOverride('');setBankClinicalSearch(null);setBankSearched(false);setBankMatches([]);void searchBank('');}} disabled={bankLoading} className="self-end px-2 py-2 underline text-indigo-800">Use CNE topic</button>}
            </form>}
            <label className="block text-sm font-semibold">Response format <select aria-label="Question Bank response format" value={bankFormat} disabled={bankLoading||!!importingBankId} onChange={e=>{const format=e.target.value as typeof bankFormat;setBankFormat(format);setBankMatches([]);void searchBank(undefined,format);}} className="ml-2 rounded border px-2 py-2"><option value="ALL">All supported formats</option><option value="SINGLE_SELECT">Single Select</option><option value="MULTI_SELECT">Multiple Select</option></select></label>
            {bankLoading && <div role="status" className="flex items-center gap-2 text-indigo-800"><Loader2 className="w-4 h-4 animate-spin" /> Searching clinically relevant Question Bank entries…</div>}
            {bankError && <div role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">{bankError} Reopen Question Bank to retry the search.</div>}
            {!bankLoading && !bankError && bankSearched && !bankMatches.length && <div role="status" className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
              <div className="font-bold text-slate-800">{bankClinicalSearch?.requiresClarification ? 'Clarify the clinical topic to search' : 'No clinically relevant Question Bank questions found'}</div>
              <p className="text-slate-600">{bankClinicalSearch?.requiresClarification ? 'Use Edit concept to enter a specific disease, procedure, nursing practice or an expanded abbreviation.' : 'No indexed textbook MCQs matched the clinical concept. Unrelated care/patient questions have been excluded. You can use AI Question Generation or Add Manual Question under My Questions.'}</p>
            </div>}
            {bankMatches.filter(q=>q.responseFormat==='SINGLE_SELECT'||q.responseFormat==='MULTI_SELECT').map(q => {
              const sourceId = 'q_bank_' + q.questionId.replace(/[^a-zA-Z0-9_-]/g, '_');
              const alreadyImported = questions.some(item => item.id === sourceId || String(item.id || '').startsWith(sourceId + '__v'));
              return <div key={q.questionId} className="border border-indigo-100 bg-white rounded-xl p-4 space-y-3 shadow-xs">
                <div className="font-semibold text-slate-900 text-sm">{q.question}</div>
                <span className="text-[10px] font-bold uppercase rounded bg-indigo-50 px-2 py-1">{q.questionType} · {q.responseFormat}</span>
                {q.questionType==='IMAGE' && <div className="space-y-1">
                  <button type="button" className="text-indigo-700 font-semibold underline" onClick={()=>setBankImagePreviewIds(prev=>{const next=new Set(prev);next.has(q.questionId)?next.delete(q.questionId):next.add(q.questionId);return next;})}>{bankImagePreviewIds.has(q.questionId)?'Hide image':'Preview clinical image'}</button>
                  {bankImagePreviewIds.has(q.questionId)&& <CNEQuestionImage cneId={cneId} sourceQuestionId={q.questionId} imageFileId={q.imageFileId} />}
                </div>}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">{(['A','B','C','D','E','F'] as const).filter(key=>Boolean(q.options[key])).map(key => <div key={key}>{key}. {q.options[key]}</div>)}</div>
                <div><strong>Original answer:</strong> {q.correctOption} · <strong>Rationale:</strong> {q.explanation}</div>
                {alreadyImported ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold"><CheckCircle2 className="w-4 h-4"/> Imported · Review under My Questions</span>
                ) : (
                  <button type="button" disabled={!q.canImport || !!importingBankId || isGenerating || isSaving || !canModify}
                    onClick={() => void importBankQuestion(q)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-semibold disabled:opacity-40">
                    {importingBankId === q.questionId ? 'Importing…' : 'Import as Draft'}
                  </button>
                )}
                {!q.canImport && <span className="ml-2 text-amber-700">Not available for CNE-class import. Review clinical approval, answer key, options and image readiness.</span>}
              </div>;
            })}
          </div>
        ) : (
          <>
        {aiResultSummary && !isGenerating && <div role="status" className="mx-3 mt-2 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
          <div className="flex items-center justify-between gap-2"><strong>{aiResultSummary.accepted}/{aiResultSummary.requested} accepted · {aiResultSummary.rejected} rejected · {aiResultSummary.corrected} key corrections</strong><button type="button" aria-label="Dismiss generation summary" onClick={()=>setAiResultSummary(null)}><X className="h-4 w-4"/></button></div>
          {aiResultSummary.rejected>0&&<p className="mt-1">{['ARCHIVED','ALREADY_ARCHIVED'].includes(aiResultSummary.archiveStatus||'')?'Rejected items archived.':'Archive not confirmed; contact administrator.'} Generate only the remaining {remainingAiQuestions} when ready.</p>}
          {aiResultSummary.issues.length>0&&<details className="mt-1"><summary className="cursor-pointer font-medium">Review findings</summary>{aiResultSummary.issues.map((f,i)=><p key={i} className="mt-1 break-words">Item {f.slot}: {f.detail}</p>)}</details>}
        </div>}
        {pendingGenerationJob && !isGenerating && <div className="px-6 py-2 bg-amber-50 text-amber-950 text-xs border-b border-amber-200 flex items-center justify-between gap-3">
          <span>{resumeJob?'A protected checkpoint is available. Resume only the remaining operation.':recoveryStatusMessage||'Previous AI generation requires reconciliation. Existing questions are preserved. Recheck before retrying.'}</span>
          {resumeJob&&<button type="button" className="rounded bg-purple-700 px-3 py-2 font-semibold text-white disabled:opacity-40" disabled={!canModify||!isPageReady||hasUnsavedQuestionEdits()} onClick={()=>void handleGenerateAi(resumeJob)}>{resumeJob.nextStage==='VERIFY'?'Resume Verification':'Resume Saving'}</button>}
          <button type="button" className="border border-amber-500 rounded px-2 py-1" onClick={()=>void recheckSavedGeneration()}>Recheck</button>
        </div>}
        {sessionClosed && (
          <div className="px-6 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 text-xs text-slate-700 shrink-0">
            <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            <span><strong>CNE Closed:</strong> Questions are view-only after completion/finalization or cancellation.</span>
          </div>
        )}

        {isLocked && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900 shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Question Bank is Locked:</strong> Participants have already submitted post-test responses. Questions, options, and answer keys are permanently immutable to preserve evaluation integrity.
            </span>
          </div>
        )}

        {/* Question List Content - 2-Column Wide Grid on Desktop */}
        <div role="region" id="cne-my-questions-panel" aria-label="My Post-Test Questions"
          className="cne-workspace-body min-w-0 min-h-0 flex-1 overflow-x-hidden overflow-y-auto bg-slate-50/40 p-3 text-xs flex flex-col sm:p-4">
          {!isGenerating && !generationOutcome && !confirmedSaveNeedsReview && !loading && !questionLoadError && <section aria-label="Add post-test questions" className="mx-auto mb-3 w-full max-w-[720px] space-y-1.5">
            <div className="mx-auto grid w-full max-w-[684px] grid-cols-1 gap-2 sm:grid-cols-3">
              <button type="button" onClick={() => void requestAiGeneration()} disabled={!canInteractWithQuestionTools || isAiGenerationUsed || isAiGenerationUnavailable || pendingGenerationJob}
                className="flex min-h-[54px] items-center gap-2 rounded-lg border border-purple-200 bg-white px-2.5 py-2 text-left text-purple-800 shadow-sm hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[58px]">
                {isAiGenerationUsed?<Lock className="h-4 w-4 shrink-0"/>:<Sparkles className="h-4 w-4 shrink-0"/>}
                <span className="min-w-0"><strong className="block text-xs font-semibold">{isAiGenerationUsed?'AI Target Complete / Used':pendingGenerationJob?'AI Generation Pending':`Generate ${remainingAiQuestions} MCQs with AI`}</strong><span className="mt-0.5 block text-[10px] leading-snug text-slate-600">{isAiGenerationUsed?'Five-question target or allowance completed':pendingGenerationJob?'Use recovery options above':'Create drafts from the CNE topic'}</span></span>
              </button>
              <button type="button" onClick={openQuestionBank} disabled={!canInteractWithQuestionTools || !!importingBankId}
                className="flex min-h-[54px] items-center gap-2 rounded-lg border border-purple-200 bg-white px-2.5 py-2 text-left text-purple-800 shadow-sm hover:bg-purple-50 disabled:opacity-50 sm:min-h-[58px]">
                <BookOpen className="h-4 w-4 shrink-0"/><span className="min-w-0"><strong className="block text-xs font-semibold">Question Bank</strong><span className="mt-0.5 block text-[10px] leading-snug text-slate-600">Search and import as drafts</span></span>
              </button>
              <button type="button" onClick={() => setShowManualTypePicker(open => !open)} disabled={!canInteractWithQuestionTools || !!importingBankId}
                className="flex min-h-[54px] items-center gap-2 rounded-lg border border-purple-200 bg-white px-2.5 py-2 text-left text-purple-800 shadow-sm hover:bg-purple-50 disabled:opacity-50 sm:min-h-[58px]">
                <Edit3 className="h-5 w-5 shrink-0"/><span className="min-w-0"><strong className="block text-xs font-semibold">Manual Question</strong><span className="mt-0.5 block text-[10px] leading-snug text-slate-600">Write a question and rationale</span></span>
              </button>
            </div>
            {showManualTypePicker && canInteractWithQuestionTools && (
              <div role="group" aria-label="Choose manual question type" className="mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/70 px-2.5 py-1.5 shadow-sm">
                <span className="whitespace-nowrap text-[11px] font-semibold text-purple-900">Question type:</span>
                <button type="button" onClick={() => handleAddManualQuestion('TEXT')}
                  className="inline-flex min-h-8 min-w-[58px] items-center justify-center rounded-md border border-purple-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-600">TEXT</button>
                <button type="button" onClick={() => handleAddManualQuestion('IMAGE')}
                  className="inline-flex min-h-8 min-w-[70px] items-center justify-center gap-1 rounded-md border border-purple-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-600"><ImageUp className="h-3.5 w-3.5"/>IMAGE</button>
                <button type="button" onClick={() => setShowManualTypePicker(false)} aria-label="Cancel manual question" className="inline-flex h-8 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-purple-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-600"><X className="h-3.5 w-3.5"/></button>
              </div>
            )}

          </section>}
          {/* Step-by-step Processing Status in Main Content Area */}
          {(isGenerating || generationOutcome) ? (
            <div role="status" aria-live="polite" className="mx-auto my-auto max-w-lg w-full rounded-2xl border border-purple-200 bg-purple-50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-bold text-purple-950">
                {generationOutcome==='failed'?<AlertTriangle className="h-4 w-4 shrink-0 text-amber-700"/>:<Loader2 className="h-4 w-4 shrink-0 animate-spin text-purple-700" aria-hidden="true"/>}
                {generationOutcome==='failed'?'AI Generation Stopped':reconciliationMessage?'Checking generation outcome…':generationStep===6?'Preparing questions for review…':'Generating topic-specific questions…'}</h3>
                <span className="text-xs tabular-nums text-purple-700">{formatProcessingTime(generationStartedAt?((generationFinishedAt||generationNow)-generationStartedAt)/1000:0)}</span>
              </div>
              {reconciliationMessage?<p className="text-xs text-slate-700">{reconciliationMessage}</p>:<ProcessingSteps labels={generationSteps} active={Math.max(1,generationStep)} running={isGenerating && generationOutcome==='running'} failed={generationOutcome==='failed'} details={topicVisibleDetails(generationProgress,reviewLoadingMessage)} now={generationFinishedAt||generationNow} />}
              {isGenerating && generationOutcome==='running' && generationProgressWarning && <p className="text-xs text-amber-800">Live model updates are temporarily unavailable. The next confirmed server response will advance the steps.</p>}
              {isGenerating && generationOutcome==='running' && !generationProgressWarning && !generationProgress?.updatedAt && !reconciliationMessage && generationStep<6 && <p className="text-xs text-slate-600">Waiting for server progress…</p>}
              {!isGenerating && <button type="button" onClick={()=>{setGenerationOutcome(null);setGenerationProgress(null);setGenerationStep(0);}} className="w-full rounded-lg bg-purple-700 px-4 py-2 text-xs font-bold text-white">Return to Questions</button>}
              <p className="text-[11px] text-slate-500">Processing time is elapsed time, not an estimate. AI drafts require educator review.</p>
            </div>
          ) : confirmedSaveNeedsReview ? (
            <div role="alert" className="my-auto py-12 text-center space-y-3 bg-white border border-amber-200 rounded-xl">
              <AlertTriangle className="w-9 h-9 mx-auto text-amber-700"/>
              <h4 className="text-sm font-bold text-amber-900">Questions saved — unable to load review</h4>
              <p className="text-xs text-slate-600">Your AI batch is saved. Retry Loading retrieves the saved questions and permissions only.</p>
              <button type="button" onClick={()=>void retrySavedReview()} className="px-3 py-2 rounded-lg bg-purple-700 text-white text-xs font-bold">Retry Loading</button>
            </div>
          ) : (loading || quotaLoading) ? (
            <div role="status" aria-live="polite" className="my-auto py-20 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-purple-600" />
              <span>Loading Post-Test questions and permissions…</span>
            </div>
          ) : (questionLoadError || quotaLoadError) ? (
            <div role="alert" className="my-auto py-12 text-center space-y-3 bg-white border border-rose-200 rounded-xl">
              <AlertTriangle className="w-9 h-9 mx-auto text-rose-600" />
              <h4 className="text-sm font-bold text-rose-900">Unable to Load Questions</h4>
              <p className="text-xs text-slate-600">{questionLoadError || quotaLoadError}</p>
              <button type="button" onClick={() => { void loadWorkspace(cneId,true); }} className="px-3 py-2 rounded-lg bg-purple-700 text-white text-xs font-bold">Retry Loading</button>
            </div>
          ) : showManualTypePicker && activeQuestions.length === 0 && replacedQuestions.length === 0 ? null : activeQuestions.length === 0 && replacedQuestions.length === 0 ? (
            <div className="mx-auto w-full max-w-[560px] rounded-xl border border-dashed border-purple-200 bg-white px-4 py-5 text-center space-y-1.5">
              <HelpCircle className="mx-auto h-8 w-8 text-slate-300 sm:h-10 sm:w-10" />
              <h4 className="text-sm font-bold text-slate-800">No Questions Added Yet</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Choose AI Generate, Question Bank, or Manual Question above to build this post-test.
              </p>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[840px] space-y-3">
              <div className="rounded-lg border border-purple-100 bg-white p-2.5 shadow-sm sm:p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900"><FileCheck2 className="h-4 w-4 text-purple-700"/> My Questions ({activeQuestions.length})</h4>
                  <span className="text-xs text-slate-600">{validFinalizedCount} Finalised · {activeQuestions.length-validFinalizedCount} Drafts</span>
                </div>
                {canModify && completeActiveCount>validFinalizedCount && !activeQuestions.some(q=>!String(q.id||'').startsWith('q_manual_')&&!q.isFinalized) && <button type="button" onClick={handleFinalizeAll} disabled={reviewControlsDisabled} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-40"><CheckCheck className="h-4 w-4"/> Finalise all complete manual drafts</button>}
                <nav aria-label="Jump to question" className="mt-2 flex flex-wrap gap-1.5">
                  {questions.map((q,idx)=>isActiveQuestion(q) && <button type="button" key={q.id||idx} onClick={()=>{setExpandedQuestionIds(prev=>new Set(prev).add(q.id));document.getElementById(`cne-posttest-question-${idx}`)?.scrollIntoView({behavior:'smooth',block:'start'});}} aria-label={`Question ${questions.slice(0,idx+1).filter(isActiveQuestion).length}, ${q.isFinalized?'Finalised':'Draft'}`} className={`min-h-10 min-w-10 rounded-md border px-2 text-xs font-bold ${q.isFinalized?'border-emerald-300 bg-emerald-50 text-emerald-800':'border-amber-300 bg-amber-50 text-amber-800'}`}>{questions.slice(0,idx+1).filter(isActiveQuestion).length}{q.isFinalized?' ✓':''}</button>)}
                </nav>
              </div>
              {/* Active Questions Container (1 Question per row across all screen sizes) */}
              <div className="grid w-full grid-cols-1 gap-2.5 items-start">
                {questions.map((q, idx) => {
                  if (!isActiveQuestion(q)) return null;
                  const isEditing = canModify && editingIndex === idx;
                  const expanded = isEditing || expandedQuestionIds.has(q.id);
                  const needsReview = /Review suggested:|Answer corrected by AI/i.test(q.authoritativeSource||'');
                  const activeOrdinal = questions.slice(0, idx + 1).filter(isActiveQuestion).length;

                  return (
                    <div
                      key={q.id || idx}
                      id={`cne-posttest-question-${idx}`}
                      className={`p-3 rounded-lg border transition-all ${
                        q.isFinalized
                          ? 'border-purple-200 bg-white shadow-xs'
                          : 'border-amber-200 bg-amber-50/30 shadow-2xs'
                      }`}
                    >
                      <button type="button" aria-expanded={expanded} className="flex w-full items-start gap-2 text-left text-sm font-semibold text-slate-900" onClick={()=>{if(isEditing){setEditingIndex(null);setExpandedQuestionIds(prev=>{const next=new Set(prev);next.delete(q.id);return next;});}else setExpandedQuestionIds(prev=>{const next=new Set(prev);if(next.has(q.id))next.delete(q.id);else next.add(q.id);return next;});}}>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-100 text-xs font-bold text-purple-800">{activeOrdinal}</span><span className="min-w-0 flex-1 break-words">{q.question||'Untitled question — complete draft'} <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${q.isFinalized?'bg-emerald-50 text-emerald-800':'bg-amber-100 text-amber-800'}`}>{q.isFinalized?'Finalised':'Draft'}</span>{needsReview&&<span className="block text-xs text-amber-800">Review suggested</span>}</span>{expanded?<ChevronUp className="h-4 w-4 shrink-0"/>:<ChevronDown className="h-4 w-4 shrink-0"/>}
                      </button>
                      {expanded&&<>
                      <div className="mt-2 mb-2 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">

                        {!isEditing&&/^q_ai_/i.test(q.id)&&persistedQuestionIdsRef.current.has(q.id)&&<AiOriginalComparison cneId={cneId} questionId={q.id} cache={originalComparisonCacheRef.current}/>}
                        {canModify && <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto" aria-label={`Question ${activeOrdinal} actions`}>
                          <button type="button" disabled={reviewControlsDisabled} onClick={()=>{setExpandedQuestionIds(prev=>new Set(prev).add(q.id));setEditingIndex(isEditing?null:idx);}} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-purple-800 disabled:opacity-40"><Edit3 className="h-4 w-4 shrink-0"/>{isEditing?'Done':'Edit'}</button>
                          <button type="button" disabled={reviewControlsDisabled} onClick={()=>handleToggleFinalized(idx)} className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-md border px-2 text-xs font-semibold disabled:opacity-40 ${q.isFinalized?'border-slate-300 bg-white text-slate-700':'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>{q.isFinalized?<Undo2 className="h-4 w-4 shrink-0"/>:<CheckCircle2 className="h-4 w-4 shrink-0"/>}{q.isFinalized?'Revert':'Finalise'}</button>
                          <button type="button" disabled={reviewControlsDisabled} onClick={()=>handleDeleteQuestion(idx)} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2 text-xs font-semibold text-rose-700 disabled:opacity-40"><Trash2 className="h-4 w-4 shrink-0"/>Delete</button>
                        </div>}
                        </div>

                        {(String(q.id || '').startsWith('q_bank_') || Boolean(q.authoritativeSource)) && (
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            {String(q.id || '').startsWith('q_bank_') && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] text-indigo-800">
                                <BookOpen className="h-2.5 w-2.5" /> Imported from Question Bank
                              </span>
                            )}
                            {q.authoritativeSource && (
                              <span className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] ${/Review suggested:|Answer corrected by AI/.test(q.authoritativeSource)?'border-amber-300 bg-amber-50 text-amber-900':'border-slate-200 bg-slate-100 text-slate-700'}`} title={`Source: ${q.authoritativeSource}`}>
                                <BookOpen className="h-2.5 w-2.5 shrink-0" />
                                <span className="min-w-0 break-words whitespace-normal">{q.authoritativeSource}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mt-2 border-t border-slate-100 pt-2">
                          {/* Compact one-row manual type selector + upload */}
                          {isEditing && canModify && String(q.id || '').startsWith('q_manual_') && (
                            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-2.5 py-2">
                              <span className="text-[11px] font-semibold text-slate-700">Question Type:</span>
                              {(['TEXT','IMAGE'] as const).map(type => (
                                <button key={type} type="button"
                                  aria-pressed={q.questionType === type}
                                  onClick={() => handleSelectManualQuestionType(idx,type)}
                                  disabled={reviewControlsDisabled}
                                  className={`min-h-8 rounded-md border px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-50 ${q.questionType===type ? 'border-indigo-600 bg-indigo-100 text-indigo-900 ring-1 ring-indigo-500' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>{type}</button>
                              ))}
                              {q.questionType === 'IMAGE' && (
                                <div className="ml-auto flex flex-wrap items-center gap-2">
                                  <label className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-800 ${uploadingImageId?'opacity-50 pointer-events-none':''}`}>
                                    <ImageUp className="h-3.5 w-3.5" />
                                    {uploadingImageId===q.id?'Uploading…':q.imageFileId?'Replace Image':'Upload Image'}
                                    <span className="text-[10px] font-normal text-slate-500">Max 3 MB</span>
                                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={reviewControlsDisabled}
                                      onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void handleUploadQuestionImage(idx,f);}} />
                                  </label>
                                  {q.imageFileId && <button type="button" disabled={reviewControlsDisabled} className="text-[11px] font-semibold text-rose-700 underline disabled:opacity-40" onClick={()=>handleUpdateQuestion(idx,{imageFileId:''})}>Remove</button>}
                                </div>
                              )}
                            </div>
                          )}
                          {/* Question Text & Options */}
                      {isEditing && canModify ? (
                        q.questionType === 'TEXT' || q.questionType === 'IMAGE' ? (
                        <fieldset disabled={reviewControlsDisabled} className="min-w-0 max-w-[880px] space-y-2 mt-2 disabled:opacity-70">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Question Stem:
                            </label>
                            <textarea
                              rows={3}
                              aria-label="Question stem"
                              value={q.question}
                              onChange={(e) => handleUpdateQuestion(idx, { question: e.target.value })}
                              className="w-full resize-y [field-sizing:content] min-h-24 p-2 bg-slate-50 border border-slate-300 rounded-lg text-base sm:text-sm"
                            />
                          </div>

                          {q.questionType==='IMAGE' && q.imageFileId && <CNEQuestionImage cneId={cneId} questionId={persistedQuestionIdsRef.current.has(q.id)?q.id:undefined} imageFileId={q.imageFileId} localPreview={localImagePreviews[q.imageFileId]} compact />}
                          <div className="grid grid-cols-1 gap-2">
                            {(['A', 'B', 'C', 'D', 'E', 'F'] as const).map((optKey) => (
                              <div key={optKey} className="flex items-center gap-2">
                                <span className="font-bold text-slate-700 w-4">{optKey}:</span>
                                <textarea rows={2} aria-label={`Option ${optKey}`}
                                  value={q.options[optKey]||''}
                                  placeholder={optKey==='E'||optKey==='F'?'Optional':undefined}
                                  onChange={(e) => handleOptionChange(idx, optKey, e.target.value)}
                                  className="flex-1 min-w-0 min-h-12 resize-y [field-sizing:content] p-2 bg-slate-50 border border-slate-300 rounded-lg text-base sm:text-sm"
                                />
                              </div>
                            ))}
                          </div>

                          <label className="block text-sm font-semibold">Response format <select aria-label="Question response format" value={q.responseFormat||''} onChange={e=>handleUpdateQuestion(idx,{responseFormat:e.target.value as 'SINGLE_SELECT'|'MULTI_SELECT',correctOption:''})} className="ml-2 rounded border px-2 py-2"><option value="" disabled>Select response format</option><option value="SINGLE_SELECT">Single Select</option><option value="MULTI_SELECT">Multiple Select</option></select></label>
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="text-[11px] font-bold text-slate-700">Correct Option(s):</label>
                            <div className="flex flex-wrap gap-2">
                              {(['A', 'B', 'C', 'D', 'E', 'F'] as const).filter(k=>Boolean(String(q.options[k]||'').trim())).map((optKey) => (
                                <label key={optKey} className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type={q.responseFormat==='MULTI_SELECT'?'checkbox':'radio'}
                                    name={`correct_${idx}`}
                                    checked={q.correctOption.split(',').map(k=>k.trim()).includes(optKey)}
                                    onChange={()=>{const keys=q.correctOption.split(',').filter(Boolean);handleUpdateQuestion(idx,{correctOption:q.responseFormat==='MULTI_SELECT'?(keys.includes(optKey)?keys.filter(k=>k!==optKey):[...keys,optKey]).sort().join(','):optKey});}}
                                    className="text-purple-600 focus:ring-purple-500"
                                  />
                                  <span className="font-bold">{optKey}</span>
                                </label>
                              ))}
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Clinical Explanation / Rationale:
                            </label>
                            <textarea rows={4} aria-label="Clinical rationale"
                              value={q.explanation || ''}
                              onChange={(e) => handleUpdateQuestion(idx, { explanation: e.target.value })}
                              placeholder="Evidence-based reasoning shown to participants in review..."
                              className="w-full min-h-28 resize-y [field-sizing:content] p-2 bg-slate-50 border border-slate-300 rounded-lg text-base sm:text-sm"
                            />
                          </div>

                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingIndex(null)}
                              className="px-3 py-1 bg-purple-600 text-white rounded-md text-xs font-bold"
                            >
                              Done Editing
                            </button>
                          </div>
                        </fieldset>
                        ) : <p role="status" className="rounded-lg border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900">Select TEXT or IMAGE above to open the question editor.</p>
                      ) : (
                        <div>
                          {q.questionType==='IMAGE' && q.imageFileId && (visibleImageIds.has(q.id) ? <CNEQuestionImage cneId={cneId} questionId={persistedQuestionIdsRef.current.has(q.id)?q.id:undefined} imageFileId={q.imageFileId} localPreview={localImagePreviews[q.imageFileId]} /> : <button type="button" className="mb-2 min-h-11 rounded-md border border-indigo-200 px-3 text-sm font-semibold text-indigo-800" onClick={()=>setVisibleImageIds(prev=>new Set(prev).add(q.id))}>Show clinical image</button>)}
                          

                          <div className="grid grid-cols-1 gap-1.5">
                            {(['A', 'B', 'C', 'D', 'E', 'F'] as const).filter(k=>Boolean(String(q.options[k]||'').trim())).map((optKey) => {
                              const isCorrect = q.correctOption.split(',').map(k=>k.trim()).includes(optKey);
                              return (
                                <div
                                  key={optKey}
                                  className={`p-2 rounded-lg border flex items-start gap-2 ${
                                    isCorrect
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-medium'
                                      : 'bg-slate-50/80 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className={`font-bold shrink-0 ${isCorrect ? 'text-emerald-700' : 'text-slate-500'}`}>
                                    {optKey}.
                                  </span>
                                  <span className="min-w-0 flex-1 break-words text-sm leading-relaxed">{q.options[optKey]}</span>
                                  {isCorrect && (
                                    <span className="text-[10px] font-bold text-emerald-700 uppercase shrink-0">
                                      ✓ Correct
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {q.explanation && (
                            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 bg-slate-50 p-3 rounded-lg mt-2 border border-slate-200">
                              <strong>Rationale:</strong> {q.explanation}
                            </p>
                          )}
                        </div>
                      )}
                      </div>
                      
                      </>}
                    </div>
                  );
                })}
              </div>

              {/* Collapsible Question History */}
              {replacedQuestions.length > 0 && (
                <div className="mt-4 border border-slate-200 rounded-xl bg-slate-100/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowHistory(!showHistory)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-600 hover:bg-slate-200/50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-slate-500" />
                      <span>Question History ({replacedQuestions.length})</span>
                    </div>
                    {showHistory ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </button>

                  {showHistory && (
                    <div className="p-4 border-t border-slate-200 space-y-3 bg-white">
                      {replacedQuestions.map((rq, rIdx) => (
                        <div
                          key={rq.id || rIdx}
                          className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-600 opacity-75"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                              {rq.status || 'REPLACED'}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">{rq.id}</span>
                          </div>
                          <p className="text-xs line-through text-slate-500 mb-1">{rq.question}</p>
                          {rq.authoritativeSource && (
                            <p className="text-[10px] text-slate-400">Source: {rq.authoritativeSource}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
          </>
        )}

        {confirmation && <QuestionActionConfirmation action={confirmation} onCancel={cancelConfirmation} onConfirm={confirmAction}/>}

        {/* Single compact footer row: progress + Save actions. Keep the five-question rule in the existing Save & Next disabled state. */}
        {activeView === 'questions' && <div className="cne-workspace-actions shrink-0 border-t border-slate-200 bg-white px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:px-4 sm:py-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1.5" title="Minimum five finalized questions required to activate the evaluation QR">
                <span className="text-sm font-extrabold tabular-nums text-purple-800">{validFinalizedCount}/5</span>
                <span className="text-[11px] font-semibold text-purple-800">Finalised</span>
                <div role="progressbar" aria-label="Minimum finalized post-test questions" aria-valuenow={Math.min(5,validFinalizedCount)} aria-valuemin={0} aria-valuemax={5} className="h-1.5 w-12 overflow-hidden rounded-full bg-purple-200">
                  <div className="h-full rounded-full bg-purple-700 transition-all" style={{width:`${Math.min(100,validFinalizedCount*20)}%`}} />
                </div>
              </div>
              {hasUnsavedChanges && <span role="status" className="text-xs font-medium text-amber-800">Unsaved changes</span>}
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900">{activeQuestions.length - validFinalizedCount} Drafts</span>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2">
              {canModify && <button type="button" onClick={() => void performSaveQuestions(false)} disabled={reviewControlsDisabled || incompleteActiveCount > 0 || (activeQuestions.length === 0 && !hasUnsavedChanges)}
                className="min-h-11 min-w-[96px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-40 sm:px-4">Save Drafts</button>}
              {canModify && <button type="button" onClick={() => void performSaveQuestions(true)}
                disabled={reviewControlsDisabled || validFinalizedCount < 5 || validFinalizedCount > 10 || incompleteActiveCount > 0}
                className="flex min-h-11 min-w-[112px] items-center justify-center gap-1.5 rounded-lg bg-purple-700 px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-purple-800 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
                title="Save at least 5 valid finalized questions and open QR">
                {isSaving ? <><Loader2 className="h-3.5 w-3.5 animate-spin"/><span>Saving...</span></> : <><span>Save &amp; Next</span><ArrowRight className="h-3.5 w-3.5"/></>}
              </button>}
            </div>
          </div>
          {incompleteActiveCount > 0 && <p role="status" className="mt-1.5 text-[10px] text-amber-800">Complete {incompleteActiveCount} incomplete active question(s) before saving.</p>}
        </div>}

      </div>
    </div>
    </WorkspacePage>
  );
};
