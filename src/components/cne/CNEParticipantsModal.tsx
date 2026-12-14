import {DetailDialog} from '../common/DetailDialog';
import { CneQuestionAnalysis } from './CneQuestionAnalysis';
import { AttendanceCorrectionHistory } from './AttendanceCorrectionHistory';
import { DropdownRetry } from './DropdownRetry';
import './attendance-responsive.css';
import { VirtualEmployeeList, EmployeeLabel, employeeKey } from './VirtualEmployeeList';
import { WorkspacePage, requestWorkspaceBack } from '../common/WorkspacePage';
import { CneButton, CneInput, CneModalShell, CneSpinner, CneStatusBadge, CneTableShell, CneToolbar } from '../common/CneUi';
import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  X,
  Plus,
  Minus,
  UserCheck,
  Loader2,
  Search,
  CheckCircle2,
  AlertCircle, Trash2, ShieldCheck
} from 'lucide-react';
import { CNERecord, CNEParticipantsSummary, Employee, SessionUser, CNEParticipant } from '../../types';
import { ApiService } from '../../services/api';
import { useToast } from '../Toast';
import { getCachedOfficers, loadOfficersSingleFlight } from '../../services/officerLoader';
import { formatCneDateTimeDisplay } from '../../utils';

interface CNEParticipantsModalProps {
  cne: CNERecord;
  isAuthorized: boolean;
  user: SessionUser | null;
  officersList?: Employee[];
  onClose: () => void;
  onUpdated?: () => void;
}

export const CNEParticipantsModal: React.FC<CNEParticipantsModalProps> = ({
  cne,
  isAuthorized,
  user,
  officersList = [],
  onClose,
  onUpdated
}) => {
  const cneId = cne.cneId || '';
  const normalizedStatus = String(cne.status || 'Scheduled').trim().toLowerCase();
  const isSessionClosed = normalizedStatus === 'completed' || normalizedStatus === 'canceled';
  const isAdmin = user?.role === 'ADMIN';
  const canModifyAttendance = isAuthorized && normalizedStatus !== 'canceled' &&
    (normalizedStatus === 'scheduled' || (normalizedStatus === 'completed' && isAdmin));

  const [historyRevision,setHistoryRevision]=useState(0);
  const [summary, setSummary] = useState<CNEParticipantsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [removingParticipant, setRemovingParticipant] = useState<CNEParticipant | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [isRemoving, setIsRemoving] = useState(false);
  const removalPending = useRef(false);
  const [confirmLast, setConfirmLast] = useState(false);
  const [lastWarning, setLastWarning] = useState(false);
  const canRemove = (p: CNEParticipant) => canModifyAttendance && p.participantType !== 'POST_TEST' && (p.source === 'MANUAL' || (isAdmin && p.source === 'RETROSPECTIVE'));
  const [correctionReason, setCorrectionReason] = useState('');

  // Multi-Select Participant State (based on AdminCNEData.tsx pattern)
  const [isAddingManual, setIsAddingManual] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const participantsRequestRef = useRef(0);

  // Officer list state & loading
  const [internalOfficers, setInternalOfficers] = useState<Employee[]>(() => {
    if (officersList && officersList.length > 0) return officersList;
    const cached = getCachedOfficers(cneId);
    return cached && cached.length > 0 ? cached : [];
  });
  const [isOfficersLoading, setIsOfficersLoading] = useState(false);
  const [officersLoadError, setOfficersLoadError] = useState<string | null>(null);
  const [officerRetry,setOfficerRetry]=useState(0);
  const [rosterView,setRosterView]=useState<'auto'|'table'|'list'>('auto');
  const retryPending=useRef(false);const appliedOfficerRetry=useRef(0);

  // Internal Staff Multi-Select
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [staffSearchQuery, setStaffSearchQuery] = useState('');

  // External Participants
  const [attendanceTool,setAttendanceTool]=useState<''|'outcomes'|'analysis'|'history'>('');
  const [externalStaffList, setExternalStaffList] = useState<Array<{name:string;email:string}>>([]);
  const [externalStaffInput, setExternalStaffInput] = useState('');
  const [externalStaffEmail,setExternalStaffEmail]=useState('');

  const { success, error, warning } = useToast();

  useEffect(() => {
    setInternalOfficers(officersList?.length?officersList:(getCachedOfficers(cneId)||[]));
    setOfficersLoadError(null);
    setSummary(null);
    setSearchTerm('');
    setIsAddingManual(false);
    setRemovingParticipant(null);setRemoveReason('');setLastWarning(false);setConfirmLast(false);
    setSelectedStaffIds([]);
    setExternalStaffList([]);
    setExternalStaffInput('');setExternalStaffEmail('');
    setStaffSearchQuery('');
    loadParticipants();

    return () => {
      participantsRequestRef.current += 1;
    };
  }, [cneId]);

  // Sync or lazy load officers when the Add In-Person Attendee form is opened
  useEffect(() => {
    const manual=officerRetry!==appliedOfficerRetry.current;appliedOfficerRetry.current=officerRetry;
    if (!manual && officersList && officersList.length > 0) {
      setInternalOfficers(officersList);
      setIsOfficersLoading(false);
      setOfficersLoadError(null);
      return;
    }

    const cached = getCachedOfficers(cneId);
    if (!manual && cached !== null) {
      setInternalOfficers(cached);
      setIsOfficersLoading(false);
      setOfficersLoadError(null);
      return;
    }

    // Only load if form is opened by an authorized manager/RP and officers are not loaded yet
    if (isAddingManual && canModifyAttendance) {
      let cancelled = false;
      setIsOfficersLoading(true);
      if(!manual)setOfficersLoadError(null);

      loadOfficersSingleFlight(manual, cneId)
        .then((officers) => {
          if (!cancelled) {
            if (Array.isArray(officers)) {
              setInternalOfficers(officers);
              setOfficersLoadError(null);
            } else {
              setOfficersLoadError('Unable to load staff directory.');
            }
          }
        })
        .catch((err) => {
          if (!cancelled) {
            console.error('Error loading officers in CNEParticipantsModal:', err);
            setOfficersLoadError('Failed to load staff directory. Please try again.');
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsOfficersLoading(false);retryPending.current=false;
          }
        });

      return () => {
        cancelled = true;retryPending.current=false;
      };
    }
  }, [isAddingManual, officersList, canModifyAttendance, cneId, officerRetry]);

  const effectiveOfficers = internalOfficers;

  const loadParticipants = async () => {
    const requestId = ++participantsRequestRef.current;
    const requestedCneId = cneId;
    setLoading(true);
    try {
      const res = await ApiService.getCNEParticipants(requestedCneId);
      if (requestId !== participantsRequestRef.current || requestedCneId !== cneId) return;
      if (res.success && res.data) {
        setSummary(res.data);
      } else {
        setSummary(null);
      }
    } catch (e: any) {
      if (requestId === participantsRequestRef.current && requestedCneId === cneId) {
        console.warn('Failed to load participants:', e);
        setSummary(null);
      }
    } finally {
      if (requestId === participantsRequestRef.current && requestedCneId === cneId) {
        setLoading(false);
      }
    }
  };

  const existingEmpIds = new Set(
    (summary?.participants || [])
      .map((p) => (p.employeeId || '').trim().toUpperCase())
      .filter(Boolean)
  );

  const filteredStaffOptions = effectiveOfficers.filter((o) => {
    if (!staffSearchQuery.trim()) return true;
    const q = staffSearchQuery.trim().toLowerCase();
    return (
      (o.employeeId || '').toLowerCase().includes(q) ||
      (o.name || '').toLowerCase().includes(q) ||
      (o.designation || '').toLowerCase().includes(q)
    );
  });

  const toggleStaffSelection = (empId: string) => {
    if (existingEmpIds.has(employeeKey(empId))) return;
    setSelectedStaffIds((prev) =>
      prev.some(id=>employeeKey(id)===employeeKey(empId)) ? prev.filter((id) => employeeKey(id)!==employeeKey(empId)) : [...prev, empId]
    );
  };

  const handleAddExternalStaff = () => {
    const name=externalStaffInput.trim().replace(/\s+/g,' '),email=externalStaffEmail.trim().toLowerCase();
    if(name.length<2||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)){warning('Enter the external attendee name and a valid email address.');return;}
    if(externalStaffList.some(e=>e.email===email&&e.name.toLowerCase()===name.toLowerCase())){warning('This attendee is already added.');return;}
    setExternalStaffList(prev=>[...prev,{name,email}]);setExternalStaffInput('');setExternalStaffEmail('');
  };

  const handleRemoveExternalStaff = (index: number) => {
    setExternalStaffList((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveParticipants = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || !canModifyAttendance) return;

    if (normalizedStatus === 'completed' && !correctionReason.trim()) {
      warning('Enter a reason for correcting completed CNE attendance.'); return;
    }
    if (selectedStaffIds.length === 0 && externalStaffList.length === 0) {
      warning('Please select at least one internal staff member or add an external participant.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const participantsToSubmit: Array<{
        employeeId?: string;
        name?: string;
        email?:string;
        designation?: string;
        department?: string;
        remarks?: string;
      }> = [];

      // 1. Internal staff
      for (const empId of selectedStaffIds) {
        const off = effectiveOfficers.find((o) => o.employeeId === empId);
        participantsToSubmit.push({
          employeeId: empId,
          name: off ? off.name : empId,
          designation: off?.designation || 'Staff Nurse',
          department: cne.area || '',
          remarks: 'In-person attendee'
        });
      }

      // 2. External participants
      for (const ext of externalStaffList) {
        participantsToSubmit.push({
          name: ext.name,
          email:ext.email,
          designation: 'Guest / External Participant',
          department: cne.area || '',
          remarks: 'External attendee'
        });
      }

      const res = await ApiService.addManualParticipants({
        cneId,
        reason: normalizedStatus === 'completed' ? correctionReason.trim() : undefined,
        participants: participantsToSubmit
      });

      if (res.success) {
        const count = res.data?.count || participantsToSubmit.length;
        success(`Successfully recorded ${count} participant${count > 1 ? 's' : ''}.`);
        setSelectedStaffIds([]);
        setExternalStaffList([]);
        setExternalStaffInput('');setExternalStaffEmail('');
        setCorrectionReason('');
        setIsAddingManual(false);
        await loadParticipants();
        setHistoryRevision(x=>x+1);if (onUpdated) onUpdated();
      } else {
        error(res.message || 'Failed to record participants. Please verify if they were already recorded.');
      }
    } catch (e: any) {
      error(e?.message || 'Error occurred while saving attendance.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const removeManual = async () => {
    if (!removingParticipant || isRemoving || removalPending.current || !canRemove(removingParticipant)) return;
    if (!removeReason.trim()) {
      warning('A correction reason is required.'); return;
    }
    if(lastWarning && !confirmLast)return;
    removalPending.current=true;setIsRemoving(true);
    try {
      const res = await ApiService.removeManualParticipant({
        cneId, participantId: removingParticipant.id,
        reason: removeReason.trim(), confirmLast: lastWarning && confirmLast
      });
      if (!res.success) {
        if(res.errorCode==='LAST_PARTICIPANT_CONFIRMATION_REQUIRED'){setLastWarning(true);setConfirmLast(false);return;}
        error(res.message || 'Unable to remove manual participant.');return;
      }
      success('Manual participant permanently removed.');
      setRemovingParticipant(null);setRemoveReason('');
      await loadParticipants();
      setHistoryRevision(x=>x+1);onUpdated?.();
    } catch (e: any) { error(e?.message || 'Unable to remove participant.'); }
    finally {removalPending.current=false;setIsRemoving(false);}
  };

  const filteredParticipants = (summary?.participants || []).filter((p) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.trim().toLowerCase();
    return (
      p.employeeId?.toLowerCase().includes(term) ||
      p.name?.toLowerCase().includes(term) ||
      p.department?.toLowerCase().includes(term)
    );
  });

  return (
    <WorkspacePage title={'Attendance & Participants'} onBack={onClose} busy={isSubmitting || isRemoving} dirty={isAddingManual || !!removingParticipant || !!correctionReason}>
    <div className="cne-workspace-surface fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-2 sm:p-5">
      <CneModalShell className="cne-workspace-frame cne-modal-frame bg-white rounded-2xl w-full sm:w-[94vw] max-w-[1240px] h-[calc(100dvh-1rem)] sm:h-[85dvh] max-h-[900px] min-h-0 flex flex-col shadow-2xl border border-slate-200 relative overflow-hidden">
        {/* Header - simplified without Ward/Area and Class ID/CNE ID */}
        <div className="px-3 sm:px-5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <CneStatusBadge className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                  Attendance &amp; Completion
                </CneStatusBadge>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5 truncate max-w-2xl">
                {cne.topic}
              </h3>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            {isSessionClosed && !canModifyAttendance && (
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-2 py-1 rounded-lg max-w-[210px] sm:max-w-none leading-tight" role="status">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Attendance is read-only because this CNE is {normalizedStatus === 'completed' ? 'finalized' : 'canceled'}.</span>
                <span className="sm:hidden">Read-only: {normalizedStatus === 'completed' ? 'Finalized' : 'Canceled'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={requestWorkspaceBack}
              aria-label="Close Attendance and Completion"
              className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Stats Summary Bar */}
        <div className={`${isAddingManual ? 'hidden sm:grid' : 'grid'} grid-cols-2 sm:grid-cols-4 gap-2 px-3 sm:px-5 py-2 bg-slate-50 border-b border-slate-200 text-xs shrink-0`}>
          <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs">
            <span className="text-[10px] text-slate-500 font-medium">Total Attendees</span>
            <p className="text-base font-bold text-slate-900 mt-0">
              {summary?.attendedCount ?? 0}
            </p>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs">
            <span className="text-[10px] text-slate-500 font-medium">Post-Test Evaluated</span>
            <p className="text-base font-bold text-indigo-700 mt-0">
              {summary?.postTestCount || 0}
            </p>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs">
            <span className="text-[10px] text-slate-500 font-medium">Attendance without Post-Test</span>
            <p className="text-base font-bold text-teal-700 mt-0">
              {summary?.manualCount || 0}
            </p>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs">
            <span className="text-[10px] text-slate-500 font-medium">Average Score</span>
            <p className="text-base font-bold text-emerald-700 mt-0">
              {summary?.averageScore !== null && summary?.averageScore !== undefined ? `${summary.averageScore}%` : '—'}
            </p>
          </div>
        </div>

        {/* Action & Filter Bar */}
        <CneToolbar className="px-3 sm:px-6 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white">
          {!isAddingManual && <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[240px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <CneInput
              type="text"
              placeholder="Search by Employee ID, staff name, or department..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:bg-white focus:ring-1 focus:ring-teal-500"
            />
          </div>}

          {canModifyAttendance && (
            <CneButton
              type="button"
              onClick={() => setIsAddingManual(!isAddingManual)}
              disabled={isSubmitting}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isAddingManual ? (
                <>
                  <Minus className="w-3.5 h-3.5" />
                  <span>Close Form</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add In-Person Attendee</span>
                </>
              )}
            </CneButton>
          )}
          {!isAddingManual&&(summary||isAuthorized||isAdmin)&&<label className="sr-only" htmlFor="attendance-more">Attendance tools</label>}
          {!isAddingManual&&(summary||isAuthorized||isAdmin)&&<select id="attendance-more" aria-label="Attendance tools" className="min-h-9 rounded-lg border border-teal-200 bg-white px-2 text-xs font-semibold text-teal-800" value="" onChange={e=>setAttendanceTool(e.target.value as 'outcomes'|'analysis'|'history')}><option value="">More ▾</option>{summary&&<option value="outcomes">Post-test outcomes</option>}{isAuthorized&&<option value="analysis">Question-level analysis</option>}{isAdmin&&<option value="history">Correction history</option>}</select>}
        </CneToolbar>
        {!isAddingManual&&attendanceTool==='outcomes'&&summary&&<DetailDialog title="Post-test outcomes" onClose={()=>setAttendanceTool('')}><div className="grid grid-cols-2 gap-2">{[{label:'Valid scores',value:summary.scoredPostTests??'Not recorded'},{label:'Missing / invalid scores',value:summary.missingScoreCount??'Not recorded'},{label:'Pass rate among valid scores',value:summary.passPercentage==null?'Not recorded':`${summary.passPercentage}%`},{label:'Completed among confirmed attendees',value:summary.attendeeCompletionPercentage==null?'Not recorded':`${summary.attendeeCompletionPercentage}%`}].map(x=><div key={x.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-slate-600">{x.label}</p><strong className="text-lg text-teal-800">{x.value}</strong></div>)}</div></DetailDialog>}
        {isAuthorized&&!isAddingManual&&<CneQuestionAnalysis key={`${cneId}:${historyRevision}`} cneId={cneId} active={attendanceTool==='analysis'} onClose={()=>setAttendanceTool('')}/>}
        {isAdmin&&!isAddingManual&&<AttendanceCorrectionHistory key={`${cneId}:${historyRevision}`} cneId={cneId} active={attendanceTool==='history'} onClose={()=>setAttendanceTool('')}/>}

        {/* Form: Add Participants (Multi-Select Staff & External) */}
        {isAddingManual && canModifyAttendance && (
          <form
            id="cne-manual-attendance-form"
            onSubmit={handleSaveParticipants}
            className="cne-workspace-body flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 bg-teal-50/60 border-b border-teal-100 text-xs space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="font-bold text-teal-950 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-teal-700" />
                <span>Add In-Person Attendees to Roster</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {selectedStaffIds.length + externalStaffList.length} participant{selectedStaffIds.length + externalStaffList.length === 1 ? '' : 's'} selected
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Internal Staff Multi-Select */}
              <div className="space-y-2 flex flex-col">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <span>Internal Faculty &amp; Staff</span>
                    {isOfficersLoading && (
                      <CneSpinner className="w-3 h-3 text-teal-600 animate-spin" />
                    )}
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {selectedStaffIds.length} selected
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <CneInput
                    type="text"
                    placeholder="Filter staff by name or employee ID..."
                    value={staffSearchQuery}
                    onChange={(e) => setStaffSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none"
                  />
                </div>

                {/* Selected staff chips */}
                {selectedStaffIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1.5 bg-white rounded-lg border border-slate-200">
                    {selectedStaffIds.map((id) => {
                      const off = effectiveOfficers.find((o) => o.employeeId === id);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 text-[11px] font-medium bg-teal-50 text-teal-900 px-2 py-0.5 rounded-md border border-teal-200"
                        >
                          <span>{off ? off.name : id} <span className="text-[10px] text-teal-600 font-mono">({id})</span></span>
                          <button
                            type="button"
                            onClick={() => toggleStaffSelection(id)}
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <DropdownRetry error={officersLoadError||''} loading={isOfficersLoading} onRetry={()=>{if(retryPending.current||isOfficersLoading||!canModifyAttendance)return;retryPending.current=true;setOfficerRetry(v=>v+1);}} label="Staff directory"/>
                {/* Staff Selection List */}
                <div className="min-w-0 border border-slate-200 rounded-lg bg-white flex-1">
                  {isOfficersLoading ? (
                    <div className="p-4 flex flex-col items-center justify-center text-center space-y-2 text-slate-500">
                      <CneSpinner className="w-5 h-5 text-teal-600 animate-spin" />
                      <span className="text-xs font-medium">Loading staff directory...</span>
                    </div>
                  ) : officersLoadError && effectiveOfficers.length === 0 ? (
                    <div className="p-4 text-center text-rose-500 text-xs flex flex-col items-center justify-center space-y-1">
                      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>{officersLoadError}</span>
                    </div>
                  ) : filteredStaffOptions.length === 0 ? (
                    <div className="p-3 text-center text-slate-400 text-xs">No matching staff found</div>
                  ) : (
                    <VirtualEmployeeList selectedCount={selectedStaffIds.length} items={filteredStaffOptions} query={staffSearchQuery} renderRow={(o) => {
                      const isSelected = selectedStaffIds.some(id=>employeeKey(id)===employeeKey(o.employeeId));
                      const isAlreadyRecorded = existingEmpIds.has(employeeKey(o.employeeId));
                      return (
                        <label
                          key={o.employeeId}
                          className={`p-2 flex items-center justify-between text-xs transition-colors ${
                            isAlreadyRecorded
                              ? 'bg-slate-50 text-slate-400 cursor-not-allowed opacity-60'
                              : isSelected
                              ? 'bg-teal-50/70 font-semibold cursor-pointer'
                              : 'hover:bg-slate-50 cursor-pointer'
                          }`}
                        >
                          <EmployeeLabel employee={o}/>{isAlreadyRecorded && <span className="text-[10px]">Recorded</span>}
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={isAlreadyRecorded}
                            onChange={() => toggleStaffSelection(o.employeeId)}
                            className="rounded text-teal-600 focus:ring-teal-500 shrink-0"
                          />
                        </label>
                      );
                    }}/>
                  )}
                </div>
              </div>

              {/* External Participants */}
              <div className="space-y-2 flex flex-col">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    External Participants
                  </label>
                  <span className="text-[10px] text-slate-400">No Employee ID required</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <CneInput
                    type="text"
                    placeholder="e.g. Sneha Patel (Guest Trainee)..."
                    value={externalStaffInput}
                    onChange={(e) => setExternalStaffInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddExternalStaff();
                      }
                    }}
                    className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none"
                  />
                    <CneInput type="email" aria-label="External attendee email" placeholder="Email address" value={externalStaffEmail} onChange={e=>setExternalStaffEmail(e.target.value)} className="flex-1 min-w-0 p-2 border border-slate-300 rounded-lg text-xs"/>
                  <CneButton
                    type="button"
                    onClick={handleAddExternalStaff}
                    className="px-3 py-1.5 bg-teal-100 hover:bg-teal-200 text-teal-900 font-bold rounded-lg text-xs cursor-pointer transition-colors"
                  >
                    + Add
                  </CneButton>
                </div>

                {/* External staff chips list */}
                <div className="flex-1 min-h-[100px] max-h-44 p-2 bg-white rounded-lg border border-slate-200 overflow-y-auto">
                  {externalStaffList.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-400 text-xs italic text-center p-3">
                      Enter the participant name and email, then click + Add
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {externalStaffList.map((staff, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 text-[11px] font-medium bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200"
                        >
                          <span className="min-w-0"><span className="block break-words font-semibold">{staff.name}</span><span className="block break-all text-[10px] font-normal text-slate-600">{staff.email}</span></span>
                          <span className="text-[9px] text-amber-600 font-semibold">(External)</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExternalStaff(idx)}
                            className="hover:text-rose-600 cursor-pointer ml-0.5"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {normalizedStatus === 'completed' && (
              <label className="block text-xs font-semibold text-slate-700">
                Admin correction reason <span className="text-red-600">*</span>
                <textarea rows={2} maxLength={1000} required value={correctionReason}
                  onChange={(e)=>setCorrectionReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                  placeholder="Reason for changing completed attendance"/>
              </label>
            )}
          </form>
        )}

        {!isAddingManual&&<div className="flex items-center gap-1 px-3 py-1 text-xs" aria-label="Attendance display mode">{(['auto','table','list'] as const).map(v=><button key={v} type="button" aria-pressed={rosterView===v} className={`min-h-10 rounded border px-3 ${rosterView===v?'bg-teal-700 text-white':'bg-white text-teal-800'}`} onClick={()=>setRosterView(v)}>{v==='auto'?'Auto':v==='table'?'Table':'List'}</button>)}</div>}
        {/* Attendance roster is available in view mode; the manual form gets the full
            scrollable area while editing so its footer actions remain visible. */}
        {!(isAddingManual && canModifyAttendance) && <div className="cne-workspace-body p-3 sm:p-4 overflow-y-auto flex-1 min-h-0 bg-slate-50/40">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
              <CneSpinner className="w-6 h-6 animate-spin text-teal-600" />
              <span>Loading attendance roster...</span>
            </div>
          ) : filteredParticipants.length === 0 ? (
            <div className="py-16 text-center p-8 bg-white rounded-2xl border border-dashed border-slate-300 space-y-2 max-w-md mx-auto my-8">
              <Users className="w-8 h-8 text-slate-300 mx-auto" />
              <h4 className="text-xs font-bold text-slate-800">No Participant Records Yet</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Staff can complete the post-test via the QR code or link, or coordinators can manually log in-person attendees above.
              </p>
            </div>
          ) : (
            <CneTableShell className={`cne-attendance-shell cne-attendance-${rosterView} cne-table-scroll overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-xs`} role="region" aria-label="CNE participants" tabIndex={0}>
              <table className="cne-attendance-roster w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    <th className="px-3 py-2">Sr.</th>
                    <th className="px-3 py-2">Staff Details</th>
                    <th className="px-3 py-2">Evaluation Score</th>
                    <th className="px-3 py-2">Date / Time (IST)</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredParticipants.map((p, idx) => {
                    const isPostTest = p.participantType === 'POST_TEST';
                    return (
                      <tr key={p.id || idx} className="hover:bg-slate-50/70 transition-colors">
                        <td data-field="Serial" className="px-3 py-2 text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                        <td data-field="Staff details" className="px-3 py-2">
                          <div className="font-bold text-slate-900">{p.name || p.employeeId}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.employeeId || ''}
                          </div>
                        </td>
                        <td data-field="Evaluation score" className="px-3 py-2 font-medium">
                          {isPostTest && typeof p.score === 'number' ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900 font-mono">
                                {p.score}/{p.totalQuestions}
                              </span>
                              <span className="text-[11px] text-slate-500 font-semibold">
                                ({p.percentage==null?'Not recorded':`${p.percentage}%`})
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[11px]">Attended (No Test)</span>
                          )}
                        </td>
                        <td data-field="Date / time" className="px-3 py-2 text-slate-500 text-[11px] whitespace-nowrap">
                          {formatCneDateTimeDisplay(p.submittedAt)}
                        </td>
                        <td data-field="Action" className="px-3 py-2 text-right">
                          {canRemove(p) ? (
                            <CneButton type="button" onClick={()=>{setRemovingParticipant(p);setRemoveReason('');setLastWarning((summary?.attendedCount ?? 0)<=1);setConfirmLast(false);}}
                              aria-label={`Permanently remove manual participant ${p.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50">
                              <Trash2 className="h-3.5 w-3.5"/> Remove
                            </CneButton>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <ShieldCheck className="h-3.5 w-3.5"/> Protected
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CneTableShell>
          )}
        </div>}

        {removingParticipant && (
          <div role="alertdialog" aria-modal="true" aria-label="Confirm permanent participant deletion"
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/60 p-3">
            <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl space-y-3">
              <h4 className="text-base font-bold text-red-800">Remove participant permanently?</h4>
              <p className="text-sm text-slate-700">This removes the selected manually entered attendee from the Google Sheet. It cannot be undone in the app.</p>
              <p className="text-sm font-semibold text-slate-900">{removingParticipant.name}</p>
              {lastWarning && <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" checked={confirmLast} onChange={e=>setConfirmLast(e.target.checked)}/><span>This is the last confirmed attendee. I understand that removal will leave no confirmed attendees and will not change the CNE status.</span></label>}
                <textarea autoFocus rows={2} maxLength={1000} value={removeReason}
                  onChange={(e)=>setRemoveReason(e.target.value)}
                  aria-label="Correction reason" placeholder="Correction reason (required)"
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm"/>
              <div className="flex justify-end gap-2">
                <CneButton type="button" disabled={isRemoving} onClick={()=>setRemovingParticipant(null)}
                  className="rounded-lg border px-3 py-2 text-sm">Cancel</CneButton>
                <CneButton type="button" onClick={removeManual}
                  disabled={isRemoving || !removeReason.trim() || (lastWarning && !confirmLast)}
                  className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {isRemoving ? 'Removing…' : 'Permanently remove'}
                </CneButton>
              </div>
            </div>
          </div>
        )}
        {/* Fixed-in-modal action footer: never inside the scrollable manual form. */}
        <CneToolbar className="cne-workspace-actions relative z-10 px-3 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          {isAddingManual && canModifyAttendance ? (
            <>
              <span className="text-[11px] sm:text-xs font-medium text-slate-600">
                {selectedStaffIds.length + externalStaffList.length} selected
              </span>
              <CneToolbar className="flex flex-wrap items-center justify-end gap-2">
                <CneButton
                  type="button"
                  onClick={() => setIsAddingManual(false)}
                  disabled={isSubmitting}
                  className="px-3 py-2 text-slate-700 hover:bg-slate-100 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </CneButton>
                <CneButton
                  type="submit"
                  form="cne-manual-attendance-form"
                  disabled={isSubmitting || (normalizedStatus === 'completed' && !correctionReason.trim()) || (selectedStaffIds.length === 0 && externalStaffList.length === 0)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 sm:px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg font-bold text-xs shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Save Participants</span>
                    </>
                  )}
                </CneButton>
              </CneToolbar>
            </>
          ) : (
            <>
              <span className="text-xs text-slate-500">
                Showing {filteredParticipants.length} attendee records
              </span>
              <CneButton
                type="button"
                onClick={requestWorkspaceBack}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs cursor-pointer shadow-xs transition-colors"
              >
                Done
              </CneButton>
            </>
          )}
        </CneToolbar>
      </CneModalShell>
    </div>
    </WorkspacePage>
  );
};
