import { CneCreationRecovery } from './CneCreationRecovery';
import { VirtualEmployeeList, EmployeeLabel, employeeKey } from './VirtualEmployeeList';
import { WorkspacePage, requestWorkspaceBack } from '../common/WorkspacePage';
import { CneButton, CneInput, CneModalShell, CneSelect, CneSpinner, CneStatusBadge } from '../common/CneUi';
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Plus,
  Minus,
  Award,
  Users,
  Calendar,
  CheckCircle2,
  Loader2,
  BookOpen
} from 'lucide-react';
import { CNEType, KayakalpModule, Employee, SessionUser } from '../../types';
import { ApiService } from '../../services/api';
import { useToast } from '../Toast';
import { getCachedOfficers, loadOfficersSingleFlight } from '../../services/officerLoader';
import { CneDateTimeFields } from './CneDateTimeFields';
import { WardMultiSelect, WardStaffCounts } from './WardMultiSelect';
import { SmartCneTopicInput } from './SmartCneTopicInput';
import { DropdownRetry } from './DropdownRetry';
import { KayakalpModuleField } from './KayakalpModuleField';
import { CNE_TYPE_CONFIG, RETROSPECTIVE_CNE_TYPES, getCneTypeLabel, validateCneDuration,
  parseCneStartTimestamp
} from '../../utils';

const getIndiaToday = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

interface AddUnscheduledCneModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (cneId?: string) => void;
  areasList: string[];
  staffCounts: WardStaffCounts;
  wardLoading: boolean;
  wardError: string;
  onRetryWards: () => void;
  teachingModes: string[];
  teachingError?:string;teachingLoading?:boolean;onRetryTeaching?:()=>void;
  kayakalpModules: KayakalpModule[];
  kayakalpError?:string;kayakalpLoading?:boolean;onRetryKayakalp?:()=>void;
  officersList: Employee[];
  user: SessionUser | null;
}

export const AddUnscheduledCneModal: React.FC<AddUnscheduledCneModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  areasList,
  staffCounts,
  wardLoading,
  wardError,
  onRetryWards,
  teachingModes, teachingError="", teachingLoading=false,onRetryTeaching,
  kayakalpModules,kayakalpError="",kayakalpLoading=false,onRetryKayakalp,
  officersList,
  user
}) => {
  const { success, error, warning } = useToast();
  const submittingRef = useRef(false);
  const officerLoadRequestRef = useRef(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form State
  const [cneType, setCneType] = useState<CNEType>('UNSCHEDULED_CENTRAL');
  const [topic, setTopic] = useState('');
  const [area, setArea] = useState('');
  const [selectedWards, setSelectedWards] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState(() => getIndiaToday());
  const [fromTime, setFromTime] = useState('09:00');
  const [toDate, setToDate] = useState(() => getIndiaToday());
  const [toTime, setToTime] = useState('10:00');
  const [duration, setDuration] = useState('01:00:00');
  const [fullFromDate, setFullFromDate] = useState(() => `${getIndiaToday()}T09:00`);
  const [fullToDate, setFullToDate] = useState(() => `${getIndiaToday()}T10:00`);
  const [modeOfTeaching, setModeOfTeaching] = useState('');
  const [kayakalpModule, setKayakalpModule] = useState('');
  const [description, setDescription] = useState('');
  const adminRemarks = '';

  // Resource Persons State
  const [selectedRpEmpIds, setSelectedRpEmpIds] = useState<string[]>([]);
  const [rpSearchQuery, setRpSearchQuery] = useState('');
  const [externalRpList, setExternalRpList] = useState<string[]>([]);
  const [externalRpInput, setExternalRpInput] = useState('');

  // Participants State
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [staffSearchQuery, setStaffSearchQuery] = useState('');
  const [externalStaffList, setExternalStaffList] = useState<Array<{name:string;email:string}>>([]);
  const [externalStaffInput, setExternalStaffInput] = useState('');
  const [externalStaffEmail,setExternalStaffEmail]=useState('');

  // Officers Roster
  const [internalOfficers, setInternalOfficers] = useState<Employee[]>(() => {
    if (officersList && officersList.length > 0) return officersList;
    const cached = getCachedOfficers();
    return cached && cached.length > 0 ? cached : [];
  });
  const [isOfficersLoading, setIsOfficersLoading] = useState(false);
  const [resourcePersonsError, setResourcePersonsError] = useState('');

  useEffect(() => {
    const requestId = ++officerLoadRequestRef.current;

    if (!isOpen) {
      setIsOfficersLoading(false);
      return;
    }

    if (officersList && officersList.length > 0) {
      setInternalOfficers(officersList);
      setResourcePersonsError('');
      setIsOfficersLoading(false);
      return;
    }

    const cached = getCachedOfficers();
    if (cached !== null) {
      setInternalOfficers(cached);
      setResourcePersonsError('');
      setIsOfficersLoading(false);
      return;
    }

    setIsOfficersLoading(true);
    setResourcePersonsError('');
    loadOfficersSingleFlight()
      .then((offs) => {
        if (requestId !== officerLoadRequestRef.current) return;

        setInternalOfficers(offs);
        setResourcePersonsError('');
      })
      .catch((err) => {
        if (requestId !== officerLoadRequestRef.current) return;
        console.warn('Failed to load officers for unscheduled modal:', err);
        setResourcePersonsError(err?.message || 'Resource Person roster unavailable.');
      })
      .finally(() => {
        if (requestId === officerLoadRequestRef.current) {
          setIsOfficersLoading(false);
        }
      });

    return () => {
      if (officerLoadRequestRef.current === requestId) {
        officerLoadRequestRef.current += 1;
      }
    };
  }, [isOpen, areasList, officersList.length]);

  const retryResourcePersons = async () => {
    if (isOfficersLoading) return;
    const requestId = ++officerLoadRequestRef.current;
    setIsOfficersLoading(true);
    
    try {
      const officers = await loadOfficersSingleFlight(true);
      if (requestId !== officerLoadRequestRef.current) return;

      setInternalOfficers(officers);setResourcePersonsError('');
    } catch (err: any) {
      if (requestId === officerLoadRequestRef.current) setResourcePersonsError(err?.message || 'Resource Person roster unavailable.');
    } finally {
      if (requestId === officerLoadRequestRef.current) setIsOfficersLoading(false);
    }
  };

  // Do not auto-pick the first Teaching Mode. A new unscheduled CNE requires an explicit choice.
  useEffect(() => {
    if (!isOpen || !modeOfTeaching) return;
    if(teachingLoading||teachingError)return;
    if (!teachingModes.some((name) => name.toLowerCase() === modeOfTeaching.toLowerCase())) {
      setModeOfTeaching('');
    }
  }, [isOpen, teachingModes, modeOfTeaching,teachingLoading,teachingError]);

  if (!isOpen) return null;

  // Filtered Officers for Resource Persons
  const filteredRpOfficers = internalOfficers
    .filter((o) => {
      const q = rpSearchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        String(o?.name || '').toLowerCase().includes(q) ||
        String(o?.employeeId || '').toLowerCase().includes(q) ||
        String(o?.designation || '').toLowerCase().includes(q)
      );
    });

  // Filtered Officers for Staff Participants
  const filteredStaffOfficers = internalOfficers
    .filter((o) => {
      const q = staffSearchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        String(o?.name || '').toLowerCase().includes(q) ||
        String(o?.employeeId || '').toLowerCase().includes(q) ||
        String(o?.designation || '').toLowerCase().includes(q)
      );
    });

  const toggleRp = (empId: string) => {
    setSelectedRpEmpIds((prev) =>
      prev.some(id=>employeeKey(id)===employeeKey(empId)) ? prev.filter((id) => employeeKey(id)!==employeeKey(empId)) : [...prev, empId]
    );
  };

  const handleAddExternalRp = () => {
    const trimmed = externalRpInput.trim();
    if (!trimmed) return;
    if (externalRpList.some((name) => name.trim().toLowerCase() === trimmed.toLowerCase())) {
      warning('This external resource person is already in the list.');
      return;
    }
    setExternalRpList((prev) => [...prev, trimmed]);
    setExternalRpInput('');
  };

  const handleRemoveExternalRp = (idx: number) => {
    setExternalRpList((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleStaff = (empId: string) => {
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

  const handleRemoveExternalStaff = (idx: number) => {
    setExternalStaffList((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting) return;

    if (user?.role !== 'ADMIN') {
      error('Only Administrators can record and finalize unscheduled CNE data.');
      return;
    }

    if (!cneType || !RETROSPECTIVE_CNE_TYPES.includes(cneType)) {
      error('Please select a valid CNE type.');
      return;
    }

    if (!topic.trim()) {
      error('CNE Topic is required.');
      return;
    }
    // Ward choice must be explicit. Never use the first master-list ward as a
    // hidden reporting area when the multi-select is still empty.
    if (selectedWards.length === 0) {
      error('Please select at least one Department / Ward.');
      return;
    }
    const matchesWard = (value: string, name: string): boolean =>
      String(value || '').trim().toUpperCase() === String(name || '').trim().toUpperCase();
    if (!area || !selectedWards.some((name) => matchesWard(name, area))) {
      error('Please select a Primary Ward from your selected Department / Wards.');
      return;
    }
    if (!selectedWards.every((name) => areasList.some((active) => matchesWard(name, active))) ||
        !areasList.some((name) => matchesWard(name, area))) {
      error('One or more selected wards are currently inactive. Please select active wards.');
      return;
    }
    if (!modeOfTeaching.trim() || !teachingModes.some((mode) => mode.toLowerCase() === modeOfTeaching.trim().toLowerCase())) {
      error('Please select an active Teaching Mode.');
      return;
    }
    if (!fullFromDate) {
      error('Conducted From (Date & Time) is required.');
      return;
    }
    if (!fullToDate) {
      error('Conducted To (Date & Time) is required.');
      return;
    }

    const dFrom = parseCneStartTimestamp(fullFromDate);
    const dTo = parseCneStartTimestamp(fullToDate);
    if (!Number.isFinite(dFrom) || !Number.isFinite(dTo)) {
      error('Please enter valid Conducted From and Conducted To date/time values.');
      return;
    }
    if (dTo < dFrom) {
      error('Conducted To date/time cannot be earlier than Conducted From date/time.');
      return;
    }

    const todayIndia = getIndiaToday();
    if (fromDate > todayIndia || toDate > todayIndia) {
      error('Unscheduled completed CNE data cannot be recorded for a future date.');
      return;
    }

    const durationValidation = validateCneDuration(duration.trim(), fullFromDate, fullToDate);
    if (!durationValidation.isValid) {
      error(durationValidation.message);
      return;
    }

    if (selectedRpEmpIds.length === 0 && externalRpList.length === 0) {
      error('Please select at least one Resource Person (Internal or External).');
      return;
    }
    if (selectedStaffIds.length === 0 && externalStaffList.length === 0) {
      error('At least one attended participant is required before recording this CNE as Completed.');
      return;
    }

    const rpNames = selectedRpEmpIds.map((id) => {
      const off = internalOfficers.find((o) => o.employeeId === id);
      return off ? off.name : id;
    });
    if (externalRpList.length > 0) {
      rpNames.push(...externalRpList.map((n) => `${n} (External)`));
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const res = await ApiService.addUnscheduledCNE({
        topic: topic.trim(),
        area,
        participatingWards: selectedWards,
        cneType,
        fromDate: fullFromDate,
        toDate: fullToDate,
        date: fullFromDate,
        duration: duration.trim(),
        resourcePersonEmpId: selectedRpEmpIds.join(', '),
        resourcePersonEmpIds: selectedRpEmpIds,
        resourcePersonName: rpNames.join(', '),
        externalResourcePersons: externalRpList,
        modeOfTeaching,
        kayakalpModule,
        description: description.trim(),
        adminRemarks: adminRemarks.trim(),

        staffEmpIds: selectedStaffIds,
        staffEmpId: selectedStaffIds.join(', '),
        externalParticipants: externalStaffList,
        status: 'Completed',
        isUnscheduled: true
      });

      if (res.success) {
        success('Unscheduled CNE activity recorded and finalized successfully in CNE Schedule.', 'Activity Recorded');
        onSuccess(res.data?.cneId);
        onClose();
      } else {
        if (res.errorCode === 'AREA_INACTIVE') {
          error('This ward/area is currently inactive. Please select an active ward/area.');
        } else if (res.errorCode === 'TEACHING_MODE_INACTIVE') {
          error('The selected Teaching Mode is inactive. Please select an active Teaching Mode.');
        } else {
          error(res.message || 'Failed to record unscheduled CNE.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error recording unscheduled CNE.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <WorkspacePage title={'Record Unscheduled CNE'} onBack={onClose} busy={isSubmitting} dirty={true}>
    <div className="cne-workspace-surface fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <CneModalShell className="cne-workspace-frame cne-modal-frame bg-white rounded-2xl w-[calc(100vw-1rem)] max-w-[1160px] max-h-[calc(100dvh-1rem)] sm:w-[94vw] sm:max-h-[88dvh] flex flex-col shadow-2xl border border-slate-200 relative overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-amber-50/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  Record Unscheduled CNE
                </h3>
                <CneStatusBadge className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
                  Completed / Ad-Hoc
                </CneStatusBadge>
              </div>
              <p className="text-xs text-slate-600">
                Log a completed skills session, unscheduled emergency drill, or past workshop with full attendance directly into CNE Schedule
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={requestWorkspaceBack}
            disabled={isSubmitting}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-40 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="cne-workspace-body p-6 overflow-y-auto flex-1 space-y-5 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
              {/* Column 1: Classification & Topic */}
              <div className="space-y-4 bg-slate-50/60 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                    <span>1. Category & Topic</span>
                  </h4>
                </div>

                {/* CNE Type Dropdown */}
                <div>
                  <label htmlFor="unscheduled-cne-type" className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    CNE Type *
                  </label>
                  <CneSelect
                    required
                    id="unscheduled-cne-type"
                    value={cneType}
                    onChange={(e) => setCneType(e.target.value as CNEType)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  >
                    {RETROSPECTIVE_CNE_TYPES.map((type) => (
                      <option key={type} value={type}>{CNE_TYPE_CONFIG[type].label}</option>
                    ))}
                  </CneSelect>
                </div>

                {/* Topic */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Topic / Subject *
                  </label>
                  <SmartCneTopicInput required id="unscheduled-topic" value={topic} onChange={setTopic} placeholder="e.g. Unscheduled Crash Cart Drill & Rapid Defibrillation" className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none" />
                </div>

                {/* Clinical Ward / Area */}
                <div>
                  <label htmlFor="unscheduled-area" className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    {cneType === 'EXTERNAL_OFFSITE' || cneType === 'EXTERNAL_ONSITE'
                      ? 'Associated Department / Area *'
                      : cneType === 'DEPARTMENTAL'
                        ? 'Venue / Ward / Area *'
                        : 'Clinical Ward / Area *'}
                  </label>
                  <WardMultiSelect
                    availableWards={areasList}
                    eligiblePrimaryWards={areasList}
                    selected={selectedWards}
                    primaryWard={area}
                    staffCounts={staffCounts}
                    showCounts={false}
                    isLoading={wardLoading}
                    loadError={wardError}
                    onRetry={onRetryWards}
                    onChange={(wards, primary) => { setSelectedWards(wards); setArea(primary); }}
                    disabled={isSubmitting}
                    allowSelectAll={user?.role === 'ADMIN'}
                  />
                </div>

                {/* Mode of Teaching */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Mode of Teaching <span className="text-red-600">*</span> <DropdownRetry error={teachingError} loading={teachingLoading} onRetry={onRetryTeaching} label="Teaching modes"/>
                  </label>
                  <CneSelect
                    required
                    value={modeOfTeaching}
                    onChange={(e) => setModeOfTeaching(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  >
                    <option value="" disabled>
                      {teachingModes.length === 0 ? 'No active Teaching Modes available' : '— Select Teaching Mode —'}
                    </option>
                    {teachingModes.map((mode) => (
                      <option key={`unscheduled-teaching-mode-${mode}`} value={mode}>{mode}</option>
                    ))}
                  </CneSelect>
                </div>

                <KayakalpModuleField id="unscheduled-kayakalp" modules={kayakalpModules} error={kayakalpError} loading={kayakalpLoading} onRetry={onRetryKayakalp}
                  value={kayakalpModule} onChange={setKayakalpModule}
                  disabled={isSubmitting} />

                {/* Description */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Session Description / Remarks
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief outline of skills covered, clinical context, or drill objectives..."
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Column 2: Date, Time & Resource Persons */}
              <div className="space-y-4 bg-slate-50/60 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    <span>2. Date & Resource Persons</span>
                  </h4>
                </div>

                {/* Date & Time */}
                <div className="space-y-3">
                  <CneDateTimeFields
                    idPrefix="unscheduled-cne"
                    fromDate={fromDate}
                    fromTime={fromTime}
                    toDate={toDate}
                    toTime={toTime}
                    compact={false}
                    accentColor="indigo"
                    fromLabel="Conducted From (Date & Time)"
                    toLabel="Conducted To (Date & Time)"
                    onChange={({ fromDate: fd, fromTime: ft, toDate: td, toTime: tt, fullFrom, fullTo, calculatedDuration }) => {
                      setFromDate(fd);
                      setFromTime(ft);
                      setToDate(td);
                      setToTime(tt);
                      setFullFromDate(fullFrom);
                      setFullToDate(fullTo);
                      setDuration(calculatedDuration);
                    }}
                  />

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Duration (HH:MM:SS) <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[10px] text-indigo-600 font-semibold">Auto-calculated • Editable</span>
                    </div>
                    <CneInput
                      type="text"
                      placeholder="01:00:00"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      title="Duration (HH:MM:SS)"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">Past dates are fully valid for unscheduled CNE. Today is also allowed; future dates are not allowed for a completed CNE. Only 08:00 AM–05:00 PM is counted per day; overnight hours are excluded.</span>
                  </div>
                </div>

                {/* Resource Persons Selection */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                      Resource Persons / Instructors <span className="text-red-600">*</span>
                    </label>
                    <span className="text-[10px] text-indigo-600 font-bold">
                      {selectedRpEmpIds.length + externalRpList.length} Selected
                    </span>
                  </div>

                  {/* Selected RPs Chips */}
                  {selectedRpEmpIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 bg-white border border-slate-200 rounded-lg max-h-24 overflow-y-auto">
                      {selectedRpEmpIds.map((id, idx) => {
                        const off = internalOfficers.find((o) => o.employeeId === id);
                        return (
                          <span
                            key={`unsched-rp-${id}-${idx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-semibold"
                          >
                            <span>{off ? off.name : id} ({id})</span>
                            <button
                              type="button"
                              onClick={() => toggleRp(id)}
                              className="text-indigo-500 hover:text-indigo-800"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Search internal officers */}
                  <div className="flex justify-end">
                    <DropdownRetry error={resourcePersonsError} loading={isOfficersLoading} onRetry={() => { void retryResourcePersons(); }} label="Resource Persons" />
                  </div>
                  <CneInput
                    type="text"
                    placeholder="Search instructor by name or ID..."
                    value={rpSearchQuery}
                    onChange={(e) => setRpSearchQuery(e.target.value)}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />

                  {/* Filtered suggestions list */}
                  <div className="min-w-0 border border-slate-200 rounded-lg bg-white">
                    {isOfficersLoading ? (
                      <div className="p-3 text-center text-slate-500 flex items-center justify-center gap-2"><CneSpinner className="w-3.5 h-3.5 animate-spin" />Loading Resource Persons...</div>
                    ) : resourcePersonsError && internalOfficers.length===0 ? (
                      <span className="p-2 text-xs text-slate-500">Internal faculty unavailable; external entry remains available.</span>
                    ) : filteredRpOfficers.length === 0 ? (
                      <div className="p-3 text-center text-slate-400">No staff found</div>
                    ) : (
                      <VirtualEmployeeList selectedCount={selectedRpEmpIds.length} items={filteredRpOfficers} query={rpSearchQuery} renderRow={(o, idx) => {
                        const isSelected = selectedRpEmpIds.some(id=>employeeKey(id)===employeeKey(o.employeeId));
                        return (
                          <label
                            key={`unsched-rp-off-${o.employeeId || idx}-${idx}`}
                            className={`w-full px-2.5 py-1.5 text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                              isSelected ? 'bg-indigo-50 text-indigo-900 font-bold' : 'hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <input type="checkbox" checked={isSelected} onChange={() => toggleRp(o.employeeId)}
                              className="rounded accent-indigo-600" />
                            <EmployeeLabel employee={o}/>
                          </label>
                        );
                      }}/>
                    )}
                  </div>

                  {/* External Resource Persons */}
                  <div className="pt-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      External Resource Person (Outside Hospital)
                    </label>
                    <div className="flex gap-2">
                      <CneInput
                        type="text"
                        placeholder="Guest speaker name..."
                        value={externalRpInput}
                        onChange={(e) => setExternalRpInput(e.target.value)}
                        className="flex-1 p-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                      <CneButton
                        type="button"
                        onClick={handleAddExternalRp}
                        className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold hover:bg-slate-700"
                      >
                        + Add
                      </CneButton>
                    </div>
                    {externalRpList.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {externalRpList.map((name, idx) => (
                          <span
                            key={`unsched-ext-rp-${name}-${idx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200 text-slate-800 text-[11px]"
                          >
                            <span>{name}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveExternalRp(idx)}
                              className="text-slate-500 hover:text-slate-800"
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

              {/* Column 3: Attended Participants Roster */}
              <div className="space-y-4 bg-slate-50/60 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-600" />
                    <span>3. Attended Participants <span className="text-red-600">*</span></span>
                  </h4>
                  <CneStatusBadge className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {selectedStaffIds.length + externalStaffList.length} Attendees
                  </CneStatusBadge>
                </div>

                <p className="text-[11px] text-slate-500">
                  Select nursing officers and staff who completed this unscheduled CNE session to record their training credits immediately.
                </p>

                {/* Selected Staff Chips */}
                {selectedStaffIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2 bg-white border border-slate-200 rounded-lg max-h-32 overflow-y-auto">
                    {selectedStaffIds.map((id, idx) => {
                      const off = internalOfficers.find((o) => o.employeeId === id);
                      return (
                        <span
                          key={`unsched-staff-${id}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold"
                        >
                          <span>{off ? off.name : id} ({id})</span>
                          <button
                            type="button"
                            onClick={() => toggleStaff(id)}
                            className="text-emerald-500 hover:text-emerald-800"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Search internal staff */}
                <CneInput
                  type="text"
                  placeholder="Search staff to add as attendees..."
                  value={staffSearchQuery}
                  onChange={(e) => setStaffSearchQuery(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />

                <DropdownRetry error={resourcePersonsError} loading={isOfficersLoading} onRetry={()=>{void retryResourcePersons();}} label="Staff directory"/>
                {/* Filtered staff suggestions */}
                <div className="min-w-0 border border-slate-200 rounded-lg bg-white">
                  {isOfficersLoading ? (
                    <div className="p-3 text-center text-slate-400">Loading roster...</div>
                  ) : filteredStaffOfficers.length === 0 ? (
                    <div className="p-3 text-center text-slate-400">No staff found</div>
                  ) : (
                    <VirtualEmployeeList selectedCount={selectedStaffIds.length} items={filteredStaffOfficers} query={staffSearchQuery} renderRow={(o, idx) => {
                      const isSelected = selectedStaffIds.some(id=>employeeKey(id)===employeeKey(o.employeeId));
                      return (
                        <button
                          key={`unsched-staff-off-${o.employeeId || idx}-${idx}`}
                          type="button"
                          onClick={() => toggleStaff(o.employeeId)}
                          className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between transition-colors ${
                            isSelected ? 'bg-emerald-50 text-emerald-900 font-bold' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <EmployeeLabel employee={o}/>
                          {isSelected ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Plus className="w-3.5 h-3.5 text-slate-400" />}
                        </button>
                      );
                    }}/>
                  )}
                </div>

                {/* External Participants */}
                <div className="pt-2 border-t border-slate-200">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    External / Visiting Attendees
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <CneInput
                      type="text"
                      placeholder="External attendee name..."
                      value={externalStaffInput}
                      onChange={(e) => setExternalStaffInput(e.target.value)}
                      className="flex-1 p-2 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                    <CneInput type="email" aria-label="External attendee email" placeholder="Email address" value={externalStaffEmail} onChange={e=>setExternalStaffEmail(e.target.value)} className="flex-1 min-w-0 p-2 border border-slate-300 rounded-lg text-xs"/>
                    <CneButton
                      type="button"
                      onClick={handleAddExternalStaff}
                      className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold hover:bg-slate-700"
                    >
                      + Add
                    </CneButton>
                  </div>
                  {externalStaffList.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {externalStaffList.map((name, idx) => (
                        <span
                          key={`unsched-ext-staff-${name.email}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200 text-slate-800 text-[11px]"
                        >
                          <span className="min-w-0"><span className="block break-words font-semibold">{name.name}</span><span className="block break-all text-[10px] font-normal text-slate-600">{name.email}</span></span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExternalStaff(idx)}
                            className="text-slate-500 hover:text-slate-800"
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
          </div>

          {/* Footer Actions */}
          <div className="cne-workspace-actions px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between shrink-0 bg-slate-50/80">
            <CneCreationRecovery retrospective={true} busy={isSubmitting} onBusy={v=>{submittingRef.current=v;setIsSubmitting(v);}} onError={error} onRecovered={id=>{success('Original CNE and attendance confirmed; no duplicate created.');onSuccess(id);onClose();}}/>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Will be published to CNE Schedule with status <strong>Completed</strong></span>
            </div>

            <div className="flex items-center gap-3">
              <CneButton
                type="button"
                onClick={requestWorkspaceBack}
                disabled={isSubmitting}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </CneButton>


              <CneButton
                type="submit"
                id="btn-submit-unscheduled-cne"
                disabled={isSubmitting}
                className="flex items-center gap-2 px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <CneSpinner className="w-4 h-4 animate-spin" />
                    <span>Recording CNE...</span>
                  </>
                ) : (
                  <>
                    <Award className="w-4 h-4" />
                    <span>Record &amp; Finalize CNE</span>
                  </>
                )}
              </CneButton>
            </div>
          </div>
        </form>
      </CneModalShell>
    </div>
    </WorkspacePage>
  );
};
