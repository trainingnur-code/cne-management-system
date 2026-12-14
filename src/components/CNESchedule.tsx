import {LegacyPopup} from './common/LegacyPopup';
import { CneCreationRecovery } from './cne/CneCreationRecovery';
import { useDropdownMaster } from './cne/useDropdownMaster';
import { VirtualEmployeeList, EmployeeLabel, employeeKey } from './cne/VirtualEmployeeList';
import { WorkspacePage, WorkspaceOverlay, WorkspaceActivityLoading } from './common/WorkspacePage';
import { WorkspaceActivityBoundary } from './common/WorkspaceActivityBoundary';
import { responseRetrievedAt } from '../services/memoryCache';
import { CneButton, CneCard, CneEmptyState, CneInput, CneModalShell, CnePagination, CneSelect, CneSpinner, CneStatusBadge, CneTableShell, CneToolbar } from './common/CneUi';
import { CacheRefresh } from './common/CacheRefresh';
import React, { lazy, Suspense, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  User,
  Users,
  PlusCircle,
  X,
  Search,
  Loader2,
  Lock,
  CheckCircle,
  AlertTriangle,
  FileText,
  Edit3,
  RefreshCw,
  AlertCircle,
  Building2,
  GraduationCap,
  ChevronLeft,
  ChevronRight,
  ArrowLeft
} from 'lucide-react';
import { SessionUser, CNERecord, CNEActivityProgress, Employee, TeachingMode, KayakalpModule, CNEType, ApiResponse } from '../types';
import { ApiService } from '../services/api';
import { useToast } from './Toast';
import { ScheduleRow } from './cne/ScheduleRow';
import { ScheduleMobileCard } from './cne/ScheduleMobileCard';
import { CneDetailsModal } from './cne/CneDetailsModal';
import {
  formatResourcePersonsDisplay,
  isCneAuthorized,
  isUserAssignedResourcePerson,
  getUserAssignedAreas,
  formatCneDateTimeDisplay,
  calculateCneDuration,
  validateCneDuration,
  toDateTimeLocalString,
  parseToIsoDateString,
  getCneTypeLabel,
  CNE_TYPE_CONFIG,
  parseCneStartTimestamp
} from '../utils';
import { SmartCneTopicInput } from './cne/SmartCneTopicInput';
import { KayakalpModuleField } from './cne/KayakalpModuleField';
import { ConfirmDatePicker } from './cne/ConfirmDatePicker';
import { CneDateTimeFields } from './cne/CneDateTimeFields';
import { SearchInput } from './SearchInput';
import { WardMultiSelect, WardStaffCounts } from './cne/WardMultiSelect';
import { DropdownRetry } from './cne/DropdownRetry';
import { loadOfficersSingleFlight, getCachedOfficers } from '../services/officerLoader';
import { LoadingProgress } from './common/LoadingProgress';
import { FilterBarShell } from './common/FilterBarShell';
import { ResponsiveFilterToggle } from './common/ResponsiveFilterToggle';

const CNEReferenceModal = lazy(() => import('./cne/CNEReferenceModal').then((m) => ({ default: m.CNEReferenceModal })));
const CNEQuestionsModal = lazy(() => import('./cne/CNEQuestionsModal').then((m) => ({ default: m.CNEQuestionsModal })));
const CNEQRModal = lazy(() => import('./cne/CNEQRModal').then((m) => ({ default: m.CNEQRModal })));
const CNEParticipantsModal = lazy(() => import('./cne/CNEParticipantsModal').then((m) => ({ default: m.CNEParticipantsModal })));
const CNEFinalizeModal = lazy(() => import('./cne/CNEFinalizeModal').then((m) => ({ default: m.CNEFinalizeModal })));
const CNEPostTestModal = lazy(() => import('./cne/CNEPostTestModal').then((m) => ({ default: m.CNEPostTestModal })));
const WardLevelScheduleModal = lazy(() => import('./cne/WardLevelScheduleModal').then((m) => ({ default: m.WardLevelScheduleModal })));
const AddUnscheduledCneModal = lazy(() => import('./cne/AddUnscheduledCneModal').then((m) => ({ default: m.AddUnscheduledCneModal })));
const DeleteCneModal = lazy(() => import('./cne/DeleteCneModal').then((m) => ({ default: m.DeleteCneModal })));

interface CNEScheduleProps {
  user: SessionUser | null;
  initialCneId?: string | null;
  onBackToCalendar?: () => void;
}

const getCneStatus = (cne?: CNERecord | null) =>
  String(cne?.status || 'Scheduled').trim().toLowerCase();

const isCneCompleted = (cne?: CNERecord | null) => getCneStatus(cne) === 'completed';

const isCneCanceled = (cne?: CNERecord | null) => {
  const status = getCneStatus(cne);
  return status === 'canceled';
};

const isCneClosed = (cne?: CNERecord | null) => isCneCompleted(cne) || isCneCanceled(cne);

export const CNESchedule: React.FC<CNEScheduleProps> = ({
  user,
  initialCneId,
  onBackToCalendar
}) => {
  const [retrievedAt,setRetrievedAt]=useState<number|null>(null);
  const [classes, setClasses] = useState<CNERecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'Scheduled' | 'Completed' | 'Canceled' | 'ALL'>('Scheduled');
  const [loadError, setLoadError] = useState('');
  // Schedule records live ONLY in this component while the main list is visible.
  // No module-level cache, browser storage or filter-specific API calls.
  const [searchTerm, setSearchTerm] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Schedule Class Modal State
  const [isScheduleChoiceOpen, setIsScheduleChoiceOpen] = useState(false);
  const [isAddClassOpen, setIsAddClassOpen] = useState(false);
  const [isDeptScheduleOpen, setIsDeptScheduleOpen] = useState(false);
  const [isUnscheduledOpen, setIsUnscheduledOpen] = useState(false);
  const [newTopic, setNewTopic] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newWards, setNewWards] = useState<string[]>([]);
  const [newDate, setNewDate] = useState('');
  const [newToDate, setNewToDate] = useState('');
  const [scheduleFromDate, setScheduleFromDate] = useState('');
  const [scheduleFromTime, setScheduleFromTime] = useState('09:00');
  const [scheduleToDate, setScheduleToDate] = useState('');
  const [scheduleToTime, setScheduleToTime] = useState('10:30');
  const [newDuration, setNewDuration] = useState('00:00:00');
  const [selectedRpEmpIds, setSelectedRpEmpIds] = useState<string[]>([]);
  const [rpSearchQuery, setRpSearchQuery] = useState('');
  const [newExternalRpList, setNewExternalRpList] = useState<string[]>([]);
  const [newExternalRpInput, setNewExternalRpInput] = useState('');
  const [newMode, setNewMode] = useState('');
  const [newKayakalpName, setNewKayakalpName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [areasList, setAreasList] = useState<string[]>([]);
  const [isWardMasterLoading, setIsWardMasterLoading] = useState(false);
  const [wardMasterError, setWardMasterError] = useState('');
  const wardMasterRequestRef = useRef(0);
  const [officersList, setOfficersList] = useState<any[]>(() => getCachedOfficers() || []);
  const [isResourcePersonsLoading, setIsResourcePersonsLoading] = useState(false);
  const [resourcePersonsError, setResourcePersonsError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Part 2 Active Modals
  const [selectedDetailCne, setSelectedDetailCne] = useState<CNERecord | null>(null);
  const calendarRequestHandledRef = useRef<string | null>(null);
  // Calendar deep link opens Details directly; avoid fetching the unused list first.
  const [deepLinkPending, setDeepLinkPending] = useState(Boolean(initialCneId));
  const [activeReferenceCne, setActiveReferenceCne] = useState<CNERecord | null>(null);
  const [activeQuestionsCne, setActiveQuestionsCne] = useState<CNERecord | null>(null);
  const [activeQRCne, setActiveQRCne] = useState<CNERecord | null>(null);
  const [activeParticipantsCne, setActiveParticipantsCne] = useState<CNERecord | null>(null);
  const [activeFinalizeCne, setActiveFinalizeCne] = useState<CNERecord | null>(null);
  const [cancelTargetCne, setCancelTargetCne] = useState<CNERecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancellingCne, setIsCancellingCne] = useState(false);
  const [deleteTargetCne, setDeleteTargetCne] = useState<CNERecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('Schedule created by mistake');
  const [deleteConfirmId, setDeleteConfirmId] = useState('');
  const [isDeletingCne, setIsDeletingCne] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [activePostTest, setActivePostTest] = useState<{ cneId?: string; qrToken?: string } | null>(null);

  // CNE Activity Progress State
  const [activityProgress, setActivityProgress] = useState<CNEActivityProgress | null>(null);
  const [isActivityLoading, setIsActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);

  // Responsive display mode: render only desktop table OR mobile cards, never both
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(max-width: 767px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  // Edit CNE Modal State
  const [editingCne, setEditingCne] = useState<CNERecord | null>(null);
  const [editCneType, setEditCneType] = useState<CNEType>('CENTRAL');
  const [editTopic, setEditTopic] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editWards, setEditWards] = useState<string[]>([]);
  const [editWardChanged, setEditWardChanged] = useState(false);
  const [wardStaffCounts, setWardStaffCounts] = useState<WardStaffCounts>({});
  const [wardCountError, setWardCountError] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editToDate, setEditToDate] = useState('');
  const [editDuration, setEditDuration] = useState('01:30:00');
  const [editSelectedRpEmpIds, setEditSelectedRpEmpIds] = useState<string[]>([]);
  const [editRpSearchQuery, setEditRpSearchQuery] = useState('');
  const [editExternalRpList, setEditExternalRpList] = useState<string[]>([]);
  const [editExternalRpInput, setEditExternalRpInput] = useState('');
  const [editMode, setEditMode] = useState('');
  const [editKayakalpName, setEditKayakalpName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAdminRemarks, setEditAdminRemarks] = useState('');
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);
  const editSubmittingRef = useRef(false);

  const { success, error } = useToast();
  const isAdmin = user?.role === 'ADMIN';
  const isAreaIncharge = user?.role === 'AREA_INCHARGE';
  const canScheduleCne = isAdmin || isAreaIncharge;
  const canEditKayakalp = editCneType !== 'WARD_LEVEL' || (isAdmin && isCneCompleted(editingCne));

  // Both masters gate ward selection. Retry only failed members of the readiness group.
  const wardFailures=useRef({areas:false,counts:false}),wardPending=useRef(false);
  const loadWardMasters = useCallback(async (forceFresh = false) => {
    if(forceFresh&&wardPending.current)return;
    const requestId = ++wardMasterRequestRef.current;wardPending.current=true;
    setIsWardMasterLoading(true);if(!forceFresh)setWardMasterError('');
    const retrieveAreas=!forceFresh||wardFailures.current.areas;
    const retrieveCounts=!forceFresh||wardFailures.current.counts;
    try {
      const [areas,counts]=await Promise.allSettled([retrieveAreas?ApiService.getAreas(forceFresh):Promise.resolve(null),retrieveCounts?ApiService.getWardStaffCounts(forceFresh):Promise.resolve(null)]);
      if(requestId!==wardMasterRequestRef.current)return;
      const failures={...wardFailures.current};
      if(retrieveAreas){const res=areas.status==='fulfilled'?areas.value:null;failures.areas=!(res?.success&&Array.isArray(res.data));if(!failures.areas&&res?.data)setAreasList(Array.from(new Set(res.data.filter(a=>a.status==='ACTIVE').map(a=>String(a.name||'').trim()).filter(Boolean))));}
      if(retrieveCounts){const res: ApiResponse<WardStaffCounts> | null=counts.status==='fulfilled'?counts.value:null;failures.counts=!(res?.success&&res.data&&typeof res.data==='object');if(!failures.counts&&res?.data)setWardStaffCounts(Object.fromEntries<number | null>(Object.entries<number | null>(res.data).map(([name,count])=>[name.trim().toUpperCase(),count])));}
      wardFailures.current=failures;
      // Preserve the previously selected ward and staff-count data on a transient failure.
      setWardMasterError([failures.areas?'Could not load wards.':'',failures.counts?'Could not load ward staff counts.':''].filter(Boolean).join(' '));
      setWardCountError('');
    } finally {if(requestId===wardMasterRequestRef.current){wardPending.current=false;setIsWardMasterLoading(false);}}
  }, []);

  useEffect(() => {
    if (!canScheduleCne || !(isAddClassOpen || isDeptScheduleOpen || isUnscheduledOpen || editingCne)) return;
    void loadWardMasters();
    return () => { wardMasterRequestRef.current += 1;wardPending.current=false; };
  }, [canScheduleCne, isAddClassOpen, isDeptScheduleOpen, isUnscheduledOpen, editingCne?.cneId, user?.token, loadWardMasters]);

  // Load only while an authorized scheduling form is open; retry one master independently.
  const mastersEnabled=Boolean(canScheduleCne && (isAddClassOpen || isDeptScheduleOpen || isUnscheduledOpen || editingCne));
  const masterScope=JSON.stringify([user?.employeeId,user?.token,user?.role]);
  const masterTrigger=JSON.stringify([isAddClassOpen,isDeptScheduleOpen,isUnscheduledOpen,editingCne?.cneId]);
  const teachingMaster=useDropdownMaster<TeachingMode>(mastersEnabled,masterScope,ApiService.getTeachingModes.bind(ApiService),items=>[...items].sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'})),masterTrigger);
  const kayakalpMaster=useDropdownMaster<KayakalpModule>(mastersEnabled,masterScope,ApiService.getKayakalpModules.bind(ApiService),undefined,masterTrigger);
  const teachingModes=teachingMaster.items,kayakalpModules=kayakalpMaster.items;

  const dataRequestRef = useRef(0);
  const activityRequestRef = useRef(0);
  const selectedCneIdRef = useRef('');
  selectedCneIdRef.current = selectedDetailCne?.cneId || '';
  const sessionKey = `${user?.employeeId || ''}:${user?.role || ''}:${user?.token || ''}`;
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;
  const activeTeachingModeNames = useMemo(() =>
    teachingModes
      .filter((mode) => mode.status === 'ACTIVE')
      .map((mode) => mode.name.trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
    [teachingModes]
  );
  const editTeachingModeOptions = useMemo(() => {
    const current = String(editingCne?.modeOfTeaching || editMode || '').trim();
    const active = [...activeTeachingModeNames];
    const currentIsActive = active.some((name) => name.toLowerCase() === current.toLowerCase());
    if (current && !currentIsActive) {
      return [{ name: current, inactiveCurrent: true }, ...active.map((name) => ({ name, inactiveCurrent: false }))];
    }
    return active.map((name) => ({ name, inactiveCurrent: false }));
  }, [activeTeachingModeNames, editingCne?.modeOfTeaching, editMode]);
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const isFromComplete = Boolean(scheduleFromDate && scheduleFromTime);

  const isConcernedAreaIncharge = useCallback((cne: CNERecord) => {
    if (!user || !(user.role === 'AREA_INCHARGE')) return false;
    const targetArea = (cne.area || '').trim().toLowerCase();
    if (!targetArea) return false;
    return getUserAssignedAreas(user).some((area) => area.trim().toLowerCase() === targetArea);
  }, [user]);

  // Operational permissions: Admin, assigned Resource Person for this CNE,
  // or concerned Area Incharge for WARD_LEVEL CNEs only. Central CNE
  // grants no management authority from AREA_INCHARGE status alone.
  const canOperateCne = useCallback((cne: CNERecord) => {
    if (!user || !cne) return false;
    if (user.role === 'ADMIN') return true;
    if (cne.cneType === 'WARD_LEVEL' && isConcernedAreaIncharge(cne) && !isCneClosed(cne)) return true;
    if (cne.cneType !== 'CENTRAL' && cne.cneType !== 'WARD_LEVEL') return false;
    return isUserAssignedResourcePerson(user, [cne.resourcePersonEmpId, ...(cne.resourcePersonEmpIds || [])].filter(Boolean).join(','));
  }, [user, isConcernedAreaIncharge]);


  // Backward-compatible Post Test permission helper retained for the project's
  // security verification. This is OPERATIONAL authority only; lifecycle
  // actions (Edit / Cancel / Finalize) continue to use canManageLifecycle.
  // Closed CNEs are always blocked here.
  const canManageCneActions = useCallback((_sessionUser: SessionUser | null, cne: CNERecord) => {
    if (!_sessionUser || !cne) return false;
    return canOperateCne(cne) && !isCneClosed(cne);
  }, [canOperateCne]);

  // Edit / Cancel / Finalize lifecycle authority:
  // - Central CNE: Admin only.
  // - Ward-Level CNE: Admin + concerned Area/Ward Incharge.
  // - Assigned Resource Persons never receive lifecycle authority.
  const canManageLifecycle = useCallback((cne: CNERecord) => {
    if (!user) return false;
    if (user.role === 'ADMIN') return true;
    if ((cne.cneType || 'CENTRAL').trim().toUpperCase() !== 'WARD_LEVEL') return false;
    return isConcernedAreaIncharge(cne);
  }, [user, isConcernedAreaIncharge]);

  // All authenticated employees may view Scheduled, Completed and Canceled
  // programme listings. The server independently redacts management-only fields.
  const canViewScheduleRecord = useCallback((_cne: CNERecord) => Boolean(user?.employeeId), [user?.employeeId]);

  useEffect(() => {
    calendarRequestHandledRef.current = null;
    setClasses([]);setRetrievedAt(null);
    setStatusFilter('Scheduled');setSearchTerm('');setFromDateFilter('');setToDateFilter('');setShowAdvancedFilters(false);
    setAreasList([]);
    setWardStaffCounts({});
    setWardMasterError('');
    setResourcePersonsError('');
    setOfficersList(getCachedOfficers() || []);
    setSelectedDetailCne(null);
    setActiveReferenceCne(null);
    setActiveQuestionsCne(null);
    setActiveQRCne(null);
    setActiveParticipantsCne(null);
    setActiveFinalizeCne(null);
    setActivePostTest(null);
    setEditingCne(null);
    setCancelTargetCne(null);
    setIsAddClassOpen(false);
    setIsDeptScheduleOpen(false);
    setIsUnscheduledOpen(false);
    setIsScheduleChoiceOpen(false);
    if (!user?.employeeId) setLoading(false);
    return () => {
      dataRequestRef.current += 1;
      activityRequestRef.current += 1;
    };
  }, [sessionKey]);

  const fetchActivityProgress = useCallback((cneId: string, forceFresh = false) => {
    const requestId = ++activityRequestRef.current;
    const requestSession = sessionKeyRef.current;
    const isCurrent = () => requestId === activityRequestRef.current && requestSession === sessionKeyRef.current && cneId === selectedCneIdRef.current;
    const cached=!forceFresh?ApiService.peekSessionResponse<CNEActivityProgress>('getCNEActivityProgress',{cneId}):null;
    if(cached?.success&&cached.data){setActivityProgress(cached.data);setActivityError(null);setIsActivityLoading(false);return;}
    setIsActivityLoading(true);
    setActivityError(null);
    setActivityProgress(previous=>previous?.cneId===cneId?previous:null);

    ApiService.getCNEActivityProgress(cneId, forceFresh)
      .then((res) => {
        if (!isCurrent()) return;
        if (res && res.success && res.data) {
          setActivityProgress(res.data);
          setActivityError(null);
        } else {
          setActivityProgress(null);
          setActivityError(res?.message || 'Unable to load CNE progress');
        }
      })
      .catch((err: any) => {
        if (!isCurrent()) return;
        setActivityProgress(null);
        setActivityError(err?.message || 'Unable to load CNE progress');
      })
      .finally(() => {
        if (isCurrent()) setIsActivityLoading(false);
      });
  }, []);

  // Calendar deep links must work even when the target CNE is Completed/Canceled
  // or outside the selected history page. The backend checks authorization.
  useEffect(() => {
    const wantedId = String(initialCneId || '').trim();
    if (!wantedId || !user?.employeeId || calendarRequestHandledRef.current === wantedId) return;
    calendarRequestHandledRef.current = wantedId;
    setDeepLinkPending(true);
    const requestSession = sessionKey;
    let active = true;
    void ApiService.getCNEScheduleById(wantedId).then((result) => {
      if (!active || requestSession !== sessionKeyRef.current) return;
      if (!result.success || !result.data || !canViewScheduleRecord(result.data)) {
        error(result.message || 'This CNE is unavailable or you do not have permission to view it.');
      } else {
        setSelectedDetailCne(result.data);
      }
    }).catch(() => {
      if (active && requestSession === sessionKeyRef.current) error('Unable to open this CNE. Please try again.');
    }).finally(() => {
      if (active && requestSession === sessionKeyRef.current) setDeepLinkPending(false);
    });
    return () => { active = false; };
  }, [initialCneId, sessionKey, user?.employeeId, canViewScheduleRecord, error]);

  // Fetch real-time CNE Activity Progress whenever a CNE details modal is opened
  useEffect(() => {
    const selectedId = selectedDetailCne?.cneId;
    if (!selectedId) {
      setActivityProgress(null);
      setIsActivityLoading(false);
      setActivityError(null);
      return;
    }

    fetchActivityProgress(selectedId);
    return () => { activityRequestRef.current += 1; };
  }, [selectedDetailCne?.cneId, fetchActivityProgress]);

  // A CNE details/progress/material/action dialog is a separate working view.
  // Retain the parent list during activity navigation; cache policy determines refresh.
  const isScheduleMainPage = !(
    deepLinkPending || selectedDetailCne || activeReferenceCne || activeQuestionsCne || activeQRCne ||
    activeParticipantsCne || activeFinalizeCne || activePostTest || editingCne ||
    cancelTargetCne || deleteTargetCne || isAddClassOpen || isDeptScheduleOpen ||
    isUnscheduledOpen || isScheduleChoiceOpen
  );

  const loadData = async (forceFresh = false): Promise<CNERecord[] | undefined> => {
    const requestId = ++dataRequestRef.current;
    const requestSession = sessionKey;
    const isCurrent = () => requestId === dataRequestRef.current && requestSession === sessionKeyRef.current;
    const cached=!forceFresh?ApiService.peekSessionResponse<{records:CNERecord[];total:number}>('getCNEScheduleAll'):null;
    if(cached?.success&&cached.data){setClasses(cached.data.records);setRetrievedAt(responseRetrievedAt(cached));setLoadError('');setLoading(false);return cached.data.records;}
    setLoading(true);
    setLoadError('');

    try {
      // One complete, server-authorized list per visit. Search, status, dates and
      // pagination below never call Google Apps Script.
      const result = await ApiService.getCNEScheduleAll(forceFresh);
      if (!isCurrent()) return;
      if (!result.success || !result.data || !Array.isArray(result.data.records)) {
        throw new Error(result.message || 'Unable to load CNE Schedule.');
      }
      setClasses(result.data.records);setRetrievedAt(responseRetrievedAt(result));
      setLoadError('');
      return result.data.records;
    } catch (e: any) {
      if (isCurrent()) {
        setClasses([]);setRetrievedAt(null);
        setLoadError(e?.message || 'Unable to load CNE Schedule.');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  // This effect depends on the active view, NOT on status/search/date/page.
  // React navigation unmounts the component when another app page is selected.
  useEffect(() => {
    if (!user?.employeeId) return;
    if (!isScheduleMainPage) {
      dataRequestRef.current += 1; // Ignore any late response from the previous list.
      setLoading(false);
      return;
    }
    // Preserve the selected list page when returning from the CNE workspace.
    void loadData();
    return () => { dataRequestRef.current += 1; };
  }, [sessionKey, isScheduleMainPage]);

  // New CNEs must never silently select a Teaching Mode, including after masters refresh.
  // If a previously chosen mode becomes inactive, clear it and require a fresh choice.
  useEffect(() => {
    if (!teachingMaster.loading && !teachingMaster.error && teachingModes.length && newMode && !activeTeachingModeNames.some((name) => name.toLowerCase() === newMode.toLowerCase())) {
      setNewMode('');
    }
  }, [activeTeachingModeNames, newMode,teachingMaster.loading,teachingMaster.error,teachingModes.length]);

  const reloadResourcePersons = useCallback(async () => {
    if(isResourcePersonsLoading)return;
    setIsResourcePersonsLoading(true);
    try {
      const officers = await loadOfficersSingleFlight(true);

      setOfficersList(officers);setResourcePersonsError('');
    } catch (err: any) {
      setResourcePersonsError(err?.message || 'Resource Person list failed to load.');
    } finally {
      setIsResourcePersonsLoading(false);
    }
  }, [isResourcePersonsLoading]);

  useEffect(() => {
    if (!canScheduleCne || !(isAddClassOpen || editingCne) || officersList.length) return;
    let cancelled = false;
    setIsResourcePersonsLoading(true);
    setResourcePersonsError('');
    void loadOfficersSingleFlight()
      .then(officers => {
        if (cancelled) return;

        setOfficersList(officers);
      })
      .catch((err: any) => { if (!cancelled) setResourcePersonsError(err?.message || 'Resource Person list failed to load.'); })
      .finally(() => { if (!cancelled) setIsResourcePersonsLoading(false); });
    return () => { cancelled = true; };
  }, [canScheduleCne, isAddClassOpen, editingCne?.cneId, officersList.length, sessionKey]);

  const handleChildModalUpdated = async (targetCneId?: string, detailChanged=true, manualAttendance=false) => {
    const cneId = targetCneId || selectedDetailCne?.cneId;
    if (cneId && selectedCneIdRef.current === cneId) {
      // Immediately refresh activity progress so checks, readiness counter & progress bar update
      if(manualAttendance&&ApiService.peekSessionResponse<CNEActivityProgress>('getCNEActivityProgress',{cneId})?.success)fetchActivityProgress(cneId);
      else fetchActivityProgress(cneId, true);
    }
    // Detail stays fresh independently; never recreate the main-list dataset
    // while CNE Details, Progress, Material or other nested actions are open.
    if (!cneId||!detailChanged) return;
    try {
      const receipt=manualAttendance?ApiService.peekSessionResponse<CNERecord>('getCNEScheduleById',{cneId}):null;
      const response = receipt?.success&&receipt.data?receipt:await ApiService.getCNEScheduleById(cneId,true);
      if (response.success && response.data) {
        setSelectedDetailCne((current) => current && (current.cneId) === cneId ? response.data! : current);
      }
    } catch (err) {
      console.warn('Failed to refresh CNE modal after child update:', err);
    }
  };

  const handleAddExternalRp = () => {
    const val = newExternalRpInput.trim();
    if (!val) return;
    if (!newExternalRpList.includes(val)) {
      setNewExternalRpList((prev) => [...prev, val]);
    }
    setNewExternalRpInput('');
  };

  const handleRemoveExternalRp = (idx: number) => {
    setNewExternalRpList((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleRpSelection = (empId: string) => {
    setSelectedRpEmpIds((prev) =>
      prev.some(id=>employeeKey(id)===employeeKey(empId)) ? prev.filter((id) => employeeKey(id)!==employeeKey(empId)) : [...prev, empId]
    );
  };

  const filteredRpOfficers = officersList.filter((o) => {
    if (!rpSearchQuery.trim()) return true;
    const q = rpSearchQuery.trim().toLowerCase();
    return (
      String(o.name || '').toLowerCase().includes(q) ||
      String(o.employeeId || '').toLowerCase().includes(q) ||
      (o.designation || '').toLowerCase().includes(q)
    );
  });

  const syncNewDatesAndDuration = (fromDate: string, fromTime: string, toDate: string, toTime: string) => {
    const fullFrom = fromDate && fromTime ? `${fromDate}T${fromTime}` : '';
    const fullTo = toDate && toTime ? `${toDate}T${toTime}` : '';
    setNewDate(fullFrom);
    setNewToDate(fullTo);
    if (fullFrom && fullTo) {
      const dFrom = parseCneStartTimestamp(fullFrom);
      const dTo = parseCneStartTimestamp(fullTo);
      if (Number.isFinite(dFrom) && Number.isFinite(dTo) && dTo >= dFrom) {
        const autoDur = calculateCneDuration(fullFrom, fullTo);
        if (autoDur) setNewDuration(autoDur);
      }
    }
  };

  const handleConfirmFromDate = (val: string) => {
    setScheduleFromDate(val);
    let updatedToDate = scheduleToDate;
    let updatedToTime = scheduleToTime;

    // If To Date was already selected but is earlier than the new From Date, bump or sync to new From Date
    if (updatedToDate && updatedToDate < val) {
      updatedToDate = val;
      setScheduleToDate(val);
      if (updatedToTime < scheduleFromTime) {
        updatedToTime = scheduleFromTime;
        setScheduleToTime(scheduleFromTime);
      }
    } else if (updatedToDate === val && updatedToTime < scheduleFromTime) {
      updatedToTime = scheduleFromTime;
      setScheduleToTime(scheduleFromTime);
    }

    syncNewDatesAndDuration(val, scheduleFromTime, updatedToDate, updatedToTime);
  };

  const handleFromTimeChange = (val: string) => {
    setScheduleFromTime(val);
    let updatedToTime = scheduleToTime;

    // If scheduled on same day, To Time must not be earlier than From Time
    if (scheduleToDate === scheduleFromDate && updatedToTime && updatedToTime < val) {
      updatedToTime = val;
      setScheduleToTime(val);
    }

    syncNewDatesAndDuration(scheduleFromDate, val, scheduleToDate, updatedToTime);
  };

  const handleConfirmToDate = (val: string) => {
    setScheduleToDate(val);
    let updatedToTime = scheduleToTime;

    // If To Date equals From Date, ensure To Time is not earlier than From Time
    if (val === scheduleFromDate && updatedToTime && updatedToTime < scheduleFromTime) {
      updatedToTime = scheduleFromTime;
      setScheduleToTime(scheduleFromTime);
    }

    syncNewDatesAndDuration(scheduleFromDate, scheduleFromTime, val, updatedToTime);
  };

  const handleToTimeChange = (val: string) => {
    // If To Date equals From Date, prevent To Time earlier than From Time
    if (scheduleToDate === scheduleFromDate && scheduleFromTime && val && val < scheduleFromTime) {
      error(`To Time cannot be earlier than From Time (${scheduleFromTime}).`);
      setScheduleToTime(scheduleFromTime);
      syncNewDatesAndDuration(scheduleFromDate, scheduleFromTime, scheduleToDate, scheduleFromTime);
      return;
    }

    setScheduleToTime(val);
    syncNewDatesAndDuration(scheduleFromDate, scheduleFromTime, scheduleToDate, val);
  };

  const userAssignedAreas = getUserAssignedAreas(user);
  const activeAreaNames = useMemo(
    () => new Set(areasList.map((areaName) => String(areaName || '').trim().toUpperCase()).filter(Boolean)),
    [areasList]
  );
  const selectableAssignedAreas = useMemo(
    () => userAssignedAreas.filter((name) => activeAreaNames.has(String(name || '').trim().toUpperCase())),
    [userAssignedAreas, activeAreaNames]
  );

  const handleCreateCNE = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting) return;

    if (!newTopic.trim() || !newArea.trim() || !newWards.length || !newDate.trim()) {
      error('Please fill in all required fields (Topic, Area, From Date & Time).');
      return;
    }

    if (!activeAreaNames.has(newArea.trim().toUpperCase())) {
      error('This ward/area is currently inactive. Please select an active ward/area.');
      return;
    }

    if (!newMode.trim() || !activeTeachingModeNames.some((mode) => mode.toLowerCase() === newMode.trim().toLowerCase())) {
      error('Please select an active Teaching Mode.');
      return;
    }

    if (!newToDate.trim()) {
      error('To Date & Time is required.');
      return;
    }

    const dFrom = parseCneStartTimestamp(newDate);
    const dTo = parseCneStartTimestamp(newToDate);
    if (!Number.isFinite(dFrom) || !Number.isFinite(dTo)) {
      error('Please enter valid From Date & Time and To Date & Time.');
      return;
    }

    if (dTo < dFrom) {
      error('To Date & Time cannot be earlier than From Date & Time.');
      return;
    }

    if (newDate.slice(0, 10) < todayStr) {
      error('Scheduled From Date cannot be in the past. Please select today or a future date.');
      return;
    }

    const durVal = validateCneDuration(newDuration, newDate, newToDate);
    if (!durVal.isValid) {
      error(durVal.message);
      return;
    }

    if (selectedRpEmpIds.length === 0 && newExternalRpList.length === 0) {
      error('Please select at least one Resource Person (Internal or External).');
      return;
    }

    const rpNames = selectedRpEmpIds.map((id) => {
      const off = officerByEmployeeId.get(String(id || '').trim().toUpperCase());
      return off ? off.name : id;
    });
    if (newExternalRpList.length > 0) {
      rpNames.push(...newExternalRpList.map((n) => `${n} (External)`));
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      // The Schedule New CNE workflow MUST ALWAYS submit cneType: 'CENTRAL'
      const res = await ApiService.createCNE({
        topic: newTopic.trim(),
        area: newArea,
        participatingWards: newWards,
        cneType: 'CENTRAL',
        date: newDate,
        toDate: newToDate,
        duration: newDuration.trim(),
        resourcePersonEmpId: selectedRpEmpIds.join(', '),
        resourcePersonEmpIds: selectedRpEmpIds,
        resourcePersonName: rpNames.join(', '),
        externalResourcePersons: newExternalRpList,
        modeOfTeaching: newMode,
        kayakalpModule: newKayakalpName,
        description: newDescription.trim(),

        status: 'Scheduled'
      } as any);

      if (res.success) {
        success('Upcoming Central CNE workshop created and published successfully.', 'CNE Scheduled');
        setIsAddClassOpen(false);
        // Reset form
        setNewTopic('');
        setNewDescription('');
        setScheduleFromDate('');
        setScheduleFromTime('09:00');
        setScheduleToDate('');
        setScheduleToTime('10:30');
        setNewDate('');
        setNewToDate('');
        setNewDuration('00:00:00');
        setSelectedRpEmpIds([]);
        setRpSearchQuery('');
        setNewExternalRpList([]);
        setNewExternalRpInput('');
        setNewMode('');
        setNewKayakalpName('');
          } else {
        if (res.errorCode === 'AREA_INACTIVE') {
          error('This ward/area is currently inactive. Please select an active ward/area.');
        } else if (res.errorCode === 'TEACHING_MODE_INACTIVE') {
          error('The selected Teaching Mode is inactive. Please select an active Teaching Mode.');
        } else {
          error(res.message || 'Failed to schedule CNE.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error creating CNE.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleEditFromDateChange = (val: string) => {
    setEditDate(val);
    if (val && editToDate) {
      const dFrom = parseCneStartTimestamp(val);
      const dTo = parseCneStartTimestamp(editToDate);
      if (Number.isFinite(dFrom) && Number.isFinite(dTo) && dTo >= dFrom) {
        const autoDur = calculateCneDuration(val, editToDate);
        if (autoDur) setEditDuration(autoDur);
      }
    }
  };

  const handleEditToDateChange = (val: string) => {
    setEditToDate(val);
    if (editDate && val) {
      const dFrom = parseCneStartTimestamp(editDate);
      const dTo = parseCneStartTimestamp(val);
      if (Number.isFinite(dFrom) && Number.isFinite(dTo) && dTo >= dFrom) {
        const autoDur = calculateCneDuration(editDate, val);
        if (autoDur) setEditDuration(autoDur);
      }
    }
  };

  // Admin can correct any active CNE record, including Completed and Canceled.
  // Area Incharge edits only their Scheduled Ward-Level CNEs. Deleted records
  // are archived and are NOT part of this Edit CNE workflow.
  const canEditCneRecord = (cls: CNERecord) =>
    canManageLifecycle(cls) && (isAdmin || !isCneClosed(cls));

  const handleOpenEditModal = (cls: CNERecord) => {
    if (!canEditCneRecord(cls)) { error('This CNE cannot be edited.'); return; }
    setEditingCne(cls);
    setEditTopic(cls.topic || '');
    setEditArea(cls.area || '');
    setEditWards(cls.participatingWards?.length ? [...cls.participatingWards] : [cls.area].filter(Boolean));
    setEditWardChanged(false);
    setEditCneType((cls.cneType || 'CENTRAL') as CNEType);
    setEditDate(toDateTimeLocalString(cls.date));
    setEditToDate(toDateTimeLocalString(cls.toDate || cls.date));
    setEditDuration(cls.duration || '01:30:00');

    // Preserve all saved internal faculty selections, regardless of whether the
    // current Officers roster has finished loading or the selected IDs are below
    // the first 40 search results.
    const parsedRpIds = Array.from(new Set([
      ...(cls.resourcePersonEmpIds || []),
      ...String(cls.resourcePersonEmpId || '').split(/[,;\n]+/)
    ].map((id) => String(id).trim()).filter(Boolean)));
    setEditSelectedRpEmpIds(parsedRpIds);
    setEditRpSearchQuery('');
    setEditExternalRpList(cls.externalResourcePersons ? [...cls.externalResourcePersons] : []);
    setEditExternalRpInput('');
    setEditMode(cls.modeOfTeaching || '');
    setEditKayakalpName(cls.cneType === 'WARD_LEVEL' && !(isAdmin && isCneCompleted(cls)) ? '' : (cls.kayakalpModule || ''));
    setEditDescription(cls.description || '');
    setEditAdminRemarks(cls.adminRemarks || '');
  };

  const handleAddEditExternalRp = () => {
    const val = editExternalRpInput.trim();
    if (!val) return;
    if (!editExternalRpList.includes(val)) {
      setEditExternalRpList((prev) => [...prev, val]);
    }
    setEditExternalRpInput('');
  };

  const handleRemoveEditExternalRp = (idx: number) => {
    setEditExternalRpList((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleEditRpSelection = (empId: string) => {
    setEditSelectedRpEmpIds((prev) =>
      prev.some(id => id.toUpperCase() === empId.toUpperCase())
        ? prev.filter(id => id.toUpperCase() !== empId.toUpperCase())
        : [...prev, empId]
    );
  };

  const filteredEditRpOfficers = officersList.filter((o) => {
    if (!editRpSearchQuery.trim()) return true;
    const q = editRpSearchQuery.trim().toLowerCase();
    return (
      String(o.name || '').toLowerCase().includes(q) ||
      String(o.employeeId || '').toLowerCase().includes(q) ||
      String(o.designation || '').toLowerCase().includes(q)
    );
  }); // Preserve Officers sheet order, including selected rows.

  const handleUpdateClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCne || editSubmittingRef.current || isEditSubmitting) return;
    if (!canEditCneRecord(editingCne)) { error('This CNE cannot be edited.'); return; }

    if (!editWards.length || !editArea.trim() || !editWards.some(w => w.trim().toUpperCase() === editArea.trim().toUpperCase())) {
      error('Select at least one participating ward and an authorized Primary Ward.');
      return;
    }
    if (!editTopic.trim() || !editArea.trim() || !editDate.trim()) {
      error('Please fill in all required fields (Topic, Area, From Date & Time).');
      return;
    }
    const storedEditArea = String(editingCne.area || '').trim();
    const isEditAreaChanged = editArea.trim().toUpperCase() !== storedEditArea.toUpperCase();
    if (isEditAreaChanged && editArea.trim().toUpperCase() !== 'CNE CELL' && !activeAreaNames.has(editArea.trim().toUpperCase())) {
      error('This ward/area is currently inactive. Please select an active ward/area.');
      return;
    }
    if (!editToDate.trim()) {
      error('To Date & Time is required.');
      return;
    }

    const dFrom = parseCneStartTimestamp(editDate);
    const dTo = parseCneStartTimestamp(editToDate);
    if (!Number.isFinite(dFrom) || !Number.isFinite(dTo)) {
      error('Please enter valid From Date & Time and To Date & Time.');
      return;
    }
    if (dTo < dFrom) {
      error('To Date & Time cannot be earlier than From Date & Time.');
      return;
    }

    const durVal = validateCneDuration(editDuration, editDate, editToDate);
    if (!durVal.isValid) {
      error(durVal.message);
      return;
    }

    const originalTeachingMode = String(editingCne.modeOfTeaching || '').trim();
    const teachingModeChanged = editMode.trim().toLowerCase() !== originalTeachingMode.toLowerCase();
    if (teachingModeChanged && !activeTeachingModeNames.some((mode) => mode.toLowerCase() === editMode.trim().toLowerCase())) {
      error('The selected Teaching Mode is inactive. Please select an active Teaching Mode.');
      return;
    }

    if (editSelectedRpEmpIds.length === 0 && editExternalRpList.length === 0) {
      error('Please select at least one Resource Person (Internal or External).');
      return;
    }

    const rpNames = editSelectedRpEmpIds.map((id) => {
      const off = officerByEmployeeId.get(String(id || '').trim().toUpperCase());
      return off ? off.name : id;
    });
    if (editExternalRpList.length > 0) {
      rpNames.push(...editExternalRpList.map((n) => `${n} (External)`));
    }

    editSubmittingRef.current = true;
    setIsEditSubmitting(true);
    try {
      // NOTE: CNE ID is permanently immutable and cannot be changed or overwritten.
      const targetCneId = editingCne.cneId || '';
      const res = await ApiService.updateCNE(targetCneId, {
        topic: editTopic.trim(),
        area: editArea,
        ...(editWardChanged ? { participatingWards: editWards } : {}),
        cneType: editCneType,
        date: editDate,
        toDate: editToDate,
        duration: editDuration.trim(),
        resourcePersonEmpId: editSelectedRpEmpIds.join(', '),
        resourcePersonEmpIds: editSelectedRpEmpIds,
        resourcePersonName: rpNames.join(', '),
        externalResourcePersons: editExternalRpList,
        modeOfTeaching: editMode,
        kayakalpModule: canEditKayakalp ? editKayakalpName : '',
        description: editDescription.trim(),
        adminRemarks: editAdminRemarks.trim()
      } as any);

      if (res.success) {
        success('CNE details corrected successfully. Its ID, status and linked records are preserved.', 'CNE Updated');
        const updatedRecord: CNERecord = res.data?.record || {
          ...editingCne,
          cneId: targetCneId,
          topic: editTopic.trim(),
          area: editArea,
          ...(editWardChanged ? { participatingWards: [...editWards] } : {}),
          ...(typeof res.data?.totalAllottedStaff === 'number' ? { totalAllottedStaff: res.data.totalAllottedStaff, coverageAreasSnapshot: res.data.coverageAreasSnapshot } : {}),
          cneType: editCneType,
          date: editDate,
          toDate: editToDate,
          duration: editDuration.trim(),
          resourcePersonEmpId: editSelectedRpEmpIds.join(', '),
          resourcePersonName: rpNames.join(', '),
          externalResourcePersons: editExternalRpList,
          modeOfTeaching: editMode,
          kayakalpModule: canEditKayakalp ? editKayakalpName : '',
          description: editDescription.trim(),
          adminRemarks: editAdminRemarks.trim()
        };
        // Use committed record when returned; otherwise retain the established fallback.
            if (selectedDetailCne?.cneId === targetCneId) {
          setSelectedDetailCne(updatedRecord);
        }
        setEditingCne(null);
      } else {
        if (res.errorCode === 'AREA_INACTIVE') {
          error('This ward/area is currently inactive. Please select an active ward/area.');
        } else if (res.errorCode === 'TEACHING_MODE_INACTIVE') {
          error('The selected Teaching Mode is inactive. Please select an active Teaching Mode.');
        } else {
          error(res.message || 'Failed to update CNE workshop.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error updating CNE.');
    } finally {
      editSubmittingRef.current = false;
      setIsEditSubmitting(false);
    }
  };

  const officerByEmployeeId = useMemo(() => {
    const map = new Map<string, Employee>();
    officersList.forEach((officer) => {
      const id = String(officer.employeeId || '').trim().toUpperCase();
      if (id) {
        map.set(id, officer);
      }
    });
    return map;
  }, [officersList]);

  const getResourcePersonsDisplay = useCallback((cls: CNERecord) => {
    const internalNames = (cls.resourcePersonEmpId || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .map((id) => {
        const off = officerByEmployeeId.get(id.toUpperCase());
        return off ? `${off.name} (${id})` : id;
      });
    const externalNames = (cls.externalResourcePersons || []).map((p) => `${p} (Ext)`);
    const all = [...internalNames, ...externalNames];
    return all.length > 0 ? all.join(', ') : cls.resourcePersonName || 'TBD';
  }, [officerByEmployeeId]);

  const hasActiveFilters = Boolean(searchTerm.trim() || fromDateFilter || toDateFilter);

  const handleClearFilters = () => {
    setSearchTerm('');
    setFromDateFilter('');
    setToDateFilter('');
  };

  const centralFormValue=isAddClassOpen?JSON.stringify([newTopic,newArea,newWards,scheduleFromDate,scheduleFromTime,scheduleToDate,scheduleToTime,newDuration,selectedRpEmpIds,newExternalRpList,newExternalRpInput,newMode,newKayakalpName,newDescription]):'';
  const editFormValue=editingCne?JSON.stringify([editTopic,editArea,editWards,editCneType,editDate,editToDate,editDuration,editSelectedRpEmpIds,editExternalRpList,editExternalRpInput,editMode,editKayakalpName,editDescription,editAdminRemarks]):'';
  const centralBaseline=useRef<string|null>(null),editBaseline=useRef<string|null>(null);
  if(!isAddClassOpen)centralBaseline.current=null;else if(centralBaseline.current===null)centralBaseline.current=centralFormValue;
  if(!editingCne)editBaseline.current=null;else if(editBaseline.current===null)editBaseline.current=editFormValue;
  const cancelGate=useRef(false),deleteGate=useRef(false),reportGate=useRef(false);
  const handleCancelCne = async () => {
    if (!cancelTargetCne || isCancellingCne || cancelGate.current || deleteGate.current) return;
    if (!canManageLifecycle(cancelTargetCne) || isCneClosed(cancelTargetCne)) {
      error('You are not authorized to cancel this CNE.');
      return;
    }
    if (!cancelReason.trim()) {
      error('Please provide a reason for cancellation.');
      return;
    }

    cancelGate.current=true;setIsCancellingCne(true);
    try {
      const targetId = cancelTargetCne.cneId || '';
      const res = await ApiService.cancelCNE(targetId, cancelReason.trim());
      if (!res.success) {
        error(res.message || 'Failed to cancel CNE.');
        return;
      }
      success('CNE session marked as Canceled.');
      setCancelTargetCne(null);
      setCancelReason('');
      setSelectedDetailCne(null);
      } catch (e: any) {
      error(e?.message || 'Failed to cancel CNE.');
    } finally {
      cancelGate.current=false;setIsCancellingCne(false);
    }
  };

  const canDeleteCne = user?.role === 'ADMIN';

  const handleDeleteCne = async () => {
    if (!canDeleteCne) {
      error('Only administrators are authorized to delete CNEs.');
      return;
    }
    if (!deleteTargetCne || isDeletingCne || deleteGate.current || cancelGate.current) return;
    const targetId = deleteTargetCne.cneId || '';
    if (deleteConfirmId !== targetId) {
      error('Confirmation CNE ID does not match.');
      return;
    }
    if (!deleteReason.trim()) {
      error('Please provide a deletion reason.');
      return;
    }

    deleteGate.current=true;setIsDeletingCne(true);
    try {
      const res = await ApiService.deleteCNE(targetId, deleteReason.trim(), deleteConfirmId);
      if (!res.success) {
        error(res.message || 'Failed to delete CNE.');
        return;
      }
      success('CNE deleted from active schedule and archived successfully.');
      setDeleteTargetCne(null);
      setDeleteReason('Schedule created by mistake');
      setDeleteConfirmId('');
      setSelectedDetailCne(null);
      // Reflect the committed archive immediately, then reconcile with the
      // authoritative Schedule endpoint (forceFresh bypasses the read cache).
      setClasses(previous => previous.filter(row => row.cneId !== targetId));
      void loadData();
      } catch (e: any) {
      error(e?.message || 'Failed to delete CNE.');
    } finally {
      deleteGate.current=false;setIsDeletingCne(false);
    }
  };

  const handleDownloadSessionReport = async (cne: CNERecord) => {
    if (reportGate.current || isDownloadingReport || !isCneCompleted(cne) || !canOperateCne(cne)) return;
    reportGate.current=true;setIsDownloadingReport(true);
    try {
      const cneId = cne.cneId || '';
      const res = await ApiService.getCNEParticipants(cneId);
      if (!res.success || !res.data) {
        error(res.message || 'Unable to load participant data for the session report.');
        return;
      }
      const { generateCNESessionPdf } = await import('../services/pdfGenerator');
      generateCNESessionPdf(cne, res.data.participants || [], res.data.averageScore ?? null);
      success('CNE session report PDF generated successfully.');
    } catch (e: any) {
      error(e?.message || 'Failed to generate CNE session report.');
    } finally {
      reportGate.current=false;setIsDownloadingReport(false);
    }
  };

  // All authorized records have already been loaded by getCNEScheduleAll().
  // Match the former server-side status, inclusive date-overlap, search and
  // latest-start-date ordering BEFORE local pagination.
  const availableClasses = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    const selected = classes.map((record, index) => ({ record, index })).filter(({ record }) => {
      if (!canViewScheduleRecord(record)) return false;
      const status = getCneStatus(record);
      if (statusFilter !== 'ALL' && status !== statusFilter.toLowerCase() &&
          !(statusFilter === 'Canceled' && status === 'cancelled')) return false;
      const start = parseToIsoDateString(record.fromDate || record.date) || '';
      const end = parseToIsoDateString(record.toDate || record.fromDate || record.date) || start;
      if (fromDateFilter || toDateFilter) {
        if (!start && !end) return false;
        if (fromDateFilter && (end || start) < fromDateFilter) return false;
        if (toDateFilter && (start || end) > toDateFilter) return false;
      }
      if (!needle) return true;
      const searchable = [record.cneId, record.topic,
        record.area, record.resourcePersonEmpId, record.resourcePersonName,
        ...(record.externalResourcePersons || []), record.modeOfTeaching,
        record.description, record.staffEmpId, ...(record.staffEmpIds || []), ...(record.staffNames || []),
        record.proposedByEmpId, record.proposedByName, record.adminRemarks,
        record.remarks, record.cneType].map(value => String(value || '')).join(' ').toLowerCase();
      return searchable.includes(needle);
    });
    selected.sort((a, b) => {
      const aDate = parseToIsoDateString(a.record.fromDate || a.record.date) || '';
      const bDate = parseToIsoDateString(b.record.fromDate || b.record.date) || '';
      return bDate.localeCompare(aDate) || b.index - a.index;
    });
    return selected.map(({ record }) => record);
  }, [classes, canViewScheduleRecord, statusFilter, searchTerm, fromDateFilter, toDateFilter]);

  // Schedule Table Pagination: default 25 records per page, configurable
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Reset to page 1 whenever search or date filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, searchTerm, fromDateFilter, toDateFilter]);

  const totalPages = Math.max(1, Math.ceil(availableClasses.length / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedClasses = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return availableClasses.slice(start, start + pageSize);
  }, [availableClasses, safeCurrentPage, pageSize]);

  return (
    <div className="cne-schedule-page space-y-3 pb-5 sm:space-y-4">
      {onBackToCalendar && (
        <CneButton type="button" onClick={onBackToCalendar}
          className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50">
          <ArrowLeft className="w-4 h-4" /> Back to Calendar
        </CneButton>
      )}
      {/* Scheduled is the default view; all authorized statuses are filtered locally. */}
      {/* Desktop: Status | From | To | Compact Search | Spacer | Schedule CNE.
          Smaller viewports wrap naturally without introducing a separate filter panel. */}
      <FilterBarShell title="CNE Schedule" subtitle="Browse and filter programmes" icon={<Calendar className="h-3.5 w-3.5"/>} actions={<CacheRefresh retrievedAt={retrievedAt} busy={loading} onRefresh={()=>void loadData(true)}/>} >


        <CneToolbar className="flex flex-wrap items-center gap-2 lg:gap-3">
          <div className="w-full min-w-0 sm:w-auto lg:shrink-0">
            <div className="cne-schedule-status flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1" role="group" aria-label="Filter CNEs by status">
              <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
                {(['Scheduled', 'Completed', 'Canceled', 'ALL'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    aria-pressed={statusFilter === status}
                    className={`min-w-0 whitespace-nowrap min-h-10 rounded-lg px-1 py-2 text-[11px] font-semibold sm:text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 ${statusFilter === status
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'bg-transparent text-slate-700 hover:bg-white hover:text-teal-800'}`}
                  >
                    {status === 'ALL' ? 'All' : status}
                  </button>
                ))}
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  id="btn-clear-filters"
                  onClick={handleClearFilters}
                  title="Clear search and dates"
                  aria-label="Clear search and dates"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {!showAdvancedFilters && hasActiveFilters && <span className="max-w-full text-xs font-medium text-teal-900 md:hidden" role="status">Search/date filters active</span>}
          <ResponsiveFilterToggle
            expanded={showAdvancedFilters}
            onToggle={() => setShowAdvancedFilters(value => !value)}
            activeCount={Number(Boolean(searchTerm.trim()))+Number(Boolean(fromDateFilter))+Number(Boolean(toDateFilter))}
            controlsId="schedule-secondary-filters"
          />
          <div id="schedule-secondary-filters" className={`${showAdvancedFilters ? 'flex' : 'hidden'} w-full min-w-0 flex-col gap-2.5 md:contents`}>
          <div className="min-w-[120px] flex-1 sm:w-[145px] sm:flex-none xl:min-w-[120px] xl:w-[145px] xl:shrink">
            <ConfirmDatePicker
              id="filter-from-date"
              value={fromDateFilter}
              onChange={setFromDateFilter}
              placeholder="From Date..."
              inlineLabel="From:"
              compact
            />
          </div>
          <div className="min-w-[120px] flex-1 sm:w-[145px] sm:flex-none xl:min-w-[120px] xl:w-[145px] xl:shrink">
            <ConfirmDatePicker
              id="filter-to-date"
              value={toDateFilter}
              onChange={setToDateFilter}
              minDate={fromDateFilter}
              placeholder="To Date..."
              inlineLabel="To:"
              compact
            />
          </div>

          <div className="w-full min-w-0 sm:w-[210px] xl:w-[190px] xl:min-w-[145px] xl:shrink">
            <SearchInput
              id="filter-search"
              placeholder="Search CNE..."
              value={searchTerm}
              onChange={setSearchTerm}
            />
          </div>

          </div>

          {canScheduleCne && (
            <>
              <div className="hidden lg:block lg:min-w-4 lg:flex-1" aria-hidden="true" />
              <CneButton
                id="btn-schedule-cne"
                type="button"
                onClick={() => {
                  if (isAdmin) {
                    setIsScheduleChoiceOpen(true);
                  } else {
                    setIsDeptScheduleOpen(true);
                  }
                }}
                className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-purple-700 px-3.5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-purple-800 sm:w-auto"
              >
                <PlusCircle className="h-4 w-4 text-purple-100" aria-hidden="true" />
                <span>Schedule CNE</span>
              </CneButton>
            </>
          )}
        </CneToolbar>
      </FilterBarShell>

      {/* Main Content Area */}
      <div className="space-y-4">
        {loading && classes.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <LoadingProgress label="Loading CNE Schedule" />
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <CneButton type="button" onClick={() => void loadData(true)} disabled={loading} className="rounded-lg bg-red-700 px-4 py-2 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5" /> Retry</CneButton>
          </div>
        ) : availableClasses.length === 0 ? (
          <CneEmptyState className="cne-empty-state rounded-2xl border border-teal-100 bg-white px-4 py-6 text-center shadow-sm sm:py-7">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-teal-50 ring-1 ring-teal-100">
              <Calendar className="h-5 w-5 text-teal-700" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {hasActiveFilters ? 'No matching CNE programmes' : statusFilter === 'Scheduled' ? 'No upcoming CNE sessions' : `No ${statusFilter === 'ALL' ? '' : statusFilter.toLowerCase() + ' '}CNEs available`}
            </h3>
            <p className="mx-auto mt-1.5 max-w-xl text-[13px] text-slate-600">
              {hasActiveFilters
                ? 'Try changing the search or date range to find more programmes.'
                : statusFilter === 'Scheduled' ? 'There are no scheduled programmes at the moment. Review completed sessions or create a new CNE.' : 'Choose another status to review the available CNE records.'}
            </p>
            <CneToolbar className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters && <CneButton type="button" onClick={handleClearFilters}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <X className="h-3.5 w-3.5" /> Clear search / dates
              </CneButton>}
              {statusFilter !== 'Completed' && <CneButton type="button" onClick={() => setStatusFilter('Completed')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 text-xs font-semibold text-teal-800 hover:bg-teal-100">
                View Completed
              </CneButton>}
              {canScheduleCne && <CneButton type="button" onClick={() => isAdmin ? setIsScheduleChoiceOpen(true) : setIsDeptScheduleOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-purple-700 px-3.5 text-xs font-semibold text-white hover:bg-purple-800">
                <PlusCircle className="h-3.5 w-3.5" /> Schedule CNE
              </CneButton>}
            </CneToolbar>
          </CneEmptyState>
        ) : (
          <CneCard className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden 2xl:overflow-visible">
            {isMobile ? (
              /* Mobile CNE Cards Layout */
              <div className="cne-mobile-schedule-list p-2.5 space-y-2.5">
                {paginatedClasses.map((cls, idx) => {
                  const rpDisplay = formatResourcePersonsDisplay({
                    resourcePersonEmpId: cls.resourcePersonEmpId,
                    resourcePersonName: cls.resourcePersonName,
                    externalResourcePersons: cls.externalResourcePersons,
                    officers: officerByEmployeeId
                  });

                  return (
                    <ScheduleMobileCard
                      key={cls.cneId ? `mobile-${cls.cneId}-${idx}` : `mobile-cne-${idx}`}
                      cne={cls}
                      user={user}
                      isAreaIncharge={isAreaIncharge}
                      rpDisplay={rpDisplay}
                      onOpenDetails={setSelectedDetailCne}
                    />
                  );
                })}
              </div>
            ) : (
              /* Desktop Schedule Table */
              <CneTableShell className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain cne-page-scroll-table" role="region" aria-label="CNE schedule records" tabIndex={0}>
                <table className="w-full min-w-[860px] text-left border-collapse">
                  <caption className="sr-only">CNE schedule records. Scroll to review all rows and columns.</caption>
                  <thead>
                    <tr className="bg-teal-50 border-b border-teal-200 text-[12px] font-bold text-slate-700 uppercase tracking-wide">
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 whitespace-nowrap">Type of CNE</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 min-w-[200px]">Topic</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 whitespace-nowrap">Area/Ward</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 min-w-[180px]">Resource Person</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 whitespace-nowrap">Participants</th>
                      <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {paginatedClasses.map((cls, idx) => {
                      const rpDisplay = formatResourcePersonsDisplay({
                        resourcePersonEmpId: cls.resourcePersonEmpId,
                        resourcePersonName: cls.resourcePersonName,
                        externalResourcePersons: cls.externalResourcePersons,
                        officers: officerByEmployeeId
                      });

                      return (
                        <ScheduleRow
                          key={cls.cneId ? `${cls.cneId}-${idx}` : `cne-class-${idx}`}
                          cls={cls}
                          idx={idx}
                          user={user}
                          isAreaIncharge={isAreaIncharge}
                          rpDisplay={rpDisplay}
                          onSelect={setSelectedDetailCne}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </CneTableShell>
            )}

            {/* Schedule Table Pagination Controls */}
            {availableClasses.length > 0 && (
              <CnePagination className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-3">
                  <div className="font-medium">
                    Showing <span className="font-bold text-slate-900">{(safeCurrentPage - 1) * pageSize + 1}</span> to{' '}
                    <span className="font-bold text-slate-900">{Math.min(safeCurrentPage * pageSize, availableClasses.length)}</span> of{' '}
                    <span className="font-bold text-slate-900">{availableClasses.length}</span> sessions
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <span>•</span>
                    <label htmlFor="schedule-page-size" className="text-slate-600 font-medium">Per page:</label>
                    <CneSelect
                      id="schedule-page-size"
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="px-2 py-1 bg-white border border-slate-300 rounded-md text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-1 focus:ring-teal-500"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </CneSelect>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-500 mr-2">
                    Page <strong className="text-slate-900">{safeCurrentPage}</strong> of <strong className="text-slate-900">{totalPages}</strong>
                  </span>
                  <CneButton
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safeCurrentPage <= 1}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium cursor-pointer"
                    title="Previous page"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </CneButton>
                  <CneButton
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage >= totalPages}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium cursor-pointer"
                    title="Next page"
                    aria-label="Next page"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </CneButton>
                </div>
              </CnePagination>
            )}
          </CneCard>
        )}
      </div>

      {/* Modal: Admin Schedule Class */}
      {isAddClassOpen && (
        <WorkspacePage title={'Schedule CNE'} onBack={() => setIsAddClassOpen(false)} busy={isSubmitting} dirty={centralBaseline.current!==centralFormValue}>
    <div className="cne-workspace-surface fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <CneModalShell className="cne-workspace-frame cne-modal-frame bg-white rounded-2xl w-[calc(100vw-1rem)] max-w-[1160px] max-h-[calc(100dvh-1rem)] sm:w-[94vw] sm:max-h-[88dvh] flex flex-col shadow-2xl border border-slate-200 relative overflow-hidden">
            {/* Header */}
            <div className="px-3 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Schedule Central CNE
                  </h3>
                  <p className="text-xs text-slate-500">
                    Publish training session to the institutional CNE Schedule
                  </p>
                </div>
              </div>

              
            </div>

            <form onSubmit={handleCreateCNE} className="flex flex-col flex-1 overflow-hidden">
              <div className="cne-workspace-body p-6 overflow-y-auto flex-1 space-y-4 text-xs">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {/* Column 1: Classification & Topic */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-purple-900 border-b border-purple-100 pb-2 flex items-center gap-1.5">
                      <span>1. Category & Curriculum</span>
                    </h4>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Topic / Skills Training Subject *
                      </label>
                      <SmartCneTopicInput required value={newTopic} onChange={setNewTopic} placeholder="e.g. Pediatric Advanced Life Support & Defibrillator Handling" className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-purple-500 focus:outline-none" />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Clinical Ward / Area *
                      </label>
                      <WardMultiSelect
                        availableWards={areasList}
                        eligiblePrimaryWards={areasList}
                        selected={newWards}
                        primaryWard={newArea}
                        staffCounts={wardStaffCounts}
                        staffCountError={wardMasterError || wardCountError}
                        isLoading={isWardMasterLoading}
                        loadError={wardMasterError}
                        onRetry={() => { void loadWardMasters(true); }}
                        onChange={(wards, primary) => { setNewWards(wards); setNewArea(primary); }}
                        allowSelectAll={isAdmin}
                        disabled={isSubmitting}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Mode of Teaching <span className="text-red-600">*</span> <DropdownRetry error={teachingMaster.error} loading={teachingMaster.loading} onRetry={teachingMaster.retry} label="Teaching modes"/>
                      </label>
                      <CneSelect
                        required
                        value={newMode}
                        onChange={(e) => setNewMode(e.target.value)}
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-purple-500 focus:outline-none"
                      >
                        <option value="" disabled>
                          {activeTeachingModeNames.length === 0 ? 'No active Teaching Modes available' : '— Select Teaching Mode —'}
                        </option>
                        {activeTeachingModeNames.map((mode) => (
                          <option key={`central-teaching-mode-${mode}`} value={mode}>{mode}</option>
                        ))}
                      </CneSelect>
                    </div>

                    <KayakalpModuleField id="central-kayakalp" modules={kayakalpModules} error={kayakalpMaster.error} loading={kayakalpMaster.loading} onRetry={kayakalpMaster.retry}
                      value={newKayakalpName} onChange={setNewKayakalpName}
                      disabled={isSubmitting} />

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Description / Prerequisites
                      </label>
                      <textarea
                        rows={3}
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                        placeholder="Outline syllabus, target audience, or lab preparations..."
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-purple-500 focus:outline-none"
                      />
                    </div>
                  </CneCard>

                  {/* Column 2: Date, Time & Logistics */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900 border-b border-indigo-100 pb-2 flex items-center gap-1.5">
                      <span>2. Date & Schedule</span>
                    </h4>

                    <CneDateTimeFields
                      idPrefix="central-cne"
                      fromDate={scheduleFromDate}
                      fromTime={scheduleFromTime}
                      toDate={scheduleToDate}
                      toTime={scheduleToTime}
                      minDate={todayStr}
                onChange={({  fromDate,  fromTime,  toDate,  toTime,  fullFrom,  fullTo,  calculatedDuration}) => {
                  setScheduleFromDate(fromDate);
                  setScheduleFromTime(fromTime);
                  setScheduleToDate(toDate);
                  setScheduleToTime(toTime);

                // Keep submission values synchronized with visible date/time fields.
                setNewDate(fullFrom);
                setNewToDate(fullTo);

                setNewDuration(calculatedDuration || '00:00:00');
              }}
                    />

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                          Duration (HH:MM:SS) *
                        </label>
                        <span className="text-[10px] text-indigo-600 font-semibold">Auto-calculated • Editable</span>
                      </div>
                      <CneInput
                        type="text"
                        required
                        value={newDuration}
                        onChange={(e) => setNewDuration(e.target.value)}
                        placeholder="00:00:00"
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Calculated within 08:00 AM–05:00 PM each day (up to 9 hours/day); overnight time excluded. Format: HH:MM:SS
                      </p>
                    </div>
                  </CneCard>

                  {/* Column 3: Resource Persons Multi-Select */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200 flex flex-col">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-teal-900 border-b border-teal-100 pb-2 flex items-center justify-between">
                      <span>3. Resource Persons <span className="text-red-600">*</span></span>
                      <span className="text-[10px] text-slate-500 font-semibold lowercase">
                        {selectedRpEmpIds.length} selected
                      </span>
                    </h4>

                    {/* Internal Resource Persons Multi-Select */}
                    <div className="space-y-2 flex-1 flex flex-col">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                          <span>Internal Faculty</span>
                          <DropdownRetry error={resourcePersonsError} loading={isResourcePersonsLoading} onRetry={() => { void reloadResourcePersons(); }} label="Resource Persons" />
                        </label>
                      </div>

                      {/* Selected RP Tags */}
                      {selectedRpEmpIds.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1 bg-white rounded-lg border border-slate-200">
                          {selectedRpEmpIds.map((empId, idx) => {
                            const officer = officerByEmployeeId.get(String(empId || '').trim().toUpperCase());
                            return (
                              <span
                                key={`sel-rp-${empId}-${idx}`}
                                className="inline-flex items-center gap-1 text-[11px] font-medium bg-emerald-50 text-emerald-900 px-2 py-0.5 rounded-md border border-emerald-200"
                              >
                                <span>{empId} - {officer ? officer.name : ''}</span>
                                <button
                                  type="button"
                                  onClick={() => toggleRpSelection(empId)}
                                  className="hover:text-rose-600 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* Search input for officers */}
                      <div className="relative">
                        <CneInput
                          type="text"
                          placeholder={isResourcePersonsLoading ? "Loading Resource Persons..." : "Filter officers by name or ID..."}
                          disabled={isResourcePersonsLoading}
                          value={rpSearchQuery}
                          onChange={(e) => setRpSearchQuery(e.target.value)}
                          className="w-full p-2 pr-8 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                        />

                      </div>

                      {/* Officers Dropdown / Selection List */}
                      <div className="min-w-0 border border-slate-200 rounded-lg bg-white flex-1">
                        {isResourcePersonsLoading ? (
                          <div className="p-3 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                            <CneSpinner className="w-3.5 h-3.5 text-teal-600 animate-spin" />
                            <span>Loading Resource Persons...</span>
                          </div>
                        ) : resourcePersonsError && officersList.length===0 ? (
                          <span className="p-2 text-xs text-slate-500">Internal faculty unavailable; external entry remains available.</span>
                        ) : filteredRpOfficers.length === 0 ? (
                          <div className="p-2 text-center text-xs text-slate-400">No officers found</div>
                        ) : (
                          <VirtualEmployeeList selectedCount={selectedRpEmpIds.length} items={filteredRpOfficers} query={rpSearchQuery} renderRow={(officer, idx) => {
                            const isSelected = selectedRpEmpIds.some(id=>employeeKey(id)===employeeKey(officer.employeeId));
                            return (
                              <label
                                key={`rp-off-${officer.employeeId || idx}-${idx}`}
                                className={`flex items-center gap-2 p-1.5 text-xs cursor-pointer transition-colors ${
                                  isSelected ? 'bg-emerald-50 text-emerald-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <input type="checkbox" checked={isSelected}
                                  onChange={() => toggleRpSelection(officer.employeeId)}
                                  className="rounded accent-emerald-600" />
                                <EmployeeLabel employee={officer}/>
                              </label>
                            );
                          }}/>
                        )}
                      </div>
                    </div>

                    {/* External Resource Persons */}
                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                          External Resource Persons
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <CneInput
                          type="text"
                          placeholder="e.g. Dr. A. Sen (Visiting Faculty)..."
                          value={newExternalRpInput}
                          onChange={(e) => setNewExternalRpInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddExternalRp();
                            }
                          }}
                          className="flex-1 p-2 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                        <CneButton
                          type="button"
                          onClick={handleAddExternalRp}
                          className="px-3 py-1.5 bg-purple-100 hover:bg-purple-200 text-purple-900 font-semibold rounded-lg text-xs cursor-pointer"
                        >
                          + Add
                        </CneButton>
                      </div>
                      {newExternalRpList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {newExternalRpList.map((rp, idx) => (
                            <span
                              key={`new-ext-rp-${rp}-${idx}`}
                              className="inline-flex items-center gap-1 text-[11px] font-medium bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200"
                            >
                              <span>{rp} (External)</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveExternalRp(idx)}
                                className="hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </CneCard>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="cne-workspace-actions px-6 py-3.5 border-t border-slate-200 flex flex-wrap gap-2 items-center justify-end bg-slate-50/70 shrink-0">
                <CneCreationRecovery retrospective={false} busy={isSubmitting} onBusy={v=>{submittingRef.current=v;setIsSubmitting(v);}} onError={error} onRecovered={()=>{success('Original CNE confirmed; no duplicate created.');setIsAddClassOpen(false);setNewTopic('');setNewDescription('');setScheduleFromDate('');setScheduleFromTime('09:00');setScheduleToDate('');setScheduleToTime('10:30');setNewDate('');setNewToDate('');setNewDuration('00:00:00');setSelectedRpEmpIds([]);setRpSearchQuery('');setNewExternalRpList([]);setNewExternalRpInput('');setNewMode('');setNewKayakalpName('');void loadData();}}/>
                <CneButton
                  type="submit"
                  disabled={isSubmitting}
                  className="flex items-center gap-1.5 px-5 py-2 bg-slate-900 text-white rounded-xl font-bold text-xs hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors shadow-xs"
                >
                  {isSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      <span>Publishing Schedule...</span>
                    </>
                  ) : (
                    <span>Publish Schedule</span>
                  )}
                </CneButton>
              </div>
            </form>
          </CneModalShell>
        </div>
    </WorkspacePage>
      )}

      {/* Part 2 Modals */}
      {/* Modal: CNE Details & Actions (Extracted to CneDetailsModal & ProgressPanel) */}
      {selectedDetailCne && (
        <CneDetailsModal
          cne={selectedDetailCne}
          user={user}
          officerByEmployeeId={officerByEmployeeId}
          activityProgress={activityProgress}
          isActivityLoading={isActivityLoading}
          activityError={activityError}
          isDownloadingReport={isDownloadingReport}
          actionBusy={isCancellingCne || isDeletingCne || !!cancelTargetCne || !!deleteTargetCne}
          canOperate={canOperateCne(selectedDetailCne)}
          canLifecycle={canManageLifecycle(selectedDetailCne)}
          canManagePostTest={canManageCneActions(user, selectedDetailCne)}
          canDeleteCne={canDeleteCne}
          disabled={!canManageCneActions(user, selectedDetailCne)}
          onClose={() => {setSelectedDetailCne(null);onBackToCalendar?.();}}
          onBackToCalendar={onBackToCalendar}
          onDownloadSessionReport={handleDownloadSessionReport}
          onEdit={handleOpenEditModal}
          onCancel={(cne) => {
            setCancelTargetCne(cne);
            setCancelReason('');
          }}
          onDelete={(cne) => {
            setDeleteTargetCne(cne);
            setDeleteReason('Schedule created by mistake');
            setDeleteConfirmId('');
          }}
          onRetryProgress={() => {
            if (selectedDetailCne?.cneId) {
              fetchActivityProgress(selectedDetailCne.cneId, true);
            }
          }}
          onOpenMaterial={(cne) => setActiveReferenceCne(cne)}
          onOpenQuestions={(cne) => setActiveQuestionsCne(cne)}
          onOpenQR={(cne) => setActiveQRCne(cne)}
          onOpenPostTest={(cne) => setActivePostTest({ cneId: cne.cneId })}
          onOpenParticipants={(cne) => setActiveParticipantsCne(cne)}
          onOpenFinalize={(cne) => setActiveFinalizeCne(cne)}
        />
      )}

      {/* Modal: Edit CNE (Wide Horizontal Layout) */}
      {editingCne && (
        <WorkspacePage title={'Edit CNE'} onBack={() => setEditingCne(null)} busy={isEditSubmitting} dirty={editBaseline.current!==editFormValue}>
    <div className="cne-workspace-surface fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <CneModalShell className="cne-workspace-frame cne-modal-frame bg-white rounded-2xl w-[calc(100vw-1rem)] max-w-[1160px] max-h-[calc(100dvh-1rem)] sm:w-[94vw] sm:max-h-[88dvh] flex flex-col shadow-2xl border border-slate-200 relative overflow-hidden">
            {/* Header */}
            <div className="px-3 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      Edit CNE Workshop
                    </h3>
                    <span className="font-mono text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                      <Lock className="w-3 h-3 text-amber-700" />
                      <span>CNE ID: {editingCne.cneId} (Immutable)</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {isAdmin
                      ? 'Admin may correct all seven types and wards, including Completed/Canceled records. CNE ID, lifecycle status, participants, materials and saved results are preserved.'
                      : 'Edit your Scheduled Ward-Level CNE. CNE ID and category cannot be changed.'}
                  </p>
                </div>
              </div>

              
            </div>

            <form onSubmit={handleUpdateClassSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="cne-workspace-body p-6 overflow-y-auto flex-1 space-y-4 text-xs">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {/* Column 1: Classification & Topic */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900 border-b border-amber-100 pb-2 flex items-center gap-1.5">
                      <span>1. Topic & Department</span>
                    </h4>

                    {/* Unified seven-type Edit CNE: Admin is the only role authorized to reclassify. */}
                    <div>
                      <label htmlFor="edit-cne-type" className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        CNE Category / Type {isAdmin && <span className="text-teal-700">· Admin editable</span>}
                      </label>
                      {isAdmin ? (
                        <CneSelect id="edit-cne-type" value={editCneType} onChange={e => setEditCneType(e.target.value as CNEType)}
                          disabled={isEditSubmitting} className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-teal-500">
                          {(Object.keys(CNE_TYPE_CONFIG) as CNEType[]).map(type => (
                            <option key={type} value={type}>{CNE_TYPE_CONFIG[type].label}</option>
                          ))}
                        </CneSelect>
                      ) : (
                        <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-800">
                          {getCneTypeLabel(editCneType)} (Read-only)
                        </div>
                      )}
                      {isAdmin && editCneType !== editingCne.cneType && (
                        <p className="mt-1 text-[11px] text-amber-800">Only the Type field will change. Existing CNE ID, status, attendees, materials and calculated outcomes will remain unchanged.</p>
                      )}
                      {isAdmin && !['CENTRAL', 'WARD_LEVEL'].includes(editCneType) && getCneStatus(editingCne) === 'scheduled' && (
                        <p className="mt-1 text-[11px] text-amber-800">This type is normally retrospective, but the existing Scheduled status will be preserved.</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Topic Title *
                      </label>
                      <SmartCneTopicInput required value={editTopic} onChange={setEditTopic} placeholder="e.g., Advanced Ventilator Nursing Protocols" className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-xs" />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                          Target Area / Department *
                        </label>
                        {editingCne?.area && editingCne.area.trim().toUpperCase() !== 'CNE CELL' && !activeAreaNames.has(editingCne.area.trim().toUpperCase()) && (
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                            Current Area: {editingCne.area.trim()} (Inactive)
                          </span>
                        )}
                      </div>
                      <WardMultiSelect
                        availableWards={areasList}
                        eligiblePrimaryWards={isAdmin ? [...areasList, 'CNE Cell'] : selectableAssignedAreas}
                        selected={editWards}
                        primaryWard={editArea}
                        staffCounts={wardStaffCounts}
                        staffCountError={wardMasterError || wardCountError}
                        isLoading={isWardMasterLoading}
                        loadError={wardMasterError}
                        onRetry={() => { void loadWardMasters(true); }}
                        onChange={(wards, primary) => {
                          setEditWards(wards);
                          setEditArea(primary);
                          setEditWardChanged(true);
                        }}
                        allowSelectAll={isAdmin}
                        disabled={isEditSubmitting}
                        showCounts={!isAdmin && editCneType === 'WARD_LEVEL'}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Session Description / Objectives
                      </label>
                      <textarea
                        rows={3}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder="Clinical objectives, scope, target audience..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-xs"
                      />
                    </div>
                  </CneCard>

                  {/* Column 2: Date, Time & Logistics */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900 border-b border-indigo-100 pb-2 flex items-center gap-1.5">
                      <span>2. Scheduling & Logistics</span>
                    </h4>

                    <CneDateTimeFields
                      idPrefix="edit-cne"
                      fromDate={editDate ? editDate.split('T')[0] : ''}
                      fromTime={editDate && editDate.includes('T') ? editDate.split('T')[1].substring(0, 5) : '09:00'}
                      toDate={editToDate ? editToDate.split('T')[0] : (editDate ? editDate.split('T')[0] : '')}
                      toTime={editToDate && editToDate.includes('T') ? editToDate.split('T')[1].substring(0, 5) : '10:30'}
                      onChange={({ fullFrom, fullTo, calculatedDuration }) => {
                        setEditDate(fullFrom);
                        setEditToDate(fullTo);
                        setEditDuration(calculatedDuration);
                      }}
                    />

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                          Duration (HH:MM:SS) *
                        </label>
                        <span className="text-[10px] text-amber-700 font-semibold">Auto-calculated • Editable</span>
                      </div>
                      <CneInput
                        type="text"
                        required
                        value={editDuration}
                        onChange={(e) => setEditDuration(e.target.value)}
                        placeholder="01:30:00"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-xs font-mono"
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Calculated within 08:00 AM–05:00 PM each day (up to 9 hours/day); overnight time excluded. Format: HH:MM:SS
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                        Mode of Teaching <span className="text-red-600">*</span> <DropdownRetry error={teachingMaster.error} loading={teachingMaster.loading} onRetry={teachingMaster.retry} label="Teaching modes"/>
                      </label>
                      <CneSelect
                        required
                        value={editMode}
                        onChange={(e) => setEditMode(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-xs"
                      >
                        <option value="" disabled>
                          {editTeachingModeOptions.length === 0 ? 'No active Teaching Modes available' : '— Select Teaching Mode —'}
                        </option>
                        {editTeachingModeOptions.map((option) => (
                          <option key={`edit-teaching-mode-${option.name}`} value={option.name}>
                            {option.inactiveCurrent ? `${option.name} (Current — Inactive)` : option.name}
                          </option>
                        ))}
                      </CneSelect>
                    </div>
                    {canEditKayakalp && (
                      <KayakalpModuleField id="edit-kayakalp" modules={kayakalpModules} error={kayakalpMaster.error} loading={kayakalpMaster.loading} onRetry={kayakalpMaster.retry}
                        value={editKayakalpName} onChange={setEditKayakalpName}
                        disabled={isEditSubmitting} />
                    )}
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">Admin Remarks</label>
                      <CneInput type="text" value={editAdminRemarks} onChange={(e) => setEditAdminRemarks(e.target.value)}
                        placeholder="Internal notes..." className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-xs" />
                    </div>
                  </CneCard>

                  {/* Column 3: Resource Persons Selection */}
                  <CneCard className="cne-modal-card space-y-3 bg-slate-50/60 p-3 rounded-xl border border-slate-200 flex flex-col">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-teal-900 border-b border-teal-100 pb-2 flex items-center justify-between">
                      <span>3. Resource Persons <span className="text-red-600">*</span></span>
                      <span className="text-[10px] text-slate-500 font-semibold lowercase">
                        {editSelectedRpEmpIds.length} internal selected
                      </span>
                    </h4>

                    <div className="space-y-2 flex-1 flex flex-col">
                      <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                        <span>Internal Faculty:</span>
                        <DropdownRetry error={resourcePersonsError} loading={isResourcePersonsLoading} onRetry={() => { void reloadResourcePersons(); }} label="Resource Persons" />
                      </span>
                      <div className="relative">
                        <CneInput
                          type="text"
                          placeholder={isResourcePersonsLoading ? "Loading Resource Persons..." : "Search officer by name or ID..."}
                          disabled={isResourcePersonsLoading}
                          value={editRpSearchQuery}
                          onChange={(e) => setEditRpSearchQuery(e.target.value)}
                          className="w-full px-2.5 py-1.5 pr-8 border border-slate-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                        />

                      </div>
                      {editSelectedRpEmpIds.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2" aria-label="Previously selected internal resource persons">
                          <span className="block text-[10px] font-bold text-amber-900 mb-1.5">Selected internal faculty</span>
                          <div className="flex flex-wrap gap-1.5">
                            {editSelectedRpEmpIds.map((id) => {
                              const officer = officerByEmployeeId.get(id.trim().toUpperCase());
                              return (
                                <span key={`existing-edit-rp-${id}`} className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-white px-2 py-1 text-[11px] text-amber-950">
                                  {officer ? `${officer.name} (${id})` : id}
                                  <button type="button" onClick={() => toggleEditRpSelection(id)} aria-label={`Remove selected resource person ${id}`} className="rounded p-0.5 hover:bg-amber-100"><X className="w-3 h-3" /></button>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div className="min-w-0 bg-white border border-slate-200 rounded-lg p-2 flex-1">
                        {isResourcePersonsLoading ? (
                          <div className="p-3 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                            <CneSpinner className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                            <span>Loading Resource Persons...</span>
                          </div>
                        ) : resourcePersonsError && officersList.length===0 ? (
                          <span className="p-2 text-xs text-slate-500">Internal faculty unavailable; external entry remains available.</span>
                        ) : filteredEditRpOfficers.length === 0 ? (
                          <div className="p-2 text-center text-xs text-slate-400">No officers found</div>
                        ) : (
                          <VirtualEmployeeList selectedCount={editSelectedRpEmpIds.length} items={filteredEditRpOfficers} query={editRpSearchQuery} renderRow={(o, idx) => {
                            const isSelected = editSelectedRpEmpIds.some(id => id.toUpperCase() === String(o.employeeId || '').trim().toUpperCase());
                            return (
                              <label
                                key={`edit-rp-off-${o.employeeId || idx}-${idx}`}
                                className={`flex items-center gap-2 p-1.5 rounded cursor-pointer text-xs ${
                                  isSelected ? 'bg-amber-50 text-amber-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <input type="checkbox" checked={isSelected}
                                  onChange={() => toggleEditRpSelection(o.employeeId)}
                                  className="rounded accent-amber-600" />
                                <EmployeeLabel employee={o}/>
                              </label>
                            );
                          }}/>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        External Resource Persons:
                      </span>
                      <div className="flex gap-1.5">
                        <CneInput
                          type="text"
                          placeholder="Enter external faculty name"
                          value={editExternalRpInput}
                          onChange={(e) => setEditExternalRpInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddEditExternalRp();
                            }
                          }}
                          className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                        <CneButton
                          type="button"
                          onClick={handleAddEditExternalRp}
                          className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Add
                        </CneButton>
                      </div>
                      {editExternalRpList.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {editExternalRpList.map((p, idx) => (
                            <span
                              key={`edit-ext-rp-${p}-${idx}`}
                              className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-md"
                            >
                              {p} (Ext)
                              <button
                                type="button"
                                onClick={() => handleRemoveEditExternalRp(idx)}
                                className="text-slate-500 hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </CneCard>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="cne-workspace-actions px-6 py-3.5 border-t border-slate-200 flex items-center justify-end bg-slate-50/70 shrink-0">
                <CneButton
                  type="submit"
                  disabled={isEditSubmitting}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-xs"
                >
                  {isEditSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Changes...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </CneButton>
              </div>
            </form>
          </CneModalShell>
        </div>
    </WorkspacePage>
      )}
      <WorkspaceActivityBoundary key={activeReferenceCne?'material':activeQuestionsCne?'questions':activeQRCne?'qr':activeParticipantsCne?'attendance':activeFinalizeCne?'finalize':activePostTest?'posttest':'none'} title={activeReferenceCne?'Learning Material':activeQuestionsCne?'Question Management':activeQRCne?'QR Code Management':activeParticipantsCne?'Attendance & Participants':activeFinalizeCne?'Attendance & Completion':'Post-Test Evaluation'} onCancel={()=>{setActiveReferenceCne(null);setActiveQuestionsCne(null);setActiveQRCne(null);setActiveParticipantsCne(null);setActiveFinalizeCne(null);setActivePostTest(null);}}>
      <Suspense fallback={<WorkspaceActivityLoading title={activeReferenceCne?'Learning Material':activeQuestionsCne?'Question Management':activeQRCne?'QR Code Management':activeParticipantsCne?'Attendance & Participants':activeFinalizeCne?'Attendance & Completion':'Post-Test Evaluation'} onCancel={()=>{setActiveReferenceCne(null);setActiveQuestionsCne(null);setActiveQRCne(null);setActiveParticipantsCne(null);setActiveFinalizeCne(null);setActivePostTest(null);}}/>}>
      {activeReferenceCne && (
        <CNEReferenceModal
          cne={activeReferenceCne}
          isAuthorized={canOperateCne(activeReferenceCne) && !isCneClosed(activeReferenceCne)}
          onClose={() => setActiveReferenceCne(null)}
          onUpdated={() => handleChildModalUpdated(activeReferenceCne.cneId,false,true)}
          onNavigateToQuestions={() => {
            const currentCne = activeReferenceCne;
            setActiveReferenceCne(null);
            setActiveQuestionsCne(currentCne);
          }}
        />
      )}

      {activeQuestionsCne && (
        <CNEQuestionsModal
          cne={activeQuestionsCne}
          isAuthorized={canOperateCne(activeQuestionsCne) && !isCneClosed(activeQuestionsCne)}
          onClose={() => {
            setActiveQuestionsCne(null);
          }}
          onUpdated={() => handleChildModalUpdated(activeQuestionsCne.cneId,false,true)}
          onNavigateToMaterial={() => {
            const selected = activeQuestionsCne;
            setActiveQuestionsCne(null);
            if (selected && canOperateCne(selected) && !isCneClosed(selected)) setActiveReferenceCne(selected);
          }}
          onNavigateToQR={() => {
            const currentCne = activeQuestionsCne;
            setActiveQuestionsCne(null);
            if (canOperateCne(currentCne) && !isCneClosed(currentCne)) setActiveQRCne(currentCne);
          }}
        />
      )}

      {activeQRCne && (
        <CNEQRModal
          cne={activeQRCne}
          isAuthorized={canOperateCne(activeQRCne) && !isCneClosed(activeQRCne)}
          onClose={() => {
            setActiveQRCne(null);
            if(selectedCneIdRef.current===activeQRCne.cneId)fetchActivityProgress(activeQRCne.cneId);
          }}
          onSaveSuccess={(savedCneId) => {
            setActiveQRCne(null);
            handleChildModalUpdated(savedCneId,false);
          }}
          onOpenPostTest={(tok) => {
            if (!canOperateCne(activeQRCne) || isCneClosed(activeQRCne)) return;
            const targetId = activeQRCne.cneId;
            setActivePostTest({ cneId: targetId, qrToken: tok });
          }}
        />
      )}

      {activeParticipantsCne && (
        <CNEParticipantsModal
          cne={activeParticipantsCne}
          user={user}
          isAuthorized={canOperateCne(activeParticipantsCne) || user?.role === 'ADMIN'}
          officersList={officersList}
          onClose={() => setActiveParticipantsCne(null)}
          onUpdated={() => handleChildModalUpdated(activeParticipantsCne.cneId,true,true)}
        />
      )}

      {activeFinalizeCne && (
        <CNEFinalizeModal
          cne={activeFinalizeCne}
          isAuthorized={canManageLifecycle(activeFinalizeCne) && !isCneClosed(activeFinalizeCne)}
          onClose={() => setActiveFinalizeCne(null)}
          onCompleted={() => {
            const targetId = activeFinalizeCne.cneId;
            setActiveFinalizeCne(null);
            handleChildModalUpdated(targetId,true,true);
          }}
        />
      )}

      </Suspense></WorkspaceActivityBoundary>
      {activePostTest && <WorkspaceActivityBoundary key="posttest-nested" title="Post-Test Evaluation" onCancel={()=>setActivePostTest(null)}><Suspense fallback={<WorkspaceActivityLoading title="Post-Test Evaluation" onCancel={()=>setActivePostTest(null)}/>}><CNEPostTestModal
          cneId={activePostTest.cneId}
          qrToken={activePostTest.qrToken}
          user={user}
          onClose={() => setActivePostTest(null)}
          onSubmitted={() => handleChildModalUpdated(activePostTest.cneId)}
        /></Suspense></WorkspaceActivityBoundary>}
      <Suspense fallback={null}>
      {cancelTargetCne && (
        <WorkspaceOverlay>
        <LegacyPopup label="Cancel CNE" onRequestClose={()=>{setCancelTargetCne(null);setCancelReason('');}} canClose={!isCancellingCne} className="fixed inset-0 z-[70] overflow-y-auto bg-slate-900/65 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] min-h-0 flex flex-col bg-white rounded-2xl border border-rose-200 shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3 sm:py-4 shrink-0 border-b border-slate-200 bg-rose-50/70 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Cancel CNE</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">{cancelTargetCne.topic}</div>
              </div>
              <button data-cne-popup-close aria-label="Close"
                type="button"
                onClick={() => { setCancelTargetCne(null); setCancelReason(''); }}
                disabled={isCancellingCne}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 disabled:opacity-50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto min-h-0 flex-1 overscroll-contain">
              <p className="text-xs text-slate-600 leading-relaxed">
                This will mark the programme as <strong>Canceled</strong>. The record will remain available only to authorized users for audit and reporting.
              </p>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">Cancellation Reason *</label>
                <textarea
                  rows={4}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Enter the reason for cancellation..."
                  className="w-full p-3 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400"
                />
              </div>
            </div>
            <CneToolbar className="shrink-0 px-4 sm:px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white flex flex-wrap items-center justify-end gap-2 border-t border-slate-200">
                <CneButton
                  type="button"
                  onClick={() => { setCancelTargetCne(null); setCancelReason(''); }}
                  disabled={isCancellingCne}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  Back
                </CneButton>
                <CneButton
                  type="button"
                  onClick={handleCancelCne}
                  disabled={isCancellingCne || !cancelReason.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isCancellingCne ? <CneSpinner className="w-3.5 h-3.5 animate-spin" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                  <span>{isCancellingCne ? 'Cancelling...' : 'Confirm Cancellation'}</span>
                </CneButton>
              </CneToolbar>
          </div>
        </LegacyPopup>
        </WorkspaceOverlay>
      )}

      {deleteTargetCne && (
        <WorkspaceOverlay>
        <DeleteCneModal
          cne={deleteTargetCne}
          user={user}
          isOpen={Boolean(deleteTargetCne)}
          isDeleting={isDeletingCne}
          reason={deleteReason}
          onReasonChange={setDeleteReason}
          confirmId={deleteConfirmId}
          onConfirmIdChange={setDeleteConfirmId}
          onClose={() => {
            if (!isDeletingCne) {
              setDeleteTargetCne(null);
              setDeleteReason('Schedule created by mistake');
              setDeleteConfirmId('');
            }
          }}
          onConfirmDelete={handleDeleteCne}
        />
        </WorkspaceOverlay>
      )}

      {isDeptScheduleOpen && (
        <WardLevelScheduleModal
          isOpen={isDeptScheduleOpen}
          onClose={() => setIsDeptScheduleOpen(false)}
          user={user}
          areasList={areasList}
          staffCounts={wardStaffCounts}
          wardLoading={isWardMasterLoading}
          wardError={wardMasterError}
          onRetryWards={() => { void loadWardMasters(true); }}
          teachingModes={activeTeachingModeNames} teachingError={teachingMaster.error} teachingLoading={teachingMaster.loading} onRetryTeaching={teachingMaster.retry}
          officersList={officersList}
          isOfficersLoading={isResourcePersonsLoading}
          onOfficersLoaded={(fresh) => setOfficersList(fresh)}
          onSuccess={() => { /* Main Schedule refetches when the form closes. */ }}
        />
      )}

      {isUnscheduledOpen && (
        <AddUnscheduledCneModal
          isOpen={isUnscheduledOpen}
          onClose={() => setIsUnscheduledOpen(false)}
          onSuccess={() => { /* Main Schedule refetches when the form closes. */ }}
          areasList={areasList}
          staffCounts={wardStaffCounts}
          wardLoading={isWardMasterLoading}
          wardError={wardMasterError}
          onRetryWards={() => { void loadWardMasters(true); }}
          teachingModes={activeTeachingModeNames} teachingError={teachingMaster.error} teachingLoading={teachingMaster.loading} onRetryTeaching={teachingMaster.retry}
          kayakalpModules={kayakalpModules} kayakalpError={kayakalpMaster.error} kayakalpLoading={kayakalpMaster.loading} onRetryKayakalp={kayakalpMaster.retry}
          officersList={officersList}
          user={user}
        />
      )}
      </Suspense>

      {/* Schedule CNE Choice Modal (Admin Only) */}
      {isAdmin && isScheduleChoiceOpen && (
        <LegacyPopup label="Schedule CNE choice" onRequestClose={()=>setIsScheduleChoiceOpen(false)} canClose={true} className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 sm:p-6 overflow-hidden">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-100">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Schedule CNE</h3>
                  <p className="text-xs text-slate-500">Select CNE program classification</p>
                </div>
              </div>
              <button data-cne-popup-close aria-label="Close"
                type="button"
                onClick={() => setIsScheduleChoiceOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {/* Ward-Level CNE Option */}
              <button
                type="button"
                id="btn-choice-ward-level-cne"
                onClick={() => {
                  setIsScheduleChoiceOpen(false);
                  setIsDeptScheduleOpen(true);
                }}
                className="w-full flex items-start gap-3.5 p-3.5 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/50 text-left transition-all group cursor-pointer"
              >
                <div className="p-2.5 rounded-lg bg-teal-100 text-teal-700 group-hover:bg-teal-600 group-hover:text-white transition-colors shrink-0 mt-0.5">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="font-bold text-xs text-slate-900 group-hover:text-teal-900 flex items-center justify-between">
                    <span>Ward-Level CNE</span>
                    <CneStatusBadge className="text-[10px] font-semibold text-teal-700 bg-teal-100/80 px-2 py-0.5 rounded-full">Unit / Ward</CneStatusBadge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Schedule department-level clinical education sessions for specialized hospital units and clinical wards.
                  </p>
                </div>
              </button>

              {/* Central CNE Option */}
              <button
                type="button"
                id="btn-choice-central-cne"
                onClick={() => {
                  setIsScheduleChoiceOpen(false);
                  setNewTopic('');setNewDescription('');setScheduleFromDate('');setScheduleFromTime('09:00');setScheduleToDate('');setScheduleToTime('10:30');setNewDate('');setNewToDate('');setSelectedRpEmpIds([]);setRpSearchQuery('');setNewExternalRpList([]);setNewExternalRpInput('');setNewKayakalpName('');
                  setNewDuration('00:00:00');
                  setNewArea('');
                  setNewWards([]);
                  setNewMode('');
                  setIsAddClassOpen(true);
                }}
                className="w-full flex items-start gap-3.5 p-3.5 rounded-xl border border-slate-200 hover:border-purple-500 hover:bg-purple-50/50 text-left transition-all group cursor-pointer"
              >
                <div className="p-2.5 rounded-lg bg-purple-100 text-purple-700 group-hover:bg-purple-600 group-hover:text-white transition-colors shrink-0 mt-0.5">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="font-bold text-xs text-slate-900 group-hover:text-purple-900 flex items-center justify-between">
                    <span>Central CNE</span>
                    <CneStatusBadge className="text-[10px] font-semibold text-purple-700 bg-purple-100/80 px-2 py-0.5 rounded-full">Institutional</CneStatusBadge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Schedule hospital-wide institutional workshops, nursing masterclasses, and auditorium seminars.
                  </p>
                </div>
              </button>

              {/* Unscheduled CNE Option */}
              <button
                type="button"
                id="btn-choice-unscheduled-cne"
                onClick={() => {
                  setIsScheduleChoiceOpen(false);
                  setIsUnscheduledOpen(true);
                }}
                className="w-full flex items-start gap-3.5 p-3.5 rounded-xl border border-slate-200 hover:border-amber-500 hover:bg-amber-50/50 text-left transition-all group cursor-pointer"
              >
                <div className="p-2.5 rounded-lg bg-amber-100 text-amber-700 group-hover:bg-amber-600 group-hover:text-white transition-colors shrink-0 mt-0.5">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="font-bold text-xs text-slate-900 group-hover:text-amber-900 flex items-center justify-between">
                    <span>Unscheduled CNE Data</span>
                    <CneStatusBadge className="text-[10px] font-semibold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full">Ad-Hoc / Past</CneStatusBadge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Record completed ad-hoc bedside training, simulation drills, or retrospective CNE sessions with staff rosters.
                  </p>
                </div>
              </button>
            </div>
          </div>
        </LegacyPopup>
      )}
    </div>
  );
};
