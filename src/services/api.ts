import {mergeCreatedRecord56,mergeQuestionProgress56,mergeFinalizedProgress56,mergeMaterialProgress57} from './mutationCache56';
import {mergeWardCreatedRecords55,mergeAttendanceProgress55} from './mutationCache55';
import type { ProcessingProgress } from '../components/cne/ProcessingSteps';
import type { TopicGenerationStage, TopicGenerationStageResult } from '../components/cne/topicGenerationStages';
import { getIndiaTodayIsoDate } from '../utils';
import { recordApiTiming, getApiTimings, clearApiTimings, apiTimingGeneration, beginApiTiming } from './apiTiming';
import { decodeReportResponse, retrieveReportWire } from './reportTransport';
import { readMemoryCached, invalidateMemoryCache, clearMemoryCache, peekMemoryResponse, getMemoryCacheStats, getCacheGeneration, seedMemoryResponse, getMemorySnapshot, restoreMemorySnapshot, isMemoryResponsePending, invalidateMemoryKey } from './memoryCache';
import {
  ApiResponse,
  Area,
  TeachingMode,
  KayakalpModule,
  CNERecord,
  ProgramImpactStats,
  HomeDashboardData,
  Employee,
  GalleryItem,
  NewsEventItem,
  QuickLinkItem,
  RoleMapping,
  SessionUser,
  UserRole,
  CoordinatorDeskInfo,
  CNEQuestion,
  CNEReferenceBankItem,
  CNEReferenceMaterial,
  CNELearningResourceMetadata,
  CNENursingReferenceResource,
  CNENursingReferenceDriveFile,
  CNENursingReferenceIndexStatus,
  CNEAiQuotaInfo,
  CNEParticipantsSummary,
  CNEActivityProgress,
  PostTestSubmissionResult,
  SheetAuditItem,
  WardLevelCneOutcomeRow,
  CneInterestRegistration,
  CneInterestStatusResponse,
  CneInterestedParticipantsResponse,
  CNEAnalytics, CNEAnalyticsRegister, CNEReportPeriod,
  DeletedCNEArchivePage, DeletedCNEArchiveDetails,
  QuizHomeData, QuizAttempt, QuizQuestion, QuizResult, QuizHistoryItem, ClinicalInsight
} from '../types';
import {
  INITIAL_AREAS,
  INITIAL_CNE_RECORDS,
  INITIAL_UPCOMING_CLASSES,
  INITIAL_GALLERY,
  INITIAL_NEWS_EVENTS,
  INITIAL_QUICK_LINKS,
  INITIAL_COORDINATOR_DESK,
  INITIAL_PROGRAM_IMPACT
} from './initialData';

let _inMemoryCNERecords: CNERecord[] = [...INITIAL_CNE_RECORDS, ...INITIAL_UPCOMING_CLASSES];
let _inMemoryAreas: Area[] = [...INITIAL_AREAS];
let _inMemoryCoordinatorDesk: CoordinatorDeskInfo = { ...INITIAL_COORDINATOR_DESK };
let _inMemoryNews: NewsEventItem[] = [...INITIAL_NEWS_EVENTS];
let _inMemoryQuickLinks: QuickLinkItem[] = [...INITIAL_QUICK_LINKS];
let _inMemoryGallery: GalleryItem[] = [...INITIAL_GALLERY];


const STORAGE_KEYS = {
  SESSION: 'cne_session_user'
};
export const CNE_SESSION_STORAGE_KEY = STORAGE_KEYS.SESSION;
export const CNE_SESSION_CHANGED_EVENT = 'cne:session-changed';

/**
 * Public QR Post-Test identity flow.
 *
 * INTERNAL participants identify themselves with Employee ID only. The backend
 * resolves the registered EmailID from Officers data and sends the OTP there.
 * EXTERNAL participants supply Name + Email and prove ownership of that email.
 */
export type PostTestOtpRequest =
  | {
      qrToken: string;
      participantType: 'INTERNAL';
      employeeId: string;
    }
  | {
      qrToken: string;
      participantType: 'EXTERNAL';
      name: string;
      email: string;
    };

export type PostTestOtpVerificationRequest =
  | {
      qrToken: string;
      participantType: 'INTERNAL';
      employeeId: string;
      challengeId: string;
      otp: string;
    }
  | {
      qrToken: string;
      participantType: 'EXTERNAL';
      name: string;
      email: string;
      challengeId: string;
      otp: string;
    };

export interface PostTestOtpRequestData {
  challengeId: string;
  participantType: 'INTERNAL' | 'EXTERNAL';
  maskedEmail: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface PostTestParticipantVerificationData {
  cneId: string;
  participantType: 'INTERNAL' | 'EXTERNAL';
  participantId: string;
  participantName: string;
  employeeId?: string;
  designation?: string;
  email?: string;
  maskedEmail?: string;
  verificationToken: string;
}

export interface PasswordOtpRequestData {
  challengeId: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  employeeName?: string;
}

export interface PasswordOtpVerificationData {
  verificationToken: string;
  expiresInSeconds: number;
}

export interface PasswordSetupResult {
  passwordVersion: number;
}

/**
 * Explicit allowlist of genuinely public, non-sensitive CMS/display actions
 * permitted to persist in browser localStorage for UI hydration and offline fallback.
 */
const PUBLIC_CACHEABLE_ACTIONS: ReadonlySet<string> = new Set([
  'getCoordinatorDesk',
  'getNewsEvents',
  'getQuickLinks',
  'getGallery'
]);

/**
 * Truly public endpoints should not carry a logged-in user's session token.
 * This avoids unnecessary verifySession / credential-state work on public CMS reads.
 * Actions whose response changes by identity (for example getCNERecords and
 * getProgramImpact) are intentionally excluded.
 */
const PUBLIC_UNAUTHENTICATED_ACTIONS: ReadonlySet<string> = new Set([
  'login',
  'requestPasswordOtp',
  'verifyPasswordOtp',
  'setPasswordWithOtp',
  'requestPostTestOtp',
  'verifyPostTestOtp',
  'getAreas',
  'getTeachingModes',
  'getKayakalpModules',
  'getCoordinatorDesk',
  'getNewsEvents',
  'getQuickLinks',
  'getChairpersonPhoto'
]);

type CNEQuestionWorkspace = {questions:CNEQuestion[];isLocked:boolean;quota:CNEAiQuotaInfo;job:{state:string;canResume?:boolean;runId?:string;nextStage?:'VERIFY'|'SAVE';message?:string;lastErrorCode?:string}};
// Date-sensitive dashboard/image cache cannot carry today's insight across IST midnight.
const quizDayTtl=(max:number)=>Math.min(max,86_400_000-((Date.now()+19_800_000)%86_400_000));
const MASTER_MEMORY_TTL_MS = 60 * 60 * 1000;
const CACHE_INVALIDATION_KEY = 'cne_cache_invalidation_v26';
const CACHE_PUBLIC_TTLS: Record<string,number> = {getNewsEvents:30*60_000,getQuickLinks:60*60_000,getCoordinatorDesk:60*60_000,getGallery:30*60_000};
const RECORD_DEPENDENCIES = ['getCNEQuestionWorkspace','getCNEScheduleAll','getCNEScheduleById','getMyCNERecordsPage','getHomeDashboard','getCNEActivityProgress','getCNEParticipants','getCNEQuestions','getReferenceMaterial','getProgramImpact','getWardLevelCneOutcomeReport','getCNEAnalytics','listLearningResources','getMyCneInterestStatus'];

const PER_CNE_CACHE_ACTIONS = new Set(['getCNEQuestionWorkspace','getCNEScheduleById','getCNEActivityProgress','getCNEParticipants','getCNEQuestions','getReferenceMaterial','getMyCneInterestStatus']);
const PARTICIPANT_DEPENDENCIES = ['getCNEQuestionWorkspace','getCNEParticipants','getCNEQuestions','getCNEActivityProgress','getCNEScheduleById','getCNEScheduleAll','getMyCNERecordsPage','getCNEAnalytics','getProgramImpact','getWardLevelCneOutcomeReport','getHomeDashboard'];
function applyCacheInvalidation(actions:string[]|null,cneId?:string) {
  const target=String(cneId||'').trim().toUpperCase();
  if(actions===null)clearMemoryCache();else actions.forEach(a=>invalidateMemoryCache(a,target&&PER_CNE_CACHE_ACTIONS.has(a)?params=>{
    const id=String((params as {cneId?:string}|null)?.cneId||'').trim().toUpperCase();
    return !id||id===target;
  }:undefined));
  try{if(actions===null){for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('cne_cache_'))localStorage.removeItem(k);}}else actions.forEach(a=>localStorage.removeItem(`cne_cache_${a}`));}catch{}
}
function publishCacheInvalidation(actions:string[]|null,cneId?:string){
  applyCacheInvalidation(actions,cneId);
  // Dataset names and optional CNE ID only; never employee identities or tokens. Storage events do not echo to the sending tab.
  try{localStorage.setItem(CACHE_INVALIDATION_KEY,JSON.stringify({actions,cneId,nonce:Math.random()}));localStorage.removeItem(CACHE_INVALIDATION_KEY);}catch{}
}
if(typeof window!=='undefined' && typeof window.addEventListener==='function')window.addEventListener('storage',event=>{
  if(event.key===STORAGE_KEYS.SESSION){clearMemoryCache();return;}
  if(event.key!==CACHE_INVALIDATION_KEY||!event.newValue)return;
  try{const m=JSON.parse(event.newValue);if(m.actions===null||(Array.isArray(m.actions)&&m.actions.length<=100&&m.actions.every((a:unknown)=>typeof a==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,100}$/.test(a))))applyCacheInvalidation(m.actions,typeof m.cneId==='string'&&m.cneId.length<=128?m.cneId:undefined);}catch{}
});
/**
 * Explicit denylist of protected, user-specific, management, participant,
 * question/answer-key, token, and quota read actions that must NEVER be
 * written to or served from browser localStorage.
 */
const NEVER_CACHEABLE_PROTECTED_ACTIONS: ReadonlySet<string> = new Set([
  'getCNEQuestionWorkspace',
  'getCNEQuestions',
  'getPostTestQuestions',
  'getCNEQuestionImage',
  'uploadCNEQuestionImage',
  'getPostTestSubmissionResult',
  'requestPostTestOtp',
  'verifyPostTestOtp',
  'requestPasswordOtp',
  'verifyPasswordOtp',
  'setPasswordWithOtp',
  'getCNEParticipants',
  'getRoles',
  'getQRToken',
  'getAiQuota',
  'getCNEActivityProgress',
  'getReferenceMaterial',
  'getCNERecords',
  'getMyCNERecordsPage',
  'getCNEScheduleAll',
  'getWardLevelCneOutcomeReport',
  'getCNEAnalytics',
  'getCNEScheduleById',
  'getProgramImpact',
  'getAreas',
  'getTeachingModes',
  'getKayakalpModules',
  'getOfficersDropdown',
  'listLearningResources',
  'downloadLearningResource',
  'listNursingReferenceResources',
  'downloadNursingReferenceResource',
  'registerCneInterest',
  'withdrawCneInterest',
  'getMyCneInterestStatus',
  'getCneInterestedParticipants'
]);

export function isPublicCacheableAction(action: string): boolean {
  if (!action || typeof action !== 'string') return false;
  const normalized = action.trim();
  if (!normalized || NEVER_CACHEABLE_PROTECTED_ACTIONS.has(normalized)) {
    return false;
  }
  return PUBLIC_CACHEABLE_ACTIONS.has(normalized);
}

function purgeNonPublicCaches(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('cne_cache_')) {
        const actionName = k.slice('cne_cache_'.length);
        if (!isPublicCacheableAction(actionName)) {
          keysToRemove.push(k);
        }
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

const RECOGNIZED_USER_ROLES: ReadonlySet<string> = new Set([
  'ADMIN',
  'AREA_INCHARGE',
  'EMPLOYEE'
]);

function isMockOrInvalidToken(token: unknown): boolean {
  if (typeof token !== 'string') return true;
  const trimmed = token.trim();
  if (!trimmed) return true;
  const prefixPreview = 'preview' + '-token-';
  const prefixMock = 'mock' + '_token_';
  return trimmed.startsWith(prefixPreview) || trimmed.startsWith(prefixMock);
}

function isValidAuthenticatedSessionUser(user: any): user is SessionUser {
  if (!user || typeof user !== 'object') return false;
  const empId = typeof user.employeeId === 'string' ? user.employeeId.trim() : '';
  const role = typeof user.role === 'string' ? user.role.trim().toUpperCase() : '';
  if (!empId) return false;
  if (!RECOGNIZED_USER_ROLES.has(role)) return false;
  if (isMockOrInvalidToken(user.token)) return false;
  return true;
}

// Actively purge legacy mock credential storage, fake preview/mock sessions, non-public caches, or environment mode flags from browser storage
try {
  localStorage.removeItem('cne_user_creds');
  localStorage.removeItem('CNE_ENVIRONMENT_MODE');
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith('CNE_CUSTOM_APPS_SCRIPT')) {
      localStorage.removeItem(k);
    }
  }
  purgeNonPublicCaches();
  const rawStoredSession = localStorage.getItem(STORAGE_KEYS.SESSION);
  if (rawStoredSession) {
    try {
      const parsedSession = JSON.parse(rawStoredSession);
      const storedToken = String(parsedSession?.token || '').trim();
      if (
        storedToken.startsWith('preview-token-') ||
        storedToken.startsWith('mock_token_') ||
        !isValidAuthenticatedSessionUser(parsedSession)
      ) {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
      }
    } catch {
      localStorage.removeItem(STORAGE_KEYS.SESSION);
    }
  }
} catch (e) {}

/**
 * Safely normalize Duration to standard HH:MM:SS duration string.
 * Duration in Google Sheets can be returned as:
 * 1. Formatted display string from getDisplayValues() (e.g. "1:00:00", "1:30:00", "0:30:00", "15:00:00")
 * 2. Date object from getValues() (e.g. Sat Dec 30 1899 01:30:00 GMT+...)
 * 3. Numeric serial fraction of a day (e.g. 1/24 = 0.041666... for 1 hr, 1.5/24 = 0.0625 for 1.5 hrs)
 * 4. Existing string representation or ISO/Date string
 * Note: Duration can exceed 24 hours (e.g. 25:00:00, 120:00:00). It must NEVER be converted to a JavaScript Date object.
 */
export function formatDurationValue(rawValue: any, displayValue?: any): string {
  const secondsToDuration = (totalSeconds: number): string => {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '';
    const rounded = Math.round(totalSeconds);
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const seconds = rounded % 60;
    const hh = hours < 10 ? `0${hours}` : String(hours);
    const mm = minutes < 10 ? `0${minutes}` : String(minutes);
    const ss = seconds < 10 ? `0${seconds}` : String(seconds);
    return `${hh}:${mm}:${ss}`;
  };

  const parseColonDuration = (value: any): string => {
    if (value === null || value === undefined) return '';
    const str = String(value).trim();
    if (!str) return '';
    const match = str.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
    if (!match) return '';
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = match[3] === undefined ? 0 : Number(match[3]);
    if (!Number.isFinite(hours) || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return '';
    return secondsToDuration((hours * 3600) + (minutes * 60) + seconds);
  };

  // 1. Prefer a valid Google Sheets display value when it is already a duration string.
  // Plain decimal display values are intentionally not used here because raw numeric Sheet
  // values are day fractions (for example, 0.0625 = 1.5 hours).
  const displayDuration = parseColonDuration(displayValue);
  if (displayDuration) return displayDuration;

  // 2. Google Sheets stores time/duration-formatted numeric cells as day fractions.
  if (typeof rawValue === 'number' && Number.isFinite(rawValue) && rawValue >= 0) {
    return secondsToDuration(rawValue * 86400);
  }

  // 3. Strings may be HH:MM[:SS] or decimal hours (for example, "1.5" = 01:30:00).
  if (typeof rawValue === 'string') {
    const str = rawValue.trim();
    if (!str) return '';

    const stringDuration = parseColonDuration(str);
    if (stringDuration) return stringDuration;

    const decimalHoursMatch = str.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?$/i);
    if (decimalHoursMatch) {
      const decimalHours = Number(decimalHoursMatch[1]);
      if (Number.isFinite(decimalHours) && decimalHours >= 0) {
        return secondsToDuration(decimalHours * 3600);
      }
    }

    // Google Sheets/Apps Script can sometimes serialize time cells as 1899/GMT date strings.
    if (str.includes('1899') || str.includes('GMT')) {
      const parsedDate = new Date(str);
      if (!Number.isNaN(parsedDate.getTime())) {
        return secondsToDuration(
          (parsedDate.getHours() * 3600) +
          (parsedDate.getMinutes() * 60) +
          parsedDate.getSeconds()
        );
      }
    }
  }

  // 4. Google Sheets can also return an actual Date object for time-formatted cells under 24 hours.
  if (Object.prototype.toString.call(rawValue) === '[object Date]' || rawValue instanceof Date) {
    const d = rawValue as Date;
    if (!Number.isNaN(d.getTime())) {
      return secondsToDuration(
        (d.getHours() * 3600) +
        (d.getMinutes() * 60) +
        d.getSeconds()
      );
    }
  }

  // Missing or invalid duration must never fabricate training time.
  return '';
}


export class ApiService {
  static getClinicalInsightsAdmin(): Promise<ApiResponse<{insights:ClinicalInsight[]}>> {return this.executeAction('getClinicalInsightsAdmin');}
  static getClinicalInsightImage(insightId:string,revision=''): Promise<ApiResponse<{insightId:string;mimeType:string;base64Data:string}>> {return this.cachedRead('getClinicalInsightImage',{insightId,revision,day:getIndiaTodayIsoDate()},quizDayTtl(15*60_000),false,{insightId});}
  static uploadClinicalInsightImage(base64Data:string,mimeType:string): Promise<ApiResponse<{imageFileId:string}>> {return this.executeAction('uploadClinicalInsightImage',{base64Data,mimeType});}
  static async saveClinicalInsight(data:{insightId?:string;imageFileId:string;displayOrder:number;active:boolean;mode?:string;overrideDate?:string}): Promise<ApiResponse<{insightId:string;saved:boolean}>> {
    const res = await this.executeAction<{insightId:string;saved:boolean}>('saveClinicalInsight',data);
    publishCacheInvalidation(['getQuizHomeDashboard','getClinicalInsightImage']);
    return res;
  }
  static async syncClinicalInsightFolder(): Promise<ApiResponse<{added:number;scanned:number;requiresReview:boolean}>> {
    const res = await this.executeAction<{added:number;scanned:number;requiresReview:boolean}>('syncClinicalInsightFolder');
    publishCacheInvalidation(['getQuizHomeDashboard','getClinicalInsightImage']);
    return res;
  }
  static getQuizLearningAnalysis(): Promise<ApiResponse<import('../types').QuizLearningAnalysis>> {return this.executeAction('quizLearningTools',{mode:'ANALYSIS'});}
  static getQuizRevisionQuestions(ids:string[]): Promise<ApiResponse<{questions:QuizQuestion[];unavailable:number}>> {return this.executeAction('quizLearningTools',{mode:'PRACTICE',ids});}
  static submitLearningFeedback(params:Record<string,unknown>): Promise<ApiResponse<{id:string;alreadySaved?:boolean}>> {return this.executeAction('learningFeedback',{...params,mode:'SUBMIT'});}
  static getLearningFeedback(kind:'QUESTION'|'APP',offset:number): Promise<ApiResponse<import('../types').FeedbackList>> {return this.executeAction('learningFeedback',{mode:'LIST',kind,offset});}
  static getQuestionFeedbackDetail(id:string,questionId:string): Promise<ApiResponse<import('../types').QuestionFeedbackDetail>> {return this.executeAction('learningFeedback',{mode:'QUESTION_DETAIL',kind:'QUESTION',id,questionId});}
  static async correctQuestionFeedback(id:string,questionId:string,version:string,edits:Record<string,string>,resolve:boolean,response:string): Promise<ApiResponse<import('../types').QuestionFeedbackCorrection>> {
    try{return await this.executeAction('learningFeedback',{mode:'CORRECT',kind:'QUESTION',id,questionId,version,edits,resolve,response});}
    finally{publishCacheInvalidation(['getQuizHomeDashboard']);}
  }
  static reviewLearningFeedback(kind:'QUESTION'|'APP',id:string,status:string,response:string): Promise<ApiResponse<{id:string}>> {return this.executeAction('learningFeedback',{mode:'REVIEW',kind,id,status,response});}
  static getQuizMyHistory(offset:number): Promise<ApiResponse<{items:QuizHistoryItem[];hasMore:boolean}>> {return this.executeAction('getQuizMyHistory',{offset});}
  static getQuizHomeCore(forceFresh=false): Promise<ApiResponse<Pick<QuizHomeData, 'activeAttempt'>>> {return this.cachedRead('getQuizHomeCore',{},60_000,forceFresh);}
  static getQuizHomeDashboard(forceFresh=false): Promise<ApiResponse<Omit<QuizHomeData, 'activeAttempt'>>> {
    // Only dashboard summaries, never live attempts or scored question keys.
    return this.getSessionUser() ? this.cachedRead('getQuizHomeDashboard', {day:getIndiaTodayIsoDate()}, quizDayTtl(5*60_000),forceFresh,{}) : this.executeAction('getQuizHomeDashboard');
  }
  // Invalidate on confirmed or ambiguous outcomes; cancel in-flight stale reads in both tabs.
  private static async quizMutation<T>(action:string,params:Record<string,any>,dashboard=false):Promise<ApiResponse<T>> {
    try{return await this.executeAction<T>(action,params);}finally{publishCacheInvalidation(dashboard?['getQuizHomeCore','getQuizHomeDashboard']:['getQuizHomeCore']);}
  }
  static startQuizScored(units:string[], questionCount:number,responseFormat:string='ALL'): Promise<ApiResponse<QuizAttempt>> {return this.quizMutation('startQuizScored',{units,questionCount,responseFormat});}
  static getQuizScoredBatch(attemptId:string,start:number): Promise<ApiResponse<{questions:QuizQuestion[];start:number;total:number}>> {return this.executeAction('getQuizScoredBatch',{attemptId,start});}
  static saveQuizScoredBatch(attemptId:string,start:number,answers:string[]): Promise<ApiResponse<{saved:boolean;committedCount:number;alreadySaved:boolean}>> {return this.quizMutation('saveQuizScoredBatch',{attemptId,start,answers});}
  static cancelQuizScored(attemptId:string): Promise<ApiResponse<{cancelled:boolean}>> {return this.quizMutation('cancelQuizScored',{attemptId});}
  static async completeQuizScored(attemptId:string): Promise<ApiResponse<QuizResult>> {
    return this.quizMutation<QuizResult>('completeQuizScored',{attemptId},true);
  }
  static getQuizScoredResult(attemptId:string): Promise<ApiResponse<QuizResult>> {return this.executeAction('getQuizScoredResult',{attemptId});}
  static getQuizPracticeBatch(units:string[],exclude:string[],answeredCount:number,lastImageAt:number,unitCounts:Record<string,number>,responseFormat:string='ALL',formatCounts:Record<string,number>={}): Promise<ApiResponse<{questions:QuizQuestion[];exhausted:boolean;lastImageAt:number;unitCounts:Record<string,number>;formatCounts:Record<string,number>}>> {return this.executeAction('getQuizPracticeBatch',{units,exclude,answeredCount,lastImageAt,unitCounts,responseFormat,formatCounts});}
  static getQuizImage(questionId:string,attemptId?:string): Promise<ApiResponse<{mimeType:string;base64Data:string}>> {return this.executeAction('getQuizImage',{questionId,attemptId});}

  /**
   * Get configured Google Apps Script Web App URL
   */
  static getAppsScriptUrl(): string {
    const envUrl = (import.meta as any).env?.VITE_APPS_SCRIPT_URL;
    if (envUrl && typeof envUrl === 'string' && envUrl.trim() !== '') {
      const trimmed = envUrl.trim();
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return trimmed;
        }
      } catch {
        return '';
      }
    }
    return '';
  }

  private static executeLocalMockAction<T = any>(
    action: string,
    _params: Record<string, any> = {},
    session: SessionUser | null
  ): ApiResponse<T> {
    switch (action) {
      case 'login':
      case 'changePassword':
      case 'requestPasswordOtp':
      case 'verifyPasswordOtp':
      case 'setPasswordWithOtp':
      case 'adminResetPassword':
        return {
          success: false,
          errorCode: 'BACKEND_NOT_CONFIGURED',
          message: 'CNE authentication service is not configured. Please contact the system administrator.'
        };

      // Protected / Security-Sensitive & Mutation Actions — Fail Closed without Google Apps Script
      case 'getClinicalInsightsAdmin':
      case 'getClinicalInsightImage':
      case 'uploadClinicalInsightImage':
      case 'saveClinicalInsight':
      case 'syncClinicalInsightFolder':
      case 'getQuizMyHistory':
      case 'startQuizScored':
      case 'getQuizScoredBatch':
      case 'saveQuizScoredBatch':
      case 'cancelQuizScored':
      case 'completeQuizScored':
      case 'getQuizScoredResult':
      case 'getQuizPracticeBatch':
      case 'getQuizImage':
      case 'getWardStaffCounts':
      case 'getOfficersDropdown':
      case 'getRoles':
      case 'updateRole':
      case 'addArea':
      case 'updateArea':
      case 'createCNE':
      case 'addUnscheduledCNE':
      case 'addWardLevelSchedule':
      case 'getWardLevelScheduleSubmissionStatus':
      case 'updateCNE':
      case 'finalizeCNE':
      case 'cancelCNE':
      case 'deleteCNE':
      case 'setupAndVerifyCNESheets':
      case 'addManualParticipants':
      case 'removeManualParticipant':
      case 'getCNEParticipants':
      case 'submitPostTest':
      case 'getPostTestSubmissionResult':
      case 'getPostTestQuestions':
      case 'requestPostTestOtp':
      case 'verifyPostTestOtp':
      case 'getQRToken':
      case 'saveCNEQuestions':
      case 'getCNEQuestionWorkspace':
      case 'getCNEQuestions':
      case 'searchCNEReferenceQuestions':
      case 'importCNEReferenceQuestion':
      case 'uploadCNEQuestionImage':
      case 'getCNEQuestionImage':
      case 'generateCNEQuestions':
      case 'getCNEAiGenerationProgress':
      case 'getAiQuota':
      case 'saveReferenceMaterial':
      case 'uploadLearningResource':
      case 'deleteLearningResource':
      case 'deleteNursingReferenceResource':
      case 'updateCoordinatorDesk':
      case 'uploadImage':
      case 'updateGalleryItem':
      case 'deleteGalleryItem':
      case 'addNewsEvent':
      case 'updateNewsEvent':
      case 'deleteNewsEvent':
      case 'addQuickLink':
      case 'updateQuickLink':
      case 'deleteQuickLink':
      case 'registerCneInterest':
      case 'withdrawCneInterest':
      case 'getMyCneInterestStatus':
      case 'getCneInterestedParticipants':
        return {
          success: false,
          errorCode: 'BACKEND_NOT_CONFIGURED',
          message: 'CNE backend service is not configured. Please contact the system administrator.'
        };

      // Read-only public preview content
      case 'getCNERecords':
        return { success: true, data: [..._inMemoryCNERecords] as any };

      case 'getAreas':
        return { success: true, data: [..._inMemoryAreas] as any };

      case 'getKayakalpModules':
        return { success: false, errorCode: 'BACKEND_NOT_CONFIGURED', message: 'Kayakalp master is unavailable without the Apps Script backend.' };

      case 'getTeachingModes':
        return {
          success: true,
          data: [
            { name: 'Case Study Presentation', status: 'ACTIVE' },
            { name: 'Demonstration', status: 'ACTIVE' },
            { name: 'Hands-on Training', status: 'ACTIVE' },
            { name: 'Lecture Cum Discussion', status: 'ACTIVE' },
            { name: 'Simulation', status: 'ACTIVE' },
            { name: 'Workshop', status: 'ACTIVE' }
          ] as any
        };

      case 'getNewsEvents':
        return { success: true, data: [..._inMemoryNews] as any };

      case 'getQuickLinks':
        return { success: true, data: [..._inMemoryQuickLinks] as any };

      case 'getProgramImpact': {
        const stats: ProgramImpactStats = {
          ...INITIAL_PROGRAM_IMPACT,
          scope: session && session.employeeId ? 'user' : 'institutional'
        };
        return { success: true, data: stats as any };
      }

      case 'getHomeDashboard': {
        const stats: ProgramImpactStats = {
          ...INITIAL_PROGRAM_IMPACT,
          scope: session && session.employeeId ? 'user' : 'institutional'
        };
        const dashboard: HomeDashboardData = {
          upcomingClasses: [..._inMemoryCNERecords].filter((c) => String(c.status || '').toLowerCase() === 'scheduled'),
          newsEvents: [..._inMemoryNews],
          quickLinks: [..._inMemoryQuickLinks],
          coordinatorDesk: { ..._inMemoryCoordinatorDesk },
          impactStats: stats,
          chairpersonPhotoUrl: ''
        };
        return { success: true, data: dashboard as any };
      }

      case 'getChairpersonPhoto':
        return { success: true, data: { photoUrl: '' } as any };

      case 'getCoordinatorDesk':
        return { success: true, data: _inMemoryCoordinatorDesk as any };

      case 'getGallery':
        return { success: true, data: [..._inMemoryGallery] as any };

      case 'getWardLevelCneOutcomeReport': {
        if (!session || session.role !== 'ADMIN') {
          return {
            success: false,
            errorCode: 'FORBIDDEN',
            message: 'Permission denied. Only Administrators can view Ward-Level CNE Outcome.'
          };
        }
        return {
          success: true,
          data: generateLocalWardLevelCneOutcomeReport(_params) as any
        };
      }

      default:
        return {
          success: false,
          errorCode: 'BACKEND_NOT_CONFIGURED',
          message: 'CNE backend service is not configured. Please contact the system administrator.'
        };
    }
  }

  /**
   * Central Action Executor:
   * Connects to Google Apps Script Web App when configured, or fails closed for
   * authentication and mutations when unconfigured.
   */
  /** Only whitelisted small read responses are cached, per signed session. */
  private static cachedRead<T>(action: string, params: Record<string, any>, ttlMs: number, forceFresh = false, backendParams?: Record<string, any>): Promise<ApiResponse<T>> {
    const session = this.getSessionUser();
    const scope = session ? `${session.employeeId.toUpperCase()}:${session.token}` : 'PUBLIC';
    if (!session && !PUBLIC_UNAUTHENTICATED_ACTIONS.has(action) && action!=='getHomeDashboard' && action!=='getGallery') return this.executeAction<T>(action, backendParams || params);
    if (forceFresh) invalidateMemoryKey(action,scope,params);
    return readMemoryCached<ApiResponse<T>>(action, scope, params, ttlMs, () => this.executeAction<T>(action, backendParams || params, forceFresh || backendParams?.forceFresh===true)).then(response=>{if(session&&this.getSessionUser()?.token!==session.token)return {success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};return response;});
  }

  static getSharedSchedule(): CNERecord[] | null {
    const session = this.getSessionUser();
    if (!session) return null;
    const response = peekMemoryResponse<ApiResponse<{ records: CNERecord[]; total: number }>>(
      'getCNEScheduleAll', `${session.employeeId.toUpperCase()}:${session.token}`, {}
    );
    return response?.success && Array.isArray(response.data?.records) ? response.data.records : null;
  }

  static peekSessionResponse<T>(action:string,params:Record<string,any>={}):ApiResponse<T>|null {
    const session=this.getSessionUser();
    return session?peekMemoryResponse<ApiResponse<T>>(action,`${session.employeeId.toUpperCase()}:${session.token}`,params):null;
  }
  static getMemoryUsage() { return getMemoryCacheStats(); }
  static getDatasetRetrievedAt(action:string):number|null {return getMemoryCacheStats().datasets.find(d=>d.action===action)?.retrievedAt??null;}
  static getApiTimings() { return getApiTimings(); }

  static async executeAction<T = any>(
    action: string,
    params: Record<string, any> = {},
    explicitRefresh=false
  ): Promise<ApiResponse<T>> {
    const apiUrl = this.getAppsScriptUrl();
    const session = this.getSessionUser();

    // If backend URL is not configured, fail closed for authentication & mutations
    if (!apiUrl) {
      if ((import.meta as any).env?.DEV === true) return this.executeLocalMockAction<T>(action, params, session);
      return {success:false,errorCode:'BACKEND_NOT_CONFIGURED',message:'CNE backend URL is missing or invalid. Please contact the administrator.'};
    }

    const shouldSendSession = !PUBLIC_UNAUTHENTICATED_ACTIONS.has(action);
    const payload = {
      action,
      ...params,
      ...(shouldSendSession && session?.token
        ? { token: session.token, loggedInEmployeeId: session.employeeId }
        : {})
    };

    if(action==='generateCNEQuestions' && typeof params.cneId==='string')publishCacheInvalidation(['getCNEQuestionWorkspace'],params.cneId);
    const timingStarted = performance.now();
    const timingGeneration = apiTimingGeneration();
    const timingContext = beginApiTiming(action,params,explicitRefresh || params.forceFresh===true || params.fresh===true);
    const cacheGeneration = getCacheGeneration();
    const timingAction=action==='generateCNEQuestions'&&['PREPARE','GENERATE','VERIFY','SAVE'].includes(params.topicStage)?`${action}:${params.topicStage}`:action==='getCNEQuestionWorkspace'&&params.reconcileGeneration===true?'getCNEQuestionWorkspace:RECOVERY':action;
    // Explicit SERVER_BUSY means the Apps Script mutation lock was NOT acquired,
    // so no protected mutation was committed. A small jittered retry is therefore
    // safe and prevents brief lock contention from surfacing to users. We do NOT
    // retry network/timeout failures because their server-side outcome is ambiguous.
    const maxServerBusyRetries = 2;

    for (let busyAttempt = 0; busyAttempt <= maxServerBusyRetries; busyAttempt += 1) {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      try {
        const controller = new AbortController();
        const timeoutMs = (action === 'addWardLevelSchedule' || action === 'importCNEReferenceQuestion') ? 90000 : (
          action === 'uploadClinicalInsightImage' ||
          action === 'uploadLearningResource' ||
          action === 'uploadNursingReferenceResource'
        ) ? 120000 : action === 'generateCNEQuestions'
          ? 305000 : action === 'getCNEAiGenerationProgress' ? 12000 : 45000;
        timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        if (response.ok) {
          const result = await response.json();
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = undefined;

          if (result?.errorCode === 'SERVER_BUSY' && busyAttempt < maxServerBusyRetries) {
            const isPostTest = action === 'submitPostTest';
            // Spread a class-wide retry wave; only retry explicit pre-write lock rejection.
            const baseDelayMs = (isPostTest ? 600 : 180) * Math.pow(2, busyAttempt);
            const jitterMs = Math.floor(Math.random() * (isPostTest ? 1200 : 180));
            await new Promise(resolve => setTimeout(resolve, baseDelayMs + jitterMs));
            continue;
          }

          const measurement57=recordApiTiming(timingAction, performance.now() - timingStarted, result?._perfMs, result?.success === true, timingGeneration, timingContext, busyAttempt+1, result?._perfSheet, result?._perfStages);
          // An old request must not clear a newer login or publish old private data.
          const independentQr = ['getPostTestQuestions','submitPostTest','getPostTestSubmissionResult'].includes(action) && !!params.qrToken;
          if (action !== 'logoutSession' && shouldSendSession && session && !independentQr && this.getSessionUser()?.token !== session.token) {
            return {success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
          }
          if (result.errorCode === 'UNAUTHORIZED' && session && shouldSendSession && this.getSessionUser()?.token === session.token) {
            this.logout();
          }
          if(action==='generateCNEQuestions' && params.topicStage && params.topicStage!=='SAVE' && typeof params.cneId==='string')publishCacheInvalidation(['getCNEQuestionWorkspace'],params.cneId);
          // Any successful CNE mutation invalidates shared, personally scoped data.
          // This is intentionally conservative: stale attendance / scores are worse
          // than an extra read after an edit. A mutating getQRToken is included.
          if(result.success && (action!=='generateCNEQuestions' || !params.topicStage || params.topicStage==='SAVE')){
            const target=typeof params.cneId==='string'?params.cneId:undefined;
            // A response may seed a complete snapshot only if no intervening invalidation occurred.
            // Older responses still invalidate affected entries but cannot overwrite newer data.
            const canSeed=Boolean(session && this.getSessionUser()?.token===session.token && getCacheGeneration()===cacheGeneration);
            const scope=session?`${session.employeeId.toUpperCase()}:${session.token}`:'';
            const seed=(name:string, key:Record<string,any>, ttl:number, data:any)=>{
              if(canSeed && data!==undefined && data!==null)seedMemoryResponse(name,scope,key,ttl,{success:true,data},getCacheGeneration());
            };
            if(['addManualParticipants','removeManualParticipant','submitPostTest'].includes(action)){
              const manual=action==='addManualParticipants'||action==='removeManualParticipant';
              const priorSchedule=canSeed&&target&&manual?getMemorySnapshot<ApiResponse<{records:CNERecord[];total:number}>>('getCNEScheduleAll',scope,{}):null;
              const priorProgress=canSeed&&target&&manual?getMemorySnapshot<ApiResponse<CNEActivityProgress>>('getCNEActivityProgress',scope,{cneId:target}):null;
              publishCacheInvalidation(PARTICIPANT_DEPENDENCIES,target);
              if(target && result.data?.participantSummary?.cneId===target)seed('getCNEParticipants',{cneId:target},2*60_000,result.data.participantSummary);
              const record=result.data?.record as CNERecord|undefined;
              if(manual&&target&&record?.cneId===target){
                seed('getCNEScheduleById',{cneId:target},5*60_000,record);
                const prior=priorSchedule?.response.data;
                if(priorSchedule&&prior&&Array.isArray(prior.records)&&prior.total===prior.records.length&&prior.records.filter(r=>r.cneId===target&&r.fromDate===record.fromDate).length===1){
                  const records=prior.records.map(r=>r.cneId===target?record:r);
                  restoreMemorySnapshot('getCNEScheduleAll',scope,{}, {success:true,data:{...prior,records,total:records.length}},priorSchedule,getCacheGeneration());
                }
              }
              const progress=priorProgress?.response.data,counts=result.data?.progressCounts;
              if(priorProgress&&progress&&target&&counts?.cneId===target){
                const updated=mergeAttendanceProgress55(progress,counts);
                if(updated)restoreMemorySnapshot('getCNEActivityProgress',scope,{cneId:target},{success:true,data:updated},priorProgress,getCacheGeneration());
              }
            } else if(['createCNE','addUnscheduledCNE','updateCNE','addWardLevelSchedule','finalizeCNE','cancelCNE','deleteCNE'].includes(action)){
              const priorSchedule=canSeed&&((target&&['updateCNE','deleteCNE','finalizeCNE'].includes(action))||['addWardLevelSchedule','createCNE','addUnscheduledCNE'].includes(action))?getMemorySnapshot<ApiResponse<{records:CNERecord[];total:number}>>('getCNEScheduleAll',scope,{}):null;
              const priorFinalize=canSeed&&target&&action==='finalizeCNE'?getMemorySnapshot<ApiResponse<CNEActivityProgress>>('getCNEActivityProgress',scope,{cneId:target}):null;
              publishCacheInvalidation(action==='deleteCNE'?[...RECORD_DEPENDENCIES,'getDeletedCNEArchivePage','getDeletedCNEArchiveDetails']:RECORD_DEPENDENCIES,target);
              const confirmedRecord=result.data?.record as CNERecord|undefined;
              if(target&&confirmedRecord?.cneId===target)seed('getCNEScheduleById',{cneId:target},5*60_000,confirmedRecord);
              const prior=priorSchedule?.response.data;
              if(['createCNE','addUnscheduledCNE'].includes(action)&&priorSchedule&&prior){
                const records=mergeCreatedRecord56(prior,result.data);
                if(records)restoreMemorySnapshot('getCNEScheduleAll',scope,{}, {success:true,data:{...prior,records,total:records.length}},priorSchedule,getCacheGeneration());
              }
              if(priorFinalize?.response.data&&target){
                const progress=mergeFinalizedProgress56(priorFinalize.response.data,result.data?.progressCounts);
                if(progress)restoreMemorySnapshot('getCNEActivityProgress',scope,{cneId:target},{success:true,data:progress},priorFinalize,getCacheGeneration());
              }
              if(action==='addWardLevelSchedule'&&priorSchedule&&prior&&result.data?.recovered===false){
                const records=mergeWardCreatedRecords55(prior,result.data);
                if(records)restoreMemorySnapshot('getCNEScheduleAll',scope,{}, {success:true,data:{...prior,records,total:records.length}},priorSchedule,getCacheGeneration());
              }
              if(priorSchedule&&prior&&Array.isArray(prior.records)&&prior.total===prior.records.length&&prior.records.some(r=>r.cneId===target)&&(action==='deleteCNE'||(confirmedRecord?.cneId===target && prior.records.find(r=>r.cneId===target)?.fromDate===confirmedRecord.fromDate))){
                const records=action==='deleteCNE'?prior.records.filter(r=>r.cneId!==target):prior.records.map(r=>r.cneId===target?confirmedRecord!:r);
                restoreMemorySnapshot('getCNEScheduleAll',scope,{}, {success:true,data:{...prior,records,total:records.length}},priorSchedule,getCacheGeneration());
              }
            } else if(/^(upload|delete|save).*?(LearningResource|ReferenceMaterial)/i.test(action)){
              const priorMaterialProgress=canSeed&&target?getMemorySnapshot<ApiResponse<CNEActivityProgress>>('getCNEActivityProgress',scope,{cneId:target}):null;
              publishCacheInvalidation(['getReferenceMaterial','listLearningResources','getCNEActivityProgress'],target);
              if(target && result.data?.material?.cneId===target)seed('getReferenceMaterial',{cneId:target},15*60_000,result.data.material);
              if(action==='uploadLearningResource'&&target){
                const info=result.data?.materialProgress;
                const progress=priorMaterialProgress?.response.data&&info?mergeMaterialProgress57(priorMaterialProgress.response.data,target,info):null;
                if(progress&&priorMaterialProgress)restoreMemorySnapshot('getCNEActivityProgress',scope,{cneId:target},{success:true,data:progress},priorMaterialProgress,getCacheGeneration());
                if(measurement57)measurement57.progressCacheOutcome=!canSeed?'intervening_invalidation':!priorMaterialProgress?'missing_or_expired':!info?'missing_receipt':!progress?'incompatible':peekMemoryResponse('getCNEActivityProgress',scope,{cneId:target})?'merged':'restore_rejected';
              }
            } else if(/^(save|generate|import|replace|delete|finalize).*?(CNEQuestions|CNEReferenceQuestion|CNEQuestion)/i.test(action) || (action==='getQRToken'&&!params.checkOnly)){
              const priorQuestionProgress=canSeed&&target?getMemorySnapshot<ApiResponse<CNEActivityProgress>>('getCNEActivityProgress',scope,{cneId:target}):null;
              publishCacheInvalidation(['getCNEQuestionWorkspace','getCNEQuestions','getCNEActivityProgress','getCNEAnalytics'],target);
              const confirmedQuestions=['saveCNEQuestions','importCNEReferenceQuestion'].includes(action)?result.data?.questions:action==='generateCNEQuestions'&&params.topicStage==='SAVE'?result.data?.review?.questions:undefined;
              if(target && Array.isArray(confirmedQuestions))seed('getCNEQuestions',{cneId:target},3*60_000,confirmedQuestions);
              const questionProgress=action==='generateCNEQuestions'&&params.topicStage==='SAVE'?result.data?.review?.questionProgress:result.data?.questionProgress;
              if(target&&['saveCNEQuestions','importCNEReferenceQuestion','generateCNEQuestions'].includes(action)){
                const progress=priorQuestionProgress?.response.data&&questionProgress?mergeQuestionProgress56(priorQuestionProgress.response.data,target,questionProgress):null;
                if(progress&&priorQuestionProgress)restoreMemorySnapshot('getCNEActivityProgress',scope,{cneId:target},{success:true,data:progress},priorQuestionProgress,getCacheGeneration());
                if(measurement57)measurement57.progressCacheOutcome=!canSeed?'intervening_invalidation':!priorQuestionProgress?'missing_or_expired':!questionProgress?'missing_receipt':!progress?'incompatible':peekMemoryResponse('getCNEActivityProgress',scope,{cneId:target})?'merged':'restore_rejected';
              }
            } else if(action==='registerCneInterest'||action==='withdrawCneInterest')publishCacheInvalidation(['getMyCneInterestStatus'],target);
            else if(/^(create|add|update|delete|cancel|finalize|submit|save|record|mark|upload|import|replace|revoke|generate|complete)/i.test(action)&&/(CNE|LearningResource|ReferenceMaterial|PostTest|ManualParticipants|QRToken)/i.test(action))publishCacheInvalidation(RECORD_DEPENDENCIES,target);
            if(action==='setupAndVerifyCNESheets')this.clearDataCache();
            if(action==='deleteNursingReferenceResource')this.invalidateCache('listNursingReferenceResources');
            if(action==='updateRole')publishCacheInvalidation(['getRoles','getOfficersDropdown',...RECORD_DEPENDENCIES]);
            if(action==='updateArea'||action==='addArea'){
              publishCacheInvalidation([...new Set(['getAreas','getWardStaffCounts','getRoles','getWardLevelCneOutcomeReport','getCNEAnalytics',...(action==='updateArea'?RECORD_DEPENDENCIES:[])])]);
              if(Array.isArray(result.data))seed('getAreas',{},MASTER_MEMORY_TTL_MS,result.data);
            }
            if(action==='updateTeachingMode'||action==='addTeachingMode'){
              publishCacheInvalidation([...new Set(['getTeachingModes','getCNEAnalytics',...(action==='updateTeachingMode'?RECORD_DEPENDENCIES:[])])]);
              if(Array.isArray(result.data))seed('getTeachingModes',{},MASTER_MEMORY_TTL_MS,result.data);
            }
            if(action==='updateKayakalpModule'||action==='addKayakalpModule'){
              publishCacheInvalidation(['getKayakalpModules','getCNEAnalytics']);
              if(Array.isArray(result.data))seed('getKayakalpModules',{},MASTER_MEMORY_TTL_MS,result.data);
            }
          }
          if (result.success && result.data && isPublicCacheableAction(action) && getCacheGeneration()===cacheGeneration) {
            try {
              // Gallery management metadata is admin-only; persist only display fields.
              const publicData = action === 'getGallery' && Array.isArray(result.data)
                ? result.data.map(({id,title,description,date,imageUrl,isActive}: GalleryItem) => ({id,title,description,date,imageUrl,isActive}))
                : result.data;
              localStorage.setItem(`cne_cache_${action}`, JSON.stringify({storedAt:Date.now(),data:publicData}));
            } catch (e) {}
          }
          return result as ApiResponse<T>;
        }

        recordApiTiming(timingAction, performance.now() - timingStarted, null, false, timingGeneration, timingContext, busyAttempt+1,undefined,undefined,'http');
        // Only explicitly allowlisted public CMS actions may fall back to cached browser data
        if (isPublicCacheableAction(action)) {
          console.warn(`[CNE Service] HTTP ${response.status} on ${action}. Serving cached public dataset.`);
          const cached = action === 'getGallery' && session?.role === 'ADMIN' ? null : this.getCachedData<T>(action);
          if (cached !== null) return {success:true,data:cached,message:'Loaded from local cache'};
        }

        return {
          success: false,
          errorCode: 'HTTP_ERROR',
          message: `Server returned HTTP error status ${response.status}. Please check Google Apps Script deployment.`
        };
      } catch (err: any) {
        if (timeoutId) clearTimeout(timeoutId);
        console.warn(`[CNE Service] Network notice executing ${action} against ${apiUrl}:`, err);
        const isTimeout = err?.name === 'AbortError';
        recordApiTiming(timingAction, performance.now() - timingStarted, null, false, timingGeneration, timingContext, busyAttempt+1,undefined,undefined,isTimeout?'timeout':err?.name==='SyntaxError'?'response_parse':typeof navigator!=='undefined'&&navigator.onLine===false?'browser_offline':'network_or_parse');

        // Only explicitly allowlisted public CMS actions may fall back to cached browser data
        if (isPublicCacheableAction(action)) {
          const cached = action === 'getGallery' && session?.role === 'ADMIN' ? null : this.getCachedData<T>(action);
          if (cached !== null) return {success:true,data:cached,message:'Loaded from local cache'};
        }

        return {
          success: false,
          errorCode: 'BACKEND_UNAVAILABLE',
          message: action==='importCNEReferenceQuestion' ? 'Import result could not be confirmed. Check My Questions before attempting the same import again.' : isTimeout
            ? 'Backend connection timed out. Please check your internet connection or Google Apps Script performance.'
            : 'Backend connection is unavailable. Please check your network and Google Apps Script configuration.'
        };
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    return {
      success: false,
      errorCode: 'SERVER_BUSY',
      message: 'Server is temporarily busy. Please try again.'
    };
  }

  /**
   * Authentication (Strictly Authoritative Google Apps Script Only)
   */
  static async login(employeeId: string, password: string): Promise<ApiResponse<SessionUser>> {
    const cleanEmpId = (employeeId || '').trim();
    const cleanPass = (password || '').trim();

    if (!cleanEmpId || !cleanPass) {
      return { success: false, message: 'Please enter both your Employee ID and Password.' };
    }

    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }

    const previousSession = this.getSessionUser();
    const res = await this.executeAction<SessionUser>('login', {
      employeeId: cleanEmpId,
      password: cleanPass
    });

    if (res.success && isValidAuthenticatedSessionUser(res.data)) {
      const prevEmpId = previousSession?.employeeId ? previousSession.employeeId.trim().toUpperCase() : '';
      const nextEmpId = res.data.employeeId.trim().toUpperCase();
      if (!prevEmpId || prevEmpId !== nextEmpId) {
        purgeNonPublicCaches();
    }
      this.saveSessionUser(res.data);
      return res;
    }

    if (res.success && !isValidAuthenticatedSessionUser(res.data)) {
      return {
        success: false,
        errorCode: 'INVALID_SESSION_RESPONSE',
        message: 'Authentication failed: invalid session response from server.'
      };
    }

    return res;
  }

  static async changePassword(currentPassword: string, newPassword: string): Promise<ApiResponse<SessionUser>> {
    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }

    const res = await this.executeAction<SessionUser>('changePassword', {
      currentPassword,
      newPassword
    });
    if (res.success && isValidAuthenticatedSessionUser(res.data)) {
      this.saveSessionUser(res.data);
    }
    return res;
  }

  /**
   * Begin Create / Reset Password flow.
   * Employee enters only Employee ID; backend resolves the registered email from Officers data.
   */
  static async requestPasswordOtp(employeeId: string): Promise<ApiResponse<PasswordOtpRequestData>> {
    const cleanEmpId = String(employeeId || '').trim().toUpperCase();
    if (!cleanEmpId) {
      return { success: false, message: 'Employee ID is required.' };
    }
    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }
    return this.executeAction<PasswordOtpRequestData>('requestPasswordOtp', {
      employeeId: cleanEmpId
    });
  }

  /**
   * Verify the 6-digit password-setup OTP returned for a specific challenge.
   * The resulting short-lived verification token is required to create/reset the password.
   */
  static async verifyPasswordOtp(
    employeeId: string,
    challengeId: string,
    otp: string
  ): Promise<ApiResponse<PasswordOtpVerificationData>> {
    const cleanEmpId = String(employeeId || '').trim().toUpperCase();
    const cleanChallengeId = String(challengeId || '').trim();
    const cleanOtp = String(otp || '').trim();

    if (!cleanEmpId || !cleanChallengeId || !/^\d{6}$/.test(cleanOtp)) {
      return {
        success: false,
        message: 'Employee ID, OTP challenge, and a valid 6-digit verification code are required.'
      };
    }
    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }
    return this.executeAction<PasswordOtpVerificationData>('verifyPasswordOtp', {
      employeeId: cleanEmpId,
      challengeId: cleanChallengeId,
      otp: cleanOtp
    });
  }

  /**
   * Create or reset the employee password after registered-email OTP verification.
   */
  static async setPasswordWithOtp(
    employeeId: string,
    verificationToken: string,
    newPassword: string
  ): Promise<ApiResponse<PasswordSetupResult>> {
    const cleanEmpId = String(employeeId || '').trim().toUpperCase();
    const cleanVerificationToken = String(verificationToken || '').trim();
    const password = String(newPassword || '');

    if (!cleanEmpId || !cleanVerificationToken || !password) {
      return {
        success: false,
        message: 'Employee ID, verified OTP session, and new password are required.'
      };
    }
    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }
    return this.executeAction<PasswordSetupResult>('setPasswordWithOtp', {
      employeeId: cleanEmpId,
      verificationToken: cleanVerificationToken,
      newPassword: password
    });
  }


  static async adminResetPassword(targetEmployeeId: string): Promise<ApiResponse> {
    if (!this.getAppsScriptUrl()) {
      return {
        success: false,
        errorCode: 'BACKEND_NOT_CONFIGURED',
        message: 'CNE authentication service is not configured. Please contact the system administrator.'
      };
    }
    return this.executeAction('adminResetPassword', { targetEmployeeId });
  }

  static async signOut(): Promise<ApiResponse> {
    const pending = this.getSessionUser() ? this.executeAction('logoutSession') : Promise.resolve({success:true} as ApiResponse);
    this.logout();
    return pending;
  }

  // Clears the local tab's private memory even when another tab already removed storage.
  static clearSessionMemory() {
    clearApiTimings();
    clearMemoryCache();
    purgeNonPublicCaches();
  }

  static logout() {
    const hadSession = !!localStorage.getItem(STORAGE_KEYS.SESSION);
    clearApiTimings();
    clearMemoryCache();
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('cne_cache_')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    if (hadSession && typeof window !== 'undefined') window.dispatchEvent(new Event(CNE_SESSION_CHANGED_EVENT));
  }

  static getSessionUser(): SessionUser | null {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.SESSION);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (isValidAuthenticatedSessionUser(parsed)) {
          const segments = String(parsed.token).split(':');
          const issued = Number(segments[1]);
          if (segments.length === 5 && /^[0-9a-f]{32}~[A-Za-z0-9_\-=]+$/.test(segments[2]) &&
              Number.isSafeInteger(issued) && issued <= Date.now() + 300000 &&
              Date.now() - issued < 24 * 60 * 60 * 1000) {
            return parsed;
          }
          // Old seven-day tokens need a new login to obtain signed role claims.
          this.logout();
          return null;
        }
        this.logout();
      }
    } catch (e) {
      this.logout();
      console.error('Failed to parse session user', e);
    }
    return null;
  }


  static saveSessionUser(user: SessionUser) {
    if (!isValidAuthenticatedSessionUser(user)) {
      return;
    }
    const previousSession = this.getSessionUser();
    const prevEmpId = previousSession?.employeeId ? previousSession.employeeId.trim().toUpperCase() : '';
    const nextEmpId = user.employeeId.trim().toUpperCase();
    if (!prevEmpId || prevEmpId !== nextEmpId || previousSession?.token !== user.token) {
      clearApiTimings();
      clearMemoryCache();
      purgeNonPublicCaches();
    }
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(user));
  }

  /**
   * Invalidate cached datasets stored in localStorage
   */
  static invalidateCache(actionOrKey?: string) {
    if(!actionOrKey)publishCacheInvalidation(null);
    else if(['getCNERecords','getProgramImpact','getWardLevelCneOutcomeReport'].includes(actionOrKey))publishCacheInvalidation(RECORD_DEPENDENCIES);
    else publishCacheInvalidation([actionOrKey]);
  }
  static clearDataCache(action?:string){if(action)publishCacheInvalidation([action]);else publishCacheInvalidation(null);}
  static invalidateReportPeriod(fromDate:string,toDate:string,includeEmployees?:boolean){invalidateMemoryCache('getCNEAnalytics',p=>{const v=p as CNEReportPeriod & {includeEmployees?:boolean};return v.fromDate===fromDate&&v.toDate===toDate&&(includeEmployees===undefined||Boolean(v.includeEmployees)===includeEmployees);});}

  /**
   * Safe read from local storage cache for instant UI hydration (strictly public allowlisted CMS actions only)
   */
  static getCachedData<T = any>(action: string, _specificKey?: string): T | null {
    if (!isPublicCacheableAction(action)) {
      return null;
    }
    try {
      const cacheKey = `cne_cache_${action.trim()}`;
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const envelope = JSON.parse(cached);
        if (!Number.isFinite(envelope?.storedAt) || Date.now()-envelope.storedAt >= (CACHE_PUBLIC_TTLS[action]||0) || envelope.storedAt>Date.now()) {localStorage.removeItem(cacheKey);return null;}
        const data = envelope.data;
        if (action === 'getGallery' && Array.isArray(data)) {
          const publicData = data.map(({id,title,description,date,imageUrl,isActive}: GalleryItem) => ({id,title,description,date,imageUrl,isActive}));
          try { localStorage.setItem(cacheKey, JSON.stringify({storedAt:envelope.storedAt,data:publicData})); } catch {}
          return publicData as T;
        }
        return data as T;
      }
    } catch {
      // Ignore cache retrieval errors
    }
    return null;
  }

  /**
   * Master Data APIs
   */
  static async getOfficersDropdown(params?: { cneId?: string }, forceFresh=false): Promise<ApiResponse<Employee[]>> {
    const session=this.getSessionUser();const p=session?.role==='ADMIN'||session?.role==='AREA_INCHARGE'?{}:params||{};
    return this.cachedRead<Employee[]>('getOfficersDropdown',p,MASTER_MEMORY_TTL_MS,forceFresh);
  }
  static getCachedOfficerDirectory(cneId?:string):Employee[]|null {
    const session=this.getSessionUser();if(!session)return null;
    const p=session.role==='ADMIN'||session.role==='AREA_INCHARGE'?{}:cneId?{cneId}:{};
    return peekMemoryResponse<ApiResponse<Employee[]>>('getOfficersDropdown',`${session.employeeId.toUpperCase()}:${session.token}`,p)?.data||null;
  }
  static isOfficerDirectoryPending(cneId?:string):boolean {
    const session=this.getSessionUser();if(!session)return false;
    const p=session.role==='ADMIN'||session.role==='AREA_INCHARGE'?{}:cneId?{cneId}:{};
    return isMemoryResponsePending('getOfficersDropdown',`${session.employeeId.toUpperCase()}:${session.token}`,p);
  }

  static async getAreas(forceFresh = false): Promise<ApiResponse<Area[]>> {
    if (forceFresh) this.invalidateCache('getAreas');
    return this.cachedRead<Area[]>('getAreas', {}, MASTER_MEMORY_TTL_MS, false, forceFresh ? { forceFresh: true } : undefined);
  }

  static async addArea(name: string): Promise<ApiResponse> {
    const res = await this.executeAction('addArea', { name });
    return res;
  }

  static async updateArea(oldName: string, name: string, status: 'ACTIVE' | 'INACTIVE'): Promise<ApiResponse> {
    const res = await this.executeAction('updateArea', { oldName, name, status });
    return res;
  }

  static async getKayakalpModules(forceFresh = false): Promise<ApiResponse<KayakalpModule[]>> {
    if (forceFresh) this.invalidateCache('getKayakalpModules');
    return this.cachedRead<KayakalpModule[]>('getKayakalpModules', {}, MASTER_MEMORY_TTL_MS, false, forceFresh ? { forceFresh: true } : undefined);
  }

  static async addKayakalpModule(name:string):Promise<ApiResponse<KayakalpModule[]>> {
    const res=await this.executeAction<KayakalpModule[]>('addKayakalpModule',{name});
    return res;
  }

  static async updateKayakalpModule(id:string,name:string,status:'ACTIVE'|'INACTIVE',displayOrder:number):Promise<ApiResponse<KayakalpModule[]>> {
    const res=await this.executeAction<KayakalpModule[]>('updateKayakalpModule',{id,name,status,displayOrder});
    return res;
  }

  static async getTeachingModes(forceFresh = false): Promise<ApiResponse<TeachingMode[]>> {
    if (forceFresh) this.invalidateCache('getTeachingModes');
    return this.cachedRead<TeachingMode[]>('getTeachingModes', {}, MASTER_MEMORY_TTL_MS, false, forceFresh ? { forceFresh: true } : undefined);
  }

  static async addTeachingMode(name: string): Promise<ApiResponse> {
    const res = await this.executeAction('addTeachingMode', { name });
    return res;
  }

  static async updateTeachingMode(oldName: string, name: string, status: 'ACTIVE' | 'INACTIVE'): Promise<ApiResponse> {
    const res = await this.executeAction('updateTeachingMode', { oldName, name, status });
    return res;
  }

  static async getRoles(): Promise<ApiResponse<RoleMapping[]>> {
    const res = await (this.getSessionUser()?.role==='ADMIN'?this.cachedRead<RoleMapping[]>('getRoles',{},5*60_000):this.executeAction<RoleMapping[]>('getRoles'));
    if (res.success && Array.isArray(res.data)) {
      res.data = res.data.map((r: any) => {
        let assignedAreas: string[] = [];
        if (Array.isArray(r.assignedAreas) && r.assignedAreas.length > 0) {
          assignedAreas = r.assignedAreas.map((a: any) => String(a).trim()).filter(Boolean);
        } else {
          const raw = r.area || r.departmentarea || r.department || r.ward || '';
          if (typeof raw === 'string' && raw.trim()) {
            assignedAreas = raw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
          }
        }
        const cleanAreas = Array.from(new Set(assignedAreas));
        const rawRole = (r.role || 'EMPLOYEE') as UserRole;
        const effectiveRole: UserRole = rawRole; // Assigned wards do not grant AREA_INCHARGE privileges.
        return {
          ...r,
          employeeId: String(r.employeeId || '').trim(),
          role: effectiveRole,
          assignedAreas: cleanAreas,
          area: cleanAreas.join(', ') || r.area || ''
        };
      });
    }
    return res;
  }

  static async updateRole(
    employeeId: string,
    role: UserRole,
    assignedAreasOrArea?: string[] | string,
    name?: string,
    designation?: string
  ): Promise<ApiResponse> {
    const rawAreas: string[] = Array.isArray(assignedAreasOrArea)
      ? assignedAreasOrArea.map((s) => String(s).trim()).filter(Boolean)
      : (typeof assignedAreasOrArea === 'string' && assignedAreasOrArea.trim()
          ? assignedAreasOrArea.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)
          : []);

    // For ADMIN, assignedAreas should be empty; for non-admin, keep assigned areas
    const assignedAreas = role === 'ADMIN' ? [] : rawAreas;
    const effectiveRole: UserRole = role; // Only the explicit role selection grants management authority.
    const areaString = assignedAreas.join(', ');

    const res = await this.executeAction('updateRole', {
      employeeId,
      role: effectiveRole,
      assignedAreas,
      area: areaString,
      department: areaString,
      name,
      designation
    });

    if (res.success) {
      try {
        this.invalidateCache('getRoles');
      } catch {}
    }

    return res;
  }

  /**
   * Unified Authoritative CNE APIs (Operating on 'CNE Schedule')
   */
  static async getCNERecords(params?: { status?: string; cneType?: string; area?: string; myRecordsOnly?: boolean; scope?: string }): Promise<ApiResponse<CNERecord[]>> {
    return this.executeAction<CNERecord[]>('getCNERecords', params);
  }

  /** Personal completed CNE history: authorized server filtering, page and full-filter totals. */
  static async getMyCNERecordsPage(params: {page:number;pageSize?:number;search?:string;fromDate?:string;toDate?:string;snapshot?:boolean}): Promise<ApiResponse<{
    records:CNERecord[];total:number;page:number;pageSize:number;hasMore:boolean;participantSeconds:number;resourcePersonSeconds:number
  }>> {
    type PersonalPage={records:CNERecord[];total:number;page:number;pageSize:number;hasMore:boolean;participantSeconds:number;resourcePersonSeconds:number;historyRevision?:string};
    if(params.snapshot!==true)return this.executeAction<PersonalPage>('getMyCNERecordsPage',params);
    const session=this.getSessionUser();if(!session)return this.executeAction<PersonalPage>('getMyCNERecordsPage',params);
    const scope=`${session.employeeId.toUpperCase()}:${session.token}`;
    const response=await readMemoryCached<ApiResponse<PersonalPage>>('getMyCNERecordsPage',scope,params,30*60_000,async()=>{
      let res=await this.executeAction<PersonalPage>('getMyCNERecordsPage',params);
      if(res.errorCode==='PERSONAL_SNAPSHOT_TOO_LARGE'||(res.success&&res.data?.hasMore)){
        // Reassemble only a complete, revision-consistent history. Ordinary histories use the one-shot response.
        const records:CNERecord[]=[];let first:PersonalPage|undefined;let chars=0;const revision=getCacheGeneration();
        for(let page=1;page<=100;page++){
          if(this.getSessionUser()?.token!==session.token)return {success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
          if(getCacheGeneration()!==revision)return {success:false,errorCode:'CACHE_INVALIDATED',message:'Data changed while loading. Retrieve again.'};
          const batch=await this.executeAction<PersonalPage>('getMyCNERecordsPage',{...params,snapshot:false,page,pageSize:100,historyConsistency:true,...(first?{historyRevision:first.historyRevision}:{})});
          if(!batch.success)return batch;
          const row=batch.data;
          if(!row||!Array.isArray(row.records)||!row.historyRevision||row.page!==page||!Number.isSafeInteger(row.total)||row.total<0||row.total>10000)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Unable to verify the complete personal history. Update the backend or narrow the period.'};
          if(!first)first=row;else if(row.historyRevision!==first.historyRevision||row.total!==first.total||row.participantSeconds!==first.participantSeconds||row.resourcePersonSeconds!==first.resourcePersonSeconds)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Personal history changed. Retrieve again.'};
          records.push(...row.records);chars+=JSON.stringify(row.records).length;
          if(chars>8_000_000)return {success:false,errorCode:'PERSONAL_HISTORY_TOO_LARGE',message:'Personal history is too large for safe retrieval. Narrow the period.'};
          if(!row.hasMore){res={success:true,data:{...first,records,hasMore:false,page:1,pageSize:records.length}};break;}
          if(!row.records.length||page===100)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Incomplete personal history. Retrieve again.'};
        }
      }
      if(!res.success)return res;
      const d=res.data;
      if(!d||!Array.isArray(d.records)||d.records.length!==d.total||d.hasMore!==false||!Number.isFinite(d.participantSeconds)||d.participantSeconds<0||!Number.isFinite(d.resourcePersonSeconds)||d.resourcePersonSeconds<0)return {success:false,errorCode:'PERSONAL_SNAPSHOT_INVALID',message:'Incomplete personal history. Retrieve again.'};
      const ids=d.records.map(r=>String(r.cneId||'').trim().toUpperCase());
      if(ids.some(id=>!id)||new Set(ids).size!==ids.length||d.records.some(r=>String(r.status).toLowerCase()!=='completed'))return {success:false,errorCode:'PERSONAL_SNAPSHOT_INVALID',message:'Personal history contains invalid records. Retry retrieval.'};
      return res;
    });
    return this.getSessionUser()?.token===session.token?response:{success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
  }


  /** Admin-only, reporting-period aggregates. Never persists employee-level data in browser storage. */
  static getCNEAnalytics(params: CNEReportPeriod & {includeEmployees:true; fresh?:boolean}): Promise<ApiResponse<CNEAnalyticsRegister>>;
  static getCNEAnalytics(params: Pick<CNEReportPeriod,'fromDate'|'toDate'> & Partial<CNEReportPeriod> & {includeEmployees?:false; fresh?:boolean}): Promise<ApiResponse<CNEAnalytics>>;
  static async getCNEAnalytics(params: Pick<CNEReportPeriod,'fromDate'|'toDate'> & Partial<CNEReportPeriod> & {includeEmployees?:boolean; fresh?:boolean}): Promise<ApiResponse<CNEAnalytics | CNEAnalyticsRegister>> {
    const canonical = {fromDate:params.fromDate,toDate:params.toDate,
      search:String(params.search||'').trim().toLowerCase().slice(0,120),
      cneType:String(params.cneType||'').trim().slice(0,120),area:String(params.area||'').trim().slice(0,250),mode:String(params.mode||'').trim().slice(0,250),
      includeEmployees:params.includeEmployees===true};
    const session=this.getSessionUser();
    if (session?.role !== 'ADMIN') return this.executeAction<CNEAnalytics | CNEAnalyticsRegister>('getCNEAnalytics', canonical);
    const scope=`${session.employeeId.toUpperCase()}:${session.token}`;
    const sameSession=()=>{const current=this.getSessionUser();return current?.role==='ADMIN'&&current.token===session.token;};
    if(params.fresh===true)this.invalidateReportPeriod(canonical.fromDate,canonical.toDate,canonical.includeEmployees?true:undefined);
    // Cache compact wire data within the existing browser budget, not expanded duplicate records.
    const response=await readMemoryCached<ApiResponse<unknown>>('getCNEAnalytics',scope,canonical,(canonical.toDate<getIndiaTodayIsoDate()?30:15)*60_000,()=>retrieveReportWire({...canonical,...(params.fresh===true?{fresh:true}:{})},p=>this.executeAction<unknown>('getCNEAnalytics',p),sameSession));
    if(!sameSession())return {success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
    return decodeReportResponse(response,canonical);
  }

  /** Admin-only, read-only Deleted CNE Archive. Never caches personal results. */
  static async getDeletedCNEArchivePage(params: {
    page: number; pageSize?: number; snapshot?: boolean; search?: string; cneType?: string;
    area?: string; originalStatus?: string; deletedFrom?: string; deletedTo?: string;
  }): Promise<ApiResponse<DeletedCNEArchivePage>> {
    if(params.snapshot!==true)return this.executeAction<DeletedCNEArchivePage>('getDeletedCNEArchivePage',params);
    const session=this.getSessionUser();if(session?.role!=='ADMIN')return this.executeAction<DeletedCNEArchivePage>('getDeletedCNEArchivePage',params);
    const scope=`${session.employeeId.toUpperCase()}:${session.token}`;
    const res=await readMemoryCached<ApiResponse<DeletedCNEArchivePage>>('getDeletedCNEArchivePage',scope,params,60*60_000,async()=>{
      const r=await this.executeAction<DeletedCNEArchivePage>('getDeletedCNEArchivePage',params);
      if(r.success&&(!r.data||!Array.isArray(r.data.records)||r.data.records.length!==r.data.total||r.data.hasMore||new Set(r.data.records.map(x=>x.cneId)).size!==r.data.records.length))return {success:false,errorCode:'ARCHIVE_SNAPSHOT_TOO_LARGE',message:'Archive requires complete paged retrieval.'};
      return r;
    });
    return this.getSessionUser()?.token===session.token?res:{success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
  }

  static async getDeletedCNEArchiveDetails(params: {
    cneId: string; participantPage?: number; participantPageSize?: number;
  }): Promise<ApiResponse<DeletedCNEArchiveDetails>> {
    return this.cachedRead<DeletedCNEArchiveDetails>('getDeletedCNEArchiveDetails',params,10*60_000);
  }

  /** One short-lived authorized Schedule dataset shared in browser RAM across views; never persisted. */
  static async getCNEScheduleAll(forceFresh = false): Promise<ApiResponse<{records: CNERecord[]; total: number}>> {
    return this.cachedRead<{records:CNERecord[];total:number}>('getCNEScheduleAll', {}, 30 * 60 * 1000, forceFresh);
  }

  static async getCNEScheduleById(cneId: string, forceFresh=false): Promise<ApiResponse<CNERecord>> {
    const record=!forceFresh?this.getSharedSchedule()?.find(r=>String(r.cneId).trim()===cneId.trim()):undefined;
    if(record)return {success:true,data:record};
    return this.cachedRead<CNERecord>('getCNEScheduleById',{cneId},5*60_000,forceFresh);
  }

  private static creationStorageKey(retrospective:boolean):string|null {
    const user=this.getSessionUser();return user?`cne_creation_pending_v1_${user.employeeId.trim().toUpperCase()}_${retrospective?'retro':'central'}`:null;
  }
  static getPendingCNECreation(retrospective:boolean):{requestId:string;payload:Partial<CNERecord>}|null {
    const key=this.creationStorageKey(retrospective);if(!key)return null;
    try{const raw=localStorage.getItem(key);if(!raw)return null;const p=JSON.parse(raw);return typeof p?.requestId==='string'&&p.payload&&typeof p.payload==='object'?p:null;}catch{return null;}
  }
  private static async sendPendingCNECreation(retrospective:boolean,pending:{requestId:string;payload:Partial<CNERecord>},retry:boolean):Promise<ApiResponse<{cneId:string}>>{
    const key=this.creationStorageKey(retrospective);
    if(!key)return {success:false,errorCode:'UNAUTHORIZED',message:'Please sign in again.'};
    const res=await this.executeAction<{cneId:string}>('createCNE',{...pending.payload,creationRequestId:pending.requestId,creationRetry:retry,returnRecord:this.getSharedSchedule()!==null});
    // Never discard ambiguous requests. Only a confirmed success, archived receipt,
    // or authoritative rejection before the first write permits a new submission.
    if(res.success||res.errorCode==='CREATION_ARCHIVED'||(!retry&&res.creationNotCommitted===true)){
      try{const current=JSON.parse(localStorage.getItem(key)||'null');if(current?.requestId===pending.requestId)localStorage.removeItem(key);}catch{}
    }
    return res;
  }
  static async resumeCNECreation(retrospective:boolean):Promise<ApiResponse<{cneId:string}>>{
    const pending=this.getPendingCNECreation(retrospective);if(!pending)return {success:false,message:'No pending original submission in this browser.'};
    return this.sendPendingCNECreation(retrospective,pending,true);
  }
  static async createCNE(cneData: Partial<CNERecord>): Promise<ApiResponse<{ cneId: string }>> {
    const retrospective=cneData.isUnscheduled===true||cneData.status==='Completed',key=this.creationStorageKey(retrospective);
    if(!key)return {success:false,errorCode:'UNAUTHORIZED',message:'Please sign in again.'};
    const existing=this.getPendingCNECreation(retrospective);
    if(existing)return {success:false,errorCode:'CREATION_PENDING',message:'An original submission is awaiting confirmation. Select Resume original submission before creating another CNE.'};
    // Fail closed when the browser cannot retain the receipt key across a refresh.
    const pending={requestId:crypto.randomUUID(),payload:cneData};
    try{if(localStorage.getItem(key))return {success:false,errorCode:'CREATION_PENDING',message:'An unresolved submission exists. Resume it first.'};localStorage.setItem(key,JSON.stringify(pending));}catch{return {success:false,errorCode:'CREATION_STORAGE_UNAVAILABLE',message:'Browser storage is unavailable. Enable storage before creating a CNE so the request can be recovered safely.'};}
    return this.sendPendingCNECreation(retrospective,pending,false);
  }

  static async addUnscheduledCNE(cneData: Partial<CNERecord>): Promise<ApiResponse<{ cneId: string }>> {
    return this.createCNE({ ...cneData, isUnscheduled: true, status: 'Completed' });
  }

  static async updateCNE(cneId: string, cneData: Partial<CNERecord>): Promise<ApiResponse> {
    const res = await this.executeAction('updateCNE', { ...cneData, cneId,returnRecord:true });
    return res;
  }



  static async getWardStaffCounts(forceFresh=false): Promise<ApiResponse<Record<string, number | null>>> {
    return this.cachedRead<Record<string, number | null>>('getWardStaffCounts',{},30*60_000,forceFresh,{forceFresh});
  }

  static async getWardLevelScheduleSubmissionStatus(
    submissionId: string
  ): Promise<ApiResponse<{ status: 'COMMITTED' | 'NOT_FOUND' | 'IN_PROGRESS'; count?: number; createdIds?: string[]; recovered?: boolean }>> {
    const res = await this.executeAction<{ status: 'COMMITTED' | 'NOT_FOUND' | 'IN_PROGRESS'; count?: number; createdIds?: string[]; recovered?: boolean }>('getWardLevelScheduleSubmissionStatus', { submissionId });
    if (res.success && res.data?.status === 'COMMITTED') {
      this.invalidateCache('getCNERecords');
      this.invalidateCache('getProgramImpact');
      this.invalidateCache('getWardLevelCneOutcomeReport');
    }
    return res;
  }

  static async addWardLevelSchedule(
    schedules: any[],
    submissionId: string
  ): Promise<ApiResponse<{ count: number; createdIds: string[]; createdClasses?: string[]; recovered?: boolean; status?: string }>> {
    const res = await this.executeAction<{ count: number; createdIds: string[]; createdClasses?: string[]; recovered?: boolean; status?: string }>('addWardLevelSchedule', {
      schedules,
      submissionId,
      returnRecords:this.getSharedSchedule()!==null
    });
    return res;
  }

  static async setupAndVerifyCNESheets(): Promise<ApiResponse<{ results?: Record<string, string>; auditReport?: SheetAuditItem[] }> & { auditReport?: SheetAuditItem[] }> {
    return this.executeAction('setupAndVerifyCNESheets');
  }

  /**
   * Gallery & Drive Images
   */
  static async getGallery(): Promise<ApiResponse<GalleryItem[]>> {
    return this.cachedRead<GalleryItem[]>('getGallery', {}, 30 * 60 * 1000);
  }

  static async uploadImage(
    base64Image: string,
    title: string,
    description?: string,
    date?: string
  ): Promise<ApiResponse<{ id: string; imageUrl: string; fileId?: string }>> {
    const res = await this.executeAction<{id:string;imageUrl:string;fileId?:string}>('uploadImage', { base64Image, title, description, date });
    if (res.success) this.invalidateCache('getGallery');
    return res;
  }

  static async updateGalleryItem(id: string, data: Partial<GalleryItem>): Promise<ApiResponse> {
    const res = await this.executeAction('updateGalleryItem', { id, ...data });
    if (res.success) this.invalidateCache('getGallery');
    return res;
  }

  static async deleteGalleryItem(id: string): Promise<ApiResponse> {
    const res = await this.executeAction('deleteGalleryItem', { id });
    if (res.success) this.invalidateCache('getGallery');
    return res;
  }

  /**
   * News & Events APIs
   */
  static async getNewsEvents(): Promise<ApiResponse<NewsEventItem[]>> {
    return this.cachedRead<NewsEventItem[]>('getNewsEvents',{},30*60_000);
  }

  static async addNewsEvent(item: Partial<NewsEventItem>): Promise<ApiResponse<{ id: string }>> {
    const res = await this.executeAction<{ id: string }>('addNewsEvent', item);
    if (res.success) {
      this.invalidateCache('getNewsEvents');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  static async updateNewsEvent(id: string, data: Partial<NewsEventItem>): Promise<ApiResponse> {
    const res = await this.executeAction('updateNewsEvent', { id, ...data });
    if (res.success) {
      this.invalidateCache('getNewsEvents');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  static async deleteNewsEvent(id: string): Promise<ApiResponse> {
    const res = await this.executeAction('deleteNewsEvent', { id });
    if (res.success) {
      this.invalidateCache('getNewsEvents');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  /**
   * Chairperson photo (public read-only; source is CHAIRPERSON_PHOTO Script Property)
   */
  static async getChairpersonPhoto(): Promise<ApiResponse<{ photoUrl: string }>> {
    return this.cachedRead<{ photoUrl: string }>('getChairpersonPhoto', {}, 60 * 60 * 1000);
  }

  /**
   * CNE Coordinator Desk APIs
   */
  static async getCoordinatorDesk(): Promise<ApiResponse<CoordinatorDeskInfo>> {
    return this.cachedRead<CoordinatorDeskInfo>('getCoordinatorDesk',{},60*60_000);
  }

  static async updateCoordinatorDesk(data: Partial<CoordinatorDeskInfo>): Promise<ApiResponse<CoordinatorDeskInfo>> {
    const res = await this.executeAction<CoordinatorDeskInfo>('updateCoordinatorDesk', data);
    if (res.success) {
      this.invalidateCache('getCoordinatorDesk');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  /**
   * Quick Links APIs
   */
  static async getQuickLinks(): Promise<ApiResponse<QuickLinkItem[]>> {
    return this.cachedRead<QuickLinkItem[]>('getQuickLinks',{},60*60_000);
  }

  static async addQuickLink(item: Partial<QuickLinkItem>): Promise<ApiResponse<{ id: string }>> {
    const res = await this.executeAction<{ id: string }>('addQuickLink', item);
    if (res.success) {
      this.invalidateCache('getQuickLinks');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  static async updateQuickLink(id: string, data: Partial<QuickLinkItem>): Promise<ApiResponse> {
    const res = await this.executeAction('updateQuickLink', { id, ...data });
    if (res.success) {
      this.invalidateCache('getQuickLinks');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  static async deleteQuickLink(id: string): Promise<ApiResponse> {
    const res = await this.executeAction('deleteQuickLink', { id });
    if (res.success) {
      this.invalidateCache('getQuickLinks');
      // The Home bootstrap embeds this content as well as the standalone API.
      this.invalidateCache('getHomeDashboard');
    }
    return res;
  }

  /**
   * Optimized home bootstrap: one Apps Script request returns all homepage datasets.
   * This avoids multiple network round-trips / Apps Script executions on first render.
   */
  /** Synchronous hydration from the same signed-session memory entry only. */
  static getCachedHomeDashboard(): HomeDashboardData | null {
    const session = this.getSessionUser();
    const scope = session ? `${session.employeeId.toUpperCase()}:${session.token}` : 'PUBLIC';
    const cached = peekMemoryResponse<ApiResponse<HomeDashboardData>>('getHomeDashboard', scope, {day:getIndiaTodayIsoDate()});
    return cached?.success && cached.data ? cached.data : null;
  }

  static async getHomeDashboard(forceFresh = false): Promise<ApiResponse<HomeDashboardData>> {
    // A user-triggered refresh bypasses both browser memory and the backend's
    // short-lived Program Impact cache. Normal navigation keeps both caches.
    const session=this.getSessionUser(),scope=session?`${session.employeeId.toUpperCase()}:${session.token}`:'PUBLIC';
    if(forceFresh)invalidateMemoryCache('getHomeDashboard');
    const res=await readMemoryCached<ApiResponse<HomeDashboardData>>('getHomeDashboard',scope,{day:getIndiaTodayIsoDate()},15*60_000,async()=>{
      const revision=getCacheGeneration();
      const response=await this.executeAction<HomeDashboardData>('getHomeDashboard',forceFresh ? { forceFresh: true } : undefined);
      if(response.success&&response.data){
        const d=response.data as HomeDashboardData & {cmsFresh?:Record<string,boolean>};
        for(const [action,value] of [['getNewsEvents',d.newsEvents],['getQuickLinks',d.quickLinks],['getCoordinatorDesk',d.coordinatorDesk]] as const){
          if(isPublicCacheableAction(action)&&value!==undefined&&d.cmsFresh?.[action]&&!isMemoryResponsePending(action,scope,{})&&!peekMemoryResponse(action,scope,{})){seedMemoryResponse(action,scope,{},CACHE_PUBLIC_TTLS[action],{success:true,data:value},revision);if(getCacheGeneration()===revision)try{localStorage.setItem(`cne_cache_${action}`,JSON.stringify({storedAt:Date.now(),data:value}));}catch{}}
        }
      }
      return response;
    });
    if(session&&this.getSessionUser()?.token!==session.token)return {success:false,errorCode:'SESSION_CHANGED',message:'Session changed. Please sign in again.'};
    // Preserve the authoritative Home response (including on explicit refresh).
    // The Home response itself is cached; an older Schedule snapshot must not replace it.
    return res;
  }

  /**
   * CNE Program Impact (Adaptive: Institutional when unauthenticated, Personal when logged in)
   */
  static async getProgramImpact(): Promise<ApiResponse<ProgramImpactStats>> {
    return this.executeAction<ProgramImpactStats>('getProgramImpact');
  }



  /**
   * Part 1C: Authoritative Google Apps Script Gemini MCQ Generation
   * Invokes Gemini directly inside Google Apps Script using UrlFetchApp.
   * Atomically checks quota, retrieves evidence, generates 5 MCQs, persists them, and commits quota.
   */
  static async searchCNEReferenceQuestions(cneId: string, searchConcept?: string, responseFormat: 'ALL'|'SINGLE_SELECT'|'MULTI_SELECT'='ALL'): Promise<ApiResponse<CNEReferenceBankItem[]>> {
    return this.executeAction<CNEReferenceBankItem[]>('searchCNEReferenceQuestions',{cneId, searchConcept:searchConcept?.trim() || '',responseFormat});
  }
  static async importCNEReferenceQuestion(cneId:string, questionId:string): Promise<ApiResponse<{questionId:string;sourceQuestionId:string;isFinalized:boolean;questions?:CNEQuestion[]}>> {
    const res=await this.executeAction<{questionId:string;sourceQuestionId:string;isFinalized:boolean;questions?:CNEQuestion[]}>('importCNEReferenceQuestion',{cneId,questionId,confirmReview:true});
    if(!res.success&&['BACKEND_UNAVAILABLE','IMPORT_COMMIT_UNCERTAIN','QUESTION_ALREADY_IMPORTED','HTTP_ERROR'].includes(res.errorCode||''))publishCacheInvalidation(['getCNEQuestionWorkspace','getCNEQuestions','getCNEActivityProgress'],cneId);
    return res;
  }

  static async uploadCNEQuestionImage(params: {cneId:string;mimeType:string;base64Data:string}): Promise<ApiResponse<{imageFileId:string;mimeType:string}>> {
    return this.executeAction('uploadCNEQuestionImage', params);
  }
  static async getCNEQuestionImage(params: {cneId:string;questionId?:string;sourceQuestionId?:string;qrToken?:string;participantVerificationToken?:string}): Promise<ApiResponse<{mimeType:string;base64Data:string}>> {
    return this.executeAction('getCNEQuestionImage', params);
  }

  static async generateCNEQuestions(cneId: string, progressRunId:string): Promise<ApiResponse<CNEQuestion[]>> {
    return this.executeAction<CNEQuestion[]>('generateCNEQuestions', { cneId, generationSource: 'TOPIC',progressRunId });
  }

  static async runCNETopicGenerationStage(cneId: string, progressRunId: string, topicStage: TopicGenerationStage): Promise<ApiResponse<TopicGenerationStageResult>> {
    return this.executeAction<TopicGenerationStageResult>('generateCNEQuestions', {cneId, generationSource:'TOPIC', progressRunId, phase:'TOPIC_STAGED_V1', topicStage});
  }

  static getCNEQuestionWorkspace(cneId:string,forceFresh=false):Promise<ApiResponse<CNEQuestionWorkspace>> {
    return this.cachedRead<CNEQuestionWorkspace>('getCNEQuestionWorkspace',{cneId},60_000,forceFresh);
  }

  static async reconcileCNEQuestionWorkspace(cneId:string):Promise<ApiResponse<CNEQuestionWorkspace>> {
    // A recovery request may reconcile a durable receipt or release a reservation.
    // Invalidate only this CNE, including ambiguous network outcomes.
    try{return await this.executeAction<CNEQuestionWorkspace>('getCNEQuestionWorkspace',{cneId,reconcileGeneration:true},true);}
    finally{publishCacheInvalidation(['getCNEQuestionWorkspace','getCNEQuestions'],cneId);}
  }

  static async getCNEAiJobStatus(cneId: string): Promise<ApiResponse<{state:string; updatedAt?:number; message?:string; canResume?:boolean; runId?:string; nextStage?:'VERIFY'|'SAVE'; lastErrorCode?:string}>> {
    return this.executeAction('getCNEAiJobStatus', {cneId});
  }

  static async getCNEAiGenerationProgress(cneId: string,progressRunId:string): Promise<ApiResponse<ProcessingProgress>> {
    return this.executeAction('getCNEAiGenerationProgress', { cneId,progressRunId });
  }

  /**
   * AI Quota Lifecycle & Concurrency APIs (Authoritative Google Apps Script)
   */
  static async getAiQuota(cneId: string): Promise<ApiResponse<CNEAiQuotaInfo>> {
    return this.executeAction<CNEAiQuotaInfo>('getAiQuota', { cneId });
  }

  /**
   * Topic Reference Material APIs
   */
  static async saveReferenceMaterial(params: {
    cneId: string;
    unifiedContent?: string;
    referenceText?: string;
    linkUrl?: string;
    syllabus?: string;
  }): Promise<ApiResponse> {
    return this.executeAction('saveReferenceMaterial', params);
  }

  static async getReferenceMaterial(cneId: string): Promise<ApiResponse<CNEReferenceMaterial>> {
    return this.cachedRead<CNEReferenceMaterial>('getReferenceMaterial', { cneId }, 15 * 60 * 1000);
  }

  /**
   * Upload CNE Learning Resource File (PDF, DOC, DOCX, PPT or PPTX; maximum 5 MB)
   */
  static async uploadLearningResource(params: {
    cneId: string;
    base64Data: string;
    fileName: string;
    fileType?: string;
    extension?: string;
    unifiedContent?: string;
    referenceText?: string;
  }): Promise<ApiResponse<CNELearningResourceMetadata & {material?:CNEReferenceMaterial}>> {
    return this.executeAction<CNELearningResourceMetadata & {material?:CNEReferenceMaterial}>('uploadLearningResource', params);
  }

  /**
   * Authoritatively and securely delete uploaded Learning Resource file and metadata
   */
  static async deleteLearningResource(cneId: string): Promise<ApiResponse<{
    cneId: string;
    deletedFileId: string;
    deletedFileName: string;
    updatedAt: string;
    updatedBy: string;
  }>> {
    return this.executeAction<{
      cneId: string;
      deletedFileId: string;
      deletedFileName: string;
      updatedAt: string;
      updatedBy: string;
    }>('deleteLearningResource', { cneId });
  }



  /**
   * Phase 3: List all CNE Learning Resources available to authenticated user
   */
  static async listLearningResources(): Promise<ApiResponse<CNELearningResourceMetadata[]>> {
    return this.cachedRead<CNELearningResourceMetadata[]>('listLearningResources',{},30*60_000);
  }

  /**
   * Phase 3: Authoritatively download / stream Learning Resource file
   */
  static async downloadLearningResource(cneId: string): Promise<ApiResponse<{
    cneId: string;
    fileName: string;
    fileType: string;
    mimeType: string;
    fileBase64: string;
  }>> {
    return this.executeAction<{
      cneId: string;
      fileName: string;
      fileType: string;
      mimeType: string;
      fileBase64: string;
    }>('downloadLearningResource', { cneId });
  }

  /**
   * Phase 4B: List all registered nursing reference library resources (Open RN)
   * and available Drive files in the approved Open RN reference folder.
   */
  static async listNursingReferenceResources(): Promise<ApiResponse<{
    resources: CNENursingReferenceResource[];
    driveFiles: CNENursingReferenceDriveFile[];
  }>> {
    return this.cachedRead<{
      resources: CNENursingReferenceResource[];
      driveFiles: CNENursingReferenceDriveFile[];
    }>('listNursingReferenceResources',{},60*60_000);
  }

  /**
   * Phase 4B: Index an approved Open RN nursing reference resource by Drive File ID.
   * Strictly Admin-only.
   */
  // Library PDF browsing/download remains available. Its historical AI indexing
  // and upload endpoints have been retired; learning materials are storage-only.
  static async deleteNursingReferenceResource(params: {
    driveFileId: string;
  }): Promise<ApiResponse<{
    message?: string;
  }>> {
    return this.executeAction<{
      message?: string;
    }>('deleteNursingReferenceResource', params);
  }

  /**
   * Securely download or stream a Nursing Reference Library file.
   */
  static async downloadNursingReferenceResource(params: {
    driveFileId?: string;
    resourceId?: string;
  }): Promise<ApiResponse<{
    resourceId?: string;
    resourceTitle: string;
    authorOrganization?: string;
    fileName: string;
    fileType: string;
    mimeType: string;
    fileBase64: string;
  }>> {
    return this.executeAction<{
      resourceId?: string;
      resourceTitle: string;
      authorOrganization?: string;
      fileName: string;
      fileType: string;
      mimeType: string;
      fileBase64: string;
    }>('downloadNursingReferenceResource', params);
  }

  /**
   * CNE Activity Progress (Real data check across Material, Questions, QR, Participants, Post-Test, Finalization)
   */
  static async getCNEActivityProgress(cneId: string, forceFresh = false): Promise<ApiResponse<CNEActivityProgress>> {
    return this.cachedRead<CNEActivityProgress>('getCNEActivityProgress', { cneId }, 60 * 1000, forceFresh, { cneId, forceFresh });
  }

  /**
   * Question Set Management & Locking APIs
   */
  static async saveCNEQuestions(params: {
    cneId: string;
    questions: CNEQuestion[];
  }): Promise<ApiResponse<{ totalQuestions: number; finalizedCount: number; readyForPostTest: boolean; questions?: CNEQuestion[] }>> {
    const response=await this.executeAction<{totalQuestions:number;finalizedCount:number;readyForPostTest:boolean;questions?:CNEQuestion[]}>('saveCNEQuestions', params);
    return response;
  }

  static async getAiOriginalComparison(cneId:string,questionId:string):Promise<ApiResponse<import('../types').AiOriginalComparisonResult>> {
    return this.executeAction('getCNEQuestions',{cneId,originalQuestionId:questionId});
  }
  static async getCneQuestionAnalysis(cneId:string):Promise<ApiResponse<import('../types').CneQuestionAnalysisResult>> {
    return this.executeAction('getCNEParticipants',{cneId,questionAnalysisOnly:true});
  }

  static async getCNEQuestions(cneId: string, forceFresh = false): Promise<ApiResponse<CNEQuestion[]>> {
    return this.cachedRead<CNEQuestion[]>('getCNEQuestions', { cneId }, 3 * 60 * 1000, forceFresh);
  }

  /**
   * QR Code Generation & Resolution APIs
   */
  static async getQRToken(cneId: string, options?: { checkOnly?: boolean }): Promise<ApiResponse<{ hasQR?: boolean; qrToken: string; cneId: string; topic: string; finalizedCount: number }>> {
    return this.executeAction<{ hasQR?: boolean; qrToken: string; cneId: string; topic: string; finalizedCount: number }>('getQRToken', {
      cneId,
      checkOnly: options?.checkOnly ?? false
    });
  }



  /**
   * Participant Post-Test APIs
   *
   * Public QR participants use a two-step email OTP flow:
   * 1) requestPostTestOtp()
   *    - INTERNAL: Employee ID -> registered Officers data EmailID
   *    - EXTERNAL: Name + Email
   * 2) verifyPostTestOtp()
   *    -> returns a short-lived CNE-bound participant verification token.
   *
   * That token must then be supplied to getPostTestQuestions() and
   * submitPostTest(). The server remains authoritative for identity, CNE status,
   * OTP validity, and duplicate-submission protection.
   */
  static async requestPostTestOtp(
    params: PostTestOtpRequest
  ): Promise<ApiResponse<PostTestOtpRequestData>> {
    return this.executeAction<PostTestOtpRequestData>('requestPostTestOtp', params);
  }

  static async verifyPostTestOtp(
    params: PostTestOtpVerificationRequest
  ): Promise<ApiResponse<PostTestParticipantVerificationData>> {
    return this.executeAction<PostTestParticipantVerificationData>('verifyPostTestOtp', params);
  }


  static async getPostTestQuestions(params: {
    cneId?: string;
    qrToken?: string;
    employeeId?: string;
    participantVerificationToken?: string;
  }): Promise<ApiResponse<{
    alreadySubmitted: boolean;
    submission?: any;
    recoveredResult?: PostTestSubmissionResult;
    cneId: string;
    topic: string;
    area: string;
    participantType?: 'INTERNAL' | 'EXTERNAL';
    participantName?: string;
    questions?: CNEQuestion[];
  }>> {
    return this.executeAction('getPostTestQuestions', params);
  }

  /** Read-only: result for the OTP-verified or authenticated participant only. */
  static async getPostTestSubmissionResult(params: {
    cneId?: string;
    qrToken?: string;
    participantVerificationToken?: string;
  }): Promise<ApiResponse<PostTestSubmissionResult>> {
    return this.executeAction<PostTestSubmissionResult>('getPostTestSubmissionResult', params);
  }

  static async submitPostTest(params: {
    cneId?: string;
    qrToken?: string;
    employeeId?: string;
    participantVerificationToken?: string;
    answers: Record<string, string>;
  }): Promise<ApiResponse<PostTestSubmissionResult>> {
    const response=await this.executeAction<PostTestSubmissionResult>('submitPostTest', params);
    return response;
  }

  /**
   * Participant Management APIs
   */
  static async addManualParticipants(params: {
    cneId: string;
    reason?: string;
    participants: Array<{
      employeeId?: string;
      name?: string;
      email?:string;
      designation?: string;
      department?: string;
      remarks?: string;
    }>;
  }): Promise<ApiResponse<{ count?: number; addedCount?: number }>> {
    const response=await this.executeAction<{ count?: number; addedCount?: number }>('addManualParticipants', {...params,returnRecord:true});
    return response;
  }

  static async removeManualParticipant(params: {cneId:string;participantId:string;reason?:string;confirmLast?:boolean}): Promise<ApiResponse> {
    const response=await this.executeAction('removeManualParticipant',{...params,returnRecord:true});
    return response;
  }

  static async getAttendanceCorrectionHistory(cneId:string):Promise<ApiResponse<{items:import('../types').AttendanceCorrection[]}>>{return this.executeAction('getCNEParticipants',{cneId,correctionHistoryOnly:true});}

  static async getCNEParticipants(cneId: string): Promise<ApiResponse<CNEParticipantsSummary>> {
    return this.cachedRead<CNEParticipantsSummary>('getCNEParticipants', { cneId }, 2 * 60 * 1000);
  }

  /**
   * CNE Lifecycle Completion & Cancellation APIs
   */
  static async finalizeCNE(cneId: string, remarks?: string): Promise<ApiResponse<{ cneId: string }>> {
    const res = await this.executeAction<{ cneId: string }>('finalizeCNE', { cneId, remarks,returnRecord:true });
    return res;
  }

  static async cancelCNE(cneId: string, remarks?: string): Promise<ApiResponse> {
    const res = await this.executeAction('cancelCNE', { cneId, remarks });
    return res;
  }

  /**
   * Admin-Only: Delete CNE from active schedule with audit archive
   */
  static async deleteCNE(
    cneId: string,
    reason: string,
    confirmationCneId: string
  ): Promise<ApiResponse<{ cneId?: string }>> {
    const res = await this.executeAction<{ cneId?: string }>('deleteCNE', {
      cneId,
      reason,
      confirmationCneId
    });
    return res;
  }

  /**
   * Admin-Only: Ward-Level CNE Outcome Report API
   */
  static async getWardLevelCneOutcomeReport(params?: {
    fromDate?: string;
    toDate?: string;
    search?: string;
    allDates?: boolean;
  }): Promise<ApiResponse<WardLevelCneOutcomeRow[]>> {
    return this.cachedRead<WardLevelCneOutcomeRow[]>('getWardLevelCneOutcomeReport',params||{},30*60_000);
  }

  /**
   * CNE Expression of Interest: Register employee interest for upcoming Scheduled CNE
   */
  static async registerCneInterest(
    cneId: string
  ): Promise<ApiResponse<{ cneId: string; employeeId: string; status: 'INTERESTED'; alreadyRegistered?: boolean }>> {
    const cleanCneId = String(cneId || '').trim().toUpperCase();
    const res = await this.executeAction<{ cneId: string; employeeId: string; status: 'INTERESTED'; alreadyRegistered?: boolean }>(
      'registerCneInterest',
      { cneId: cleanCneId }
    );
    return res;
  }

  /**
   * CNE Expression of Interest: Withdraw employee interest before CNE starts
   */
  static async withdrawCneInterest(
    cneId: string
  ): Promise<ApiResponse<{ cneId: string; employeeId: string; status: 'WITHDRAWN' }>> {
    const cleanCneId = String(cneId || '').trim().toUpperCase();
    const res = await this.executeAction<{ cneId: string; employeeId: string; status: 'WITHDRAWN' }>(
      'withdrawCneInterest',
      { cneId: cleanCneId }
    );
    return res;
  }

  /**
   * CNE Expression of Interest: Check current authenticated employee's interest status.
   * Scoped securely to current authenticated employee to prevent cross-account cache leakage.
   */
  static async getMyCneInterestStatus(
    cneId: string,
    forceFresh = false
  ): Promise<ApiResponse<CneInterestStatusResponse>> {
    const session = this.getSessionUser();
    const empId = session?.employeeId ? session.employeeId.trim().toUpperCase() : '';
    if (!empId) {
      return { success: true, data: { status: null, isInterested: false } };
    }
    const cleanCneId = String(cneId || '').trim().toUpperCase();
    return this.cachedRead<CneInterestStatusResponse>('getMyCneInterestStatus',{cneId:cleanCneId},2*60_000,forceFresh);
  }

  /**
   * CNE Expression of Interest: Organizer view of interested staff
   * Authorized for ADMIN, Area Incharge for concerned area, and assigned Resource Person
   */
  static async getCneInterestedParticipants(
    cneId: string
  ): Promise<ApiResponse<CneInterestedParticipantsResponse>> {
    return this.executeAction<CneInterestedParticipantsResponse>(
      'getCneInterestedParticipants',
      { cneId }
    );
  }
}

function generateLocalWardLevelCneOutcomeReport(
  params: Record<string, any> = {}
): WardLevelCneOutcomeRow[] {
  // Match the production endpoint: default to the current month in India.
  const indiaToday = new Date(Date.now() + 330 * 60 * 1000);
  const monthStart = `${indiaToday.getUTCFullYear()}-${String(indiaToday.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const monthEnd = `${indiaToday.getUTCFullYear()}-${String(indiaToday.getUTCMonth() + 1).padStart(2, '0')}-${String(new Date(Date.UTC(indiaToday.getUTCFullYear(), indiaToday.getUTCMonth() + 1, 0)).getUTCDate()).padStart(2, '0')}`;
  const fromFilter = params.allDates === true ? '' : (params.fromDate || (!params.toDate ? monthStart : ''));
  const toFilter = params.allDates === true ? '' : (params.toDate || (!params.fromDate ? monthEnd : ''));
  const activeAreas = _inMemoryAreas.filter((a) => a.status === 'ACTIVE').map((a) => a.name);
  const deptCnes = _inMemoryCNERecords.filter((c) => {
    const isDept = c.cneType === 'WARD_LEVEL';
    // Only the authoritative CNE Type determines Ward-Level Outcome eligibility.
    if (!isDept) return false;
    const cneDay = (c.fromDate || c.date || '').slice(0, 10);
    if ((fromFilter || toFilter) && !cneDay) return false;
    if (fromFilter && cneDay < fromFilter) return false;
    if (toFilter && cneDay > toFilter) return false;
    return true;
  });

  const normalizeKey = (s: string) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const cnesByArea: Record<string, typeof deptCnes> = {};
  for (const c of deptCnes) {
    const k = normalizeKey(c.area);
    if (!cnesByArea[k]) cnesByArea[k] = [];
    cnesByArea[k].push(c);
  }

  const rows: WardLevelCneOutcomeRow[] = [];
  const processedKeys = new Set<string>();

  for (const actName of activeAreas) {
    const k = normalizeKey(actName);
    processedKeys.add(k);
    const list = cnesByArea[k] || [];
    if (list.length === 0) {
      rows.push({
        area: actName,
        cneId: '',
        topic: '',
        status: '',
        remarks: '',
        createdByName: '',
        totalAllottedStaff: null,
        internalAttendanceCount: null,
        attendancePercentage: null,
        postTestOutcomePercentage: null,
        date: '',
        activeArea: true
      });
    } else {
      for (const c of list) {
        const isCancelled = c.status === 'Canceled';
        const isCompleted = c.status === 'Completed';
        rows.push({
          area: c.area,
          cneId: c.cneId,
          topic: c.topic,
          status: c.status,
          remarks: isCancelled ? (c.adminRemarks || c.remarks || '') : '',
          createdByName: c.proposedByName || '',
          totalAllottedStaff: c.totalAllottedStaff ?? null,
          internalAttendanceCount: isCompleted ? (c.internalAttendanceCount ?? null) : null,
          attendancePercentage: isCompleted ? (c.attendancePercentage ?? null) : null,
          postTestOutcomePercentage: isCompleted ? (c.postTestOutcomePercentage ?? null) : null,
          date: c.fromDate || c.date || '',
          activeArea: true
        });
      }
    }
  }

  for (const [k, list] of Object.entries(cnesByArea)) {
    if (!processedKeys.has(k)) {
      for (const c of list) {
        const isCancelled = c.status === 'Canceled';
        const isCompleted = c.status === 'Completed';
        rows.push({
          area: c.area,
          cneId: c.cneId,
          topic: c.topic,
          status: c.status,
          remarks: isCancelled ? (c.adminRemarks || c.remarks || '') : '',
          createdByName: c.proposedByName || '',
          totalAllottedStaff: c.totalAllottedStaff ?? null,
          internalAttendanceCount: isCompleted ? (c.internalAttendanceCount ?? null) : null,
          attendancePercentage: isCompleted ? (c.attendancePercentage ?? null) : null,
          postTestOutcomePercentage: isCompleted ? (c.postTestOutcomePercentage ?? null) : null,
          date: c.fromDate || c.date || ''
        });
      }
    }
  }

  return rows;
}
