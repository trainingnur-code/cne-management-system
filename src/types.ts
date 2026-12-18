export type UserRole = 'ADMIN' | 'AREA_INCHARGE' | 'EMPLOYEE';

export type CNEStatus = 'Scheduled' | 'Completed' | 'Canceled';

export type ViewMode =
  | 'home'
  | 'dashboard'
  | 'my-cne-records'
  | 'calendar'
  | 'cne-schedule'
  | 'learning-resources'
  | 'gallery'
  | 'quiz'
  | 'admin-areas'
  | 'admin-roles'
  | 'admin-content'
  | 'admin-reports'
  | 'admin-teaching-modes'
  | 'admin-ward-level-cne-outcome'
  | 'admin-deleted-cne-archive'
  | 'admin-system-health';

/** Admin-only read-only archive. No restore or permanent-purge endpoint exists. */
export interface DeletedCNEArchiveRecord {
  cneId: string; topic: string; cneType: string; area: string;
  fromDate: string; toDate: string; status: string;
  deletedAt: string; deletedBy: string; deleteReason: string;
  teachingMode: string; kayakalpModule?: string; internalResourcePersons: string; externalResourcePersons: string;
}
export interface DeletedCNEArchivePage {
  records: DeletedCNEArchiveRecord[]; total: number; page: number;
  pageSize: number; hasMore: boolean;
  statusCounts: { Completed: number; Scheduled: number; Canceled: number };
}
export interface DeletedCNEArchiveParticipant {
  participantId: string; employeeId: string; externalParticipantId: string;
  name: string; designation: string; participantType: string;
  attendanceStatus: string; attendanceSource: string; attended: boolean;
  postTestCompleted: boolean; postTestScore: number | null;
  postTestTotal: number | null; postTestPercentage: number | null;
  submittedAt: string;
}
export interface DeletedCNEArchiveDetails {
  record: DeletedCNEArchiveRecord;
  originalFields: Array<{label: string; value: string}>;
  summary: {totalParticipants: number; confirmedAttendance: number;
    manualAttendance: number; postTestCompleted: number;
    averagePostTestPercentage: number | null};
  participants: DeletedCNEArchiveParticipant[];
  participantTotal: number; participantPage: number;
  participantPageSize: number; hasMore: boolean;
}

/** Admin-only CNE Attendance Analysis; no new Google Sheet columns. */
export interface NewsEventItem {
  id: string;
  title: string;
  date: string;
  category: 'Workshop' | 'Circular' | 'Conference' | 'Training' | 'Update' | 'Notice';
  summary: string;
  content?: string;
  venue?: string;
  speaker?: string;
  isImportant?: boolean;
  blinkAttention?: boolean;
  createdAt?: string; // Existing News API response; tie-break/fallback only.
}

export interface ChairpersonMessageData {
  name: string;
  designation: string;
  institution: string;
  photoUrl: string;
  title: string;
  message: string[] | string; // Legacy single-paragraph display is supported.
  keyHighlights: string[];
  driveFileId?: string;
  driveUrl?: string;
}

export interface QuickLinkItem {
  id: string;
  title: string;
  description: string;
  iconName: string;
  target: string;
  badge?: string;
  actionType: 'navigate' | 'modal' | 'external';
  modalContent?: {
    title: string;
    body: string[];
  };
}

export interface Employee {
  srNo?: number;
  employeeId: string;
  name: string;
  designation: string;
  contactNo?: string;
  employmentType?: string;
  typeOfEmployment?: string;
  email?: string;
  dob?: string;
  doj?: string;
}

export interface Area {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt?: string;
}

export interface KayakalpModule {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  displayOrder: number;
  updatedAt?: string;
}

export interface TeachingMode {
  id?: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  updatedAt?: string;
}

export interface RoleMapping {
  srNo?: number;
  employeeId: string;
  name: string;
  designation: string;
  role: UserRole;
  area?: string;
  assignedAreas?: string[];
  updatedAt?: string;
}

export type CNEType =
  | 'CENTRAL'
  | 'WARD_LEVEL'
  | 'UNSCHEDULED_CENTRAL'
  | 'UNSCHEDULED_WARD_LEVEL'
  | 'EXTERNAL_OFFSITE'
  | 'EXTERNAL_ONSITE'
  | 'DEPARTMENTAL';

/**
 * Authoritative Unified CNE Record
 * Represents a CNE program/session stored directly in the single authoritative 'CNE Schedule' sheet.
 */
export interface CNERecord {
  cneId: string;
  topic: string;
  area: string;
  fromDate: string;
  date?: string; // Date alias for fromDate
  toDate?: string;
  duration: string; // Duration in HH:MM:SS format
  resourcePersonEmpId: string;
  resourcePersonEmpIds?: string[];
  resourcePersonName?: string;
  externalResourcePersons?: string[]; // Outside resource persons without employee ID
  modeOfTeaching: string;
  kayakalpModule?: string;
  description?: string;
  status: CNEStatus;
  cneType?: CNEType;
  proposedByEmpId?: string;
  proposedByName?: string;
  adminRemarks?: string;
  remarks?: string;
  staffEmpId?: string; // Comma-separated internal employee IDs
  staffEmpIds?: string[]; // List of internal employee IDs
  staffNames?: string[]; // Populated when authorized
  externalStaffParticipants?: string[]; // Legacy name-only external attendees
  externalParticipants?: Array<{name:string;email:string}>;
  staffCount?: number;
  participantCount?: number; // Virtual confirmed-attendance count, not a Sheet column
  coverageAreasSnapshot?: string; // Ordered selected ward names; Area is reporting ward.
  participatingWards?: string[]; // Edit/create payload only; not an ownership field.
  totalAllottedStaff?: number | null;
  internalAttendanceCount?: number | null;
  attendancePercentage?: number | null;
  postTestOutcomePercentage?: number | null;
  coverageFinalizedAt?: string;
  finalizedQuestionsCount?: number;
  isLocked?: boolean;
  isUnscheduled?: boolean;
  qrToken?: string;
  myPostTestScore?: number | null;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface WardLevelCneOutcomeRow {
  activeArea?: boolean; // preserves empty active-ward rows after client-side date filtering
  area: string;
  cneId?: string;
  topic?: string;
  status?: string;
  remarks?: string;
  createdByName?: string;
  totalAllottedStaff?: number | null;
  internalAttendanceCount?: number | null;
  attendancePercentage?: number | null;
  postTestOutcomePercentage?: number | null;
  date?: string;
}

export interface CNEActivityProgress {
  cneId: string;
  progressVersion?: 2;
  checkedAt?: string;
  lifecycleStatus?: 'Scheduled' | 'Completed' | 'Canceled';
  materialStatus: 'Added' | 'Not Added' | 'Unavailable';
  questionsStatus: 'Generated' | 'Not Generated' | 'Correction Required' | 'Unavailable';
  finalizedQuestionsCount?: number | null;
  requiredQuestionsCount?: number;
  maximumQuestionsCount?: number;
  qrStatus: 'Generated' | 'Not Generated' | 'Unavailable';
  participantsCount: number;
  postTestCompletedCount?: number;
  postTestEligibleCount?: number | null;
  postTestStatus: 'Available' | 'Not Available' | 'Completed' | 'Closed' | 'Not Recorded' | 'Unavailable';
  finalizationStatus: 'Finalized' | 'Not Finalized';
}

export interface WardLevelScheduleRow {
  id: string;
  topic: string;
  area: string;
  participatingWards?: string[];
  date: string; // From Date & Time
  toDate?: string; // To Date & Time
  duration: string; // Duration in HH:MM:SS format
  resourcePersonEmpId: string;
  resourcePersonEmpIds?: string[];
  resourcePersonName?: string;
  externalResourcePersons?: string[];
  modeOfTeaching: string;
  kayakalpModule?: string;
  description?: string;
  adminRemarks?: string;
}

export interface CNEQuestion {
  id: string;
  question: string;
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
    E?: string;
    F?: string;
  };
  responseFormat: 'SINGLE_SELECT' | 'MULTI_SELECT';
  correctOption: string;
  explanation: string;
  authoritativeSource?: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'REPLACED';
  isFinalized?: boolean;
  isLocked?: boolean;
  questionType?: 'TEXT' | 'IMAGE';
  imageFileId?: string;
}

export interface CNEClinicalBankSearchInfo {
  concepts: string[];
  context: string[];
  requiresClarification: boolean;
  notice?: string;
  manual: boolean;
}

export interface CNEReferenceBankItem {
  questionId: string;
  unit?: string; // Administrative source organization (not displayed in Question Bank cards)
  topic: string;
  subtopic: string;
  questionType: string;
  responseFormat?: string;
  scoringMethod?: string;
  question: string;
  options: {A:string;B:string;C:string;D:string;E?:string;F?:string};
  correctOption: string;
  explanation: string;
  verificationStatus?: string; // Administrator-only clinical review state
  imageFileId?: string; // Private Google Drive image reference
  matchScore: number;
  canImport: boolean;
}

export interface CNEReferenceMaterial {
  cneId: string;
  topic: string;
  referenceText: string;
  unifiedContent?: string;
  updatedBy?: string;
  updatedAt?: string;
  linkUrl?: string;
  syllabus?: string;
  driveFileId?: string;
  fileName?: string;
  fileType?: string;
  resourcePersonName?: string;
  fileSize?: number;
  hasFile?: boolean;
}

export interface CNELearningResourceMetadata {
  cneId: string;
  topic: string;
  driveFileId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  resourcePersonName?: string;
  area?: string;
  cneType?: CNEType;
  uploadedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  hasFile?: boolean;

}


export interface CNENursingReferenceResource {
  resourceId: string;
  sourceType: 'LOCAL_REFERENCE_LIB';
  resourceTitle: string;
  driveFileId: string;
  authorOrganization: string;
  license: string;
  version: string;
  fileType: string;
  active: boolean;
  indexedAt: string;
  updatedAt: string;
}

export interface CNENursingReferenceDriveFile {
  driveFileId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  lastUpdated: string;
  isIndexed: boolean;
  resourceId: string | null;
  resourceTitle: string;
}


export interface CNENursingReferenceIndexStatus {
  driveFileId: string;
  resourceId: string | null;
  resourceTitle: string;
  indexStatus: 'PENDING' | 'INDEXED' | 'FAILED';
  chunksCount: number;
  errorCode: string | null;
  message: string;
  indexedAt: string;
  updatedAt: string;
}

export interface CNENursingLibraryHealthResource {
  driveFileId: string;
  fileName: string;
  resourceTitle: string;
  active: boolean;
  chunksCount: number;
  unreadableChunks: number;
  failedChunks: number;
  duplicateChunks: number;
  indexedAt: string;
  fileUpdatedAt: string;
  indexStatus: 'HEALTHY' | 'NEEDS_ATTENTION';
  issues: string[];
}

export interface CNENursingLibraryHealth {
  totalResources: number;
  healthyResources: number;
  needsAttention: number;
  orphanIndexRows: number;
  resources: CNENursingLibraryHealthResource[];
}

export interface CNENursingLibraryReindexJob {
  jobId: string;
  status: 'RUNNING' | 'COMPLETED' | 'CANCELLED';
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  currentDriveFileId: string;
  processing: boolean;
  cancelRequested: boolean;
  startedAt: string;
  updatedAt: string;
  failures: {driveFileId: string;errorCode: string;message: string}[];
}

export interface CNEAiQuotaInfo {
  remainingQuestions?: number;
  cneId: string;
  topic?: string;
  attemptsUsed: number;
  maxQuota: number;
  remaining: number;
  canGenerate: boolean;
  status?: 'AVAILABLE' | 'USED' | 'GENERATED' | 'RESERVED';
  reservationExpiresAt?: number;
  lastAttemptAt?: string;
  lastGeneratedBy?: string;
  isLocked?: boolean;
  isClosed?: boolean;
}

export interface CNEParticipant {
  id: string;
  cneId: string;
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  participantType: 'POST_TEST' | 'MANUAL' | 'EXTERNAL';
  score: number | null;
  totalQuestions: number | null;
  percentage: number | null;
  status: 'ATTENDED';
  source?: 'MANUAL' | 'POST_TEST' | 'QR' | 'RETROSPECTIVE' | '';
  submittedAt: string;
  remarks?: string;
}

export interface CNEParticipantsSummary {
  cneId: string;
  topic: string;
  area: string;
  status: string;
  totalParticipants: number;
  attendedCount: number;
  postTestCount: number;
  manualCount: number;
  averageScore: number | null;
  scoredPostTests?:number; missingScoreCount?:number; passedPostTests?:number; passPercentage?:number|null; attendeeCompletionPercentage?:number|null;
  participants: CNEParticipant[];
}

export interface PostTestSubmissionResult {
  participantId: string;
  cneId: string;
  participantType?: 'INTERNAL' | 'EXTERNAL';
  participantName?: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  passed: boolean;
  status: string;
  submittedAt: string;
  recovered?: boolean;
  attendanceConfirmed?: boolean;
  review: {
    questionId: string;
    options?: CNEQuestion['options'];
    responseFormat: 'SINGLE_SELECT'|'MULTI_SELECT';
    questionType?: 'TEXT'|'IMAGE';
    imageFileId?: string;
    question: string;
    userAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    explanation: string;
  }[];
}

export interface GalleryItem {
  id: string;
  title: string;
  description?: string;
  date: string;
  imageUrl: string;
  driveFileId?: string;
  uploadedBy?: string;
  uploadedAt?: string; // Admin-only metadata; not present in the upload receipt.
  isActive: boolean;
}

export interface SessionUser {
  employeeId: string;
  name: string;
  designation: string;
  email?: string;
  role: UserRole;
  assignedArea?: string;
  assignedAreas?: string[];
  token: string;
}

export interface AttendanceCorrection { id:string; timestamp:string; name:string; identity:string; action:string; previousStatus:string; newStatus:string; reason:string; correctedBy:string; commitState:string }

export interface ApiResponse<T = any> {
  success: boolean;
  partial?: boolean;
  creationNotCommitted?:boolean;
  savedCount?: number;
  remaining?: number;
  data?: T;
  message?: string;
  errorCode?: string;
  clinicalSearch?: CNEClinicalBankSearchInfo;
}

export interface SheetAuditItem {
  tab: string;
  status: string;
  rowCount?: number;
  error?: string;
  extraTab?: boolean;
  extraColumns?: string[];
  addedHeaders?: string[];
  missingHeaders?: string[];
  duplicateHeaders?: string[];
  blankHeaderColumns?: number[];
}

export interface ProgramImpactStats {
  totalCompletedClasses: number;
  cneDuration: string;
  uniqueStaffTrained: number;
  scope: 'institutional' | 'user';
}

export interface DeskPerson {
  name: string;
  designation: string;
}

export interface CoordinatorDeskInfo {
  // Legacy fields retained for backward compatibility with existing portal data.
  note?: string;
  coordinators: string[];
  coordinatorPeople: DeskPerson[];
  members: DeskPerson[];
  email: string;
}

export interface HomeDashboardData {
  upcomingClasses: CNERecord[];
  newsEvents: NewsEventItem[];
  quickLinks: QuickLinkItem[];
  coordinatorDesk: CoordinatorDeskInfo;
  impactStats: ProgramImpactStats;
  chairpersonPhotoUrl?: string;
}

export type CneInterestStatus = 'INTERESTED' | 'WITHDRAWN';

export interface CneInterestRegistration {
  cneId: string;
  employeeId: string;
  employeeName: string;
  designation: string;
  status: CneInterestStatus;
  interestedAt: string;
  updatedAt: string;
}

export interface CneInterestStatusResponse {
  status: CneInterestStatus | null;
  isInterested: boolean;
  registeredAt?: string;
  updatedAt?: string;
}

export interface CneInterestedParticipantsResponse {
  cneId: string;
  topic: string;
  date: string;
  totalInterested: number;
  participants: CneInterestRegistration[];
}




/** Admin-only aggregated reports; individual employee rows are opt-in and fetched on demand. */
export interface CNEReportPeriod { fromDate:string; toDate:string; search:string; cneType?:string; area?:string; mode?:string }
export interface CNEReportGroup { name:string; completed:number; attendance:number; deliveredHours:number; participantHours:number; postTestCount:number; scoredPostTests:number; postTestEligibleAttendance:number; applicableCompletions:number; avgPostTestPercent:number|null }
export interface CNEReportSession { id:string; day:string; topic:string; area:string; type:string; status:string; durationHours:number|null; attendance:number }
export interface CNEReportEmployee { designation?:string|null; rosterKnown?:boolean; joiningDay?:string|null; employeeId:string; name:string; participantHours:number; cnesAttended:number; postTestCount:number; scoredPostTests:number; averageScore:number|null; unknownDurationCount:number; visits:Array<{id:string;postTestCompleted:boolean;score:number|null}>; inCoverage?:boolean; posting?:string|null; joiningUnknown?:boolean }
export interface CNEReportResource { employeeId:string; name:string; external:boolean; resourceHours:number; sessions:number; unknownDurationCount:number; sessionIds:string[] }
export interface CNEReportAttendance { sessionId:string; identity:string; employeeId:string; name:string; participantType:string; source:string; postTestCompleted:boolean; score:number|null; earned:number|null; possible:number|null }
export type CNEReportAttendancePacked = [string,string,string,string,string,string,0|1,number|null,number|null,number|null];
export interface CNEAnalyticsRegister { attendancePacked?:CNEReportAttendancePacked[]; attendanceRows?:CNEReportAttendance[]; snapshotVersion?:number; snapshotRevision?:string; period:CNEReportPeriod; employeeRows:CNEReportEmployee[]; coverage:{available:boolean;postingAvailable:boolean;eligible:number;trained:number;zeroAttendance:number;unknownJoining:number;missingFromRoster:number;joinedLater:number}; postings:Array<{name:string;eligible:number;trained:number;attendance:number;participantHours:number}> }
export interface CNEReportSnapshotSession extends CNEReportSession {
  mode:string; category:string; module:string; moduleAssigned:boolean; searchText:string; internalKeys:number[];
  internalVisits:number; externalVisits:number; participantHours:number; postTestCount:number; scoredPostTests:number;
  scoreSum:number; weightedEarned:number; weightedPossible:number; applicablePostTest:boolean; applicableCompletions:number;
  unverifiedPostTest?:boolean; reportQuality:Record<string,number>;
}
export interface CNEAnalytics {
  retrievedAt?:string; // Browser transport timestamp, retained when memory cache is reused.
  snapshotVersion?:number; snapshotRevision?:string;
  period:CNEReportPeriod;
  kpis:{total:number;completed:number;scheduled:number;canceled:number;overdueScheduled:number;deliveredHours:number;participantHours:number;resourceHours:number;attendanceVisits:number;internalVisits:number;externalVisits:number;unknownVisits:number;uniqueParticipants:number;postTestCount:number;scoredPostTests:number;averagePostTestPercent:number|null;weightedPostTestPercent:number|null;activeAreas:number;postTestEligibleAttendance:number;applicableCompletions:number;postTestCompletionRate:number|null};
  status:Array<{name:string;value:number}>;
  months:Array<{month:string;Scheduled:number;Completed:number;Canceled:number;attendance:number;participantHours:number;deliveredHours:number;postTestCount:number}>;
  areas:CNEReportGroup[]; topics:CNEReportGroup[]; modes:CNEReportGroup[]; types:CNEReportGroup[]; categories:CNEReportGroup[]; modules:CNEReportGroup[];
  sessions:CNEReportSession[]; resourceHours:CNEReportResource[];
  quality:Record<string,number>; options:{types:string[];areas:string[];modes:string[]};
  employeeTotal:number; employeeRows:CNEReportEmployee[];
}

// Standalone Quiz: uses only clinically approved Question Bank entries.
export interface QuizQuestion {
  questionId: string;
  unit: string;
  topic: string;
  questionType: 'TEXT' | 'IMAGE';
  question: string;
  options: Record<'A'|'B'|'C'|'D'|'E'|'F',string>;
  responseFormat: 'SINGLE_SELECT' | 'MULTI_SELECT' | 'ORDERED_RESPONSE';
  orderedItems?: string[]; // configured subset of A–F used by ORDERED_RESPONSE
  scoringMethod: 'EXACT_MATCH';
  imageFileId?: string;
  correctOption?: string; // only practice or COMPLETED scored quiz: B, A,C,D, C,A,D,B
  explanation?: string;             // never supplied for active scored questions
}
export interface QuizAttempt {
  attemptId: string;
  units: string[];
  questionIds: string[];
  questionCount: number;
  answeredCount: number;
  committedCount: number;
  answers: Record<string,string>;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  startedAt?: string;
}
export interface ClinicalInsight {
  insightId: string;
  imageFileId: string;
  displayOrder: number;
  active: boolean;
  overrideDate: string;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
}
export interface QuizHistoryItem {
  attemptId: string;
  completedAt: string;
  total: number;
  correct: number;
  wrong: number;
  percentage: number;
}
export interface QuizMyProgress {
  completedTests: number;
  questionsAnswered: number;
  accuracy: number;
  recent: QuizHistoryItem[];
}
export interface QuizHomeData {
  units: Array<{name:string;available:number}>;
  total: number;
  imageCount: number;
  leaderboard: Array<{rank:number;name:string;answered:number;correct:number;accuracy:number}>;
  activeAttempt: QuizAttempt | null;
  myProgress: QuizMyProgress;
  clinicalInsight: ClinicalInsight | null;
}
export interface QuizResult {
  attemptId: string;
  correct: number;
  wrong: number;
  total: number;
  percentage: number;
  review: Array<{question:QuizQuestion;selectedOption:string;correct?:boolean}>;
  unitScores: Array<{unit:string;total:number;correct:number;wrong:number}>;
  formatScores?: Array<{responseFormat:string;total:number;correct:number;wrong:number}>;
}

// Stage 2 on-demand projections; no new routine question/attendance payloads.
export interface AiOriginalSnapshot { id:string; content:string[]; createdBy:string; createdAt:string }
export interface AiOriginalComparisonResult { original:AiOriginalSnapshot|null; current:AiOriginalSnapshot }
export interface CneQuestionAnalysisItem { questionId:string; question?:string; correctOption:string; responseFormat:'SINGLE_SELECT'|'MULTI_SELECT'; optionKeys:string[]; responses:number; correct:number; incorrect:number; correctPercentage:number; counts:Record<'A'|'B'|'C'|'D'|'E'|'F',number> }
export interface CneQuestionAnalysisResult { validSubmissions:number; excludedSubmissions:number; duplicateRows:number; conflictingIdentities:number; items:CneQuestionAnalysisItem[] }

export interface LearningCount {label:string;total:number;correct:number;wrong:number}
export interface QuizLearningAnalysis {validAttempts:number;excludedAttempts:number;answered:number;correct:number;units:LearningCount[];topics:LearningCount[];questions:LearningCount[];trend:LearningCount[];truncated:boolean;scannedAttempts:number}
export interface QuestionFeedbackDetail {
  fields: Record<string,string>; version: string; related: string[][];
  image: {mimeType:string;base64Data:string}|null; imageError: string;
}
export interface QuestionFeedbackCorrection {
  id:string; revisionId:string; reviewSaved:boolean; warning:string;
  fields:Record<string,string>; version:string; reviewedBy:string; reviewedAt:string;
}
export interface FeedbackList {headers:string[];rows:string[][];hasMore:boolean}
