import {LegacyPopup} from './common/LegacyPopup';
import { CneButton, CneCard, CneInput, CnePagination, CneSpinner, CneTableShell } from './common/CneUi';
import { PageHeader } from './common/PageHeader';
import { ShieldCheck as PageRoleIcon } from 'lucide-react';
import {DropdownRetry} from './cne/DropdownRetry';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,

  KeyRound,
  Loader2,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus
} from 'lucide-react';
import { Employee, SessionUser, UserRole } from '../types';
import { ApiService } from '../services/api';
import { useToast } from './Toast';
import { getCachedOfficers, loadOfficersSingleFlight } from '../services/officerLoader';

interface AdminRolesProps {
  user: SessionUser;
}

export interface OfficerRoleState {
  role: UserRole;
  assignedAreas: string[];
  area?: string;
}

export const ROLE_SORT_PRIORITY: Record<string, number> = {
  ADMIN: 0,
  AREA_INCHARGE: 1,
  EMPLOYEE: 2,
};

export const getRolePriority = (role?: string): number => {
  const norm = String(role || '').trim().toUpperCase();
  return ROLE_SORT_PRIORITY[norm] ?? 99;
};

export const getUserRolePriority = (
  officer: Employee,
  rolesMap?: { [empId: string]: OfficerRoleState }
): number => {
  const empId = (officer.employeeId || '').toLowerCase().trim();
  const roleState = rolesMap ? rolesMap[empId] : undefined;

  // Role sheet is authoritative. Areas, officer directory and job designation
  // must never imply AREA_INCHARGE or ADMIN privileges.
  return getRolePriority(roleState?.role || 'EMPLOYEE');
};

export const compareEmployeeIdOrName = (a: Employee, b: Employee): number => {
  const idA = String(a.employeeId || '').trim();
  const idB = String(b.employeeId || '').trim();
  if (idA && idB) {
    const comp = idA.localeCompare(idB, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (comp !== 0) return comp;
  } else if (idA) {
    return -1;
  } else if (idB) {
    return 1;
  }

  return String(a.name || '').localeCompare(
    String(b.name || ''),
    undefined,
    {
      numeric: true,
      sensitivity: 'base',
    }
  );
};

interface AreaMultiSelectProps {
  employeeId: string;
  assignedAreas: string[];
  areasList: string[];
  areasError?:string;areasBusy?:boolean;onRetryAreas?:()=>void;
  disabled?: boolean;
  onSave: (newAreas: string[]) => void;
}

const AreaMultiSelect: React.FC<AreaMultiSelectProps> = ({
  assignedAreas,
  areasList,areasError="",areasBusy=false,onRetryAreas,
  disabled,
  onSave
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draftAreas, setDraftAreas] = useState<string[]>(assignedAreas);
  const [filterText, setFilterText] = useState('');
  const popoverRef = React.useRef<HTMLDivElement>(null);

  // Sync draft state with assignedAreas whenever assignedAreas updates and popover is closed
  useEffect(() => {
    if (!isOpen) {
      setDraftAreas(assignedAreas);
    }
  }, [assignedAreas, isOpen]);

  const filteredAreas = React.useMemo(() => {
    if (!filterText.trim()) return areasList;
    const q = filterText.toLowerCase();
    return areasList.filter((a) => a.toLowerCase().includes(q));
  }, [areasList, filterText]);

  const handleOpen = () => {
    if (disabled) return;
    setDraftAreas([...assignedAreas]);
    setFilterText('');
    setIsOpen(true);
  };

  const handleCancel = () => {
    setDraftAreas([...assignedAreas]);
    setIsOpen(false);
  };

  const handleDone = () => {
    setIsOpen(false);
    const isDifferent =
      draftAreas.length !== assignedAreas.length ||
      draftAreas.some((a) => !assignedAreas.includes(a)) ||
      assignedAreas.some((a) => !draftAreas.includes(a));
    if (isDifferent) {
      onSave(draftAreas);
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        handleCancel();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, assignedAreas]);

  const toggleArea = (area: string) => {
    setDraftAreas((prev) =>
      prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area]
    );
  };

  return (
    <div className="relative inline-block text-left" ref={popoverRef}><DropdownRetry error={areasError} loading={areasBusy} onRetry={onRetryAreas} label="Clinical areas"/>
      <button
        type="button"
        disabled={disabled}
        onClick={isOpen ? handleCancel : handleOpen}
        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
          assignedAreas.length === 0
            ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
            : 'bg-teal-50 text-teal-800 border-teal-300 hover:bg-teal-100'
        }`}
        title="Assign or modify clinical areas/wards"
      >
        {assignedAreas.length === 0 ? (
          <>
            <Plus className="w-3 h-3 text-amber-700" />
            <span>Assign Ward</span>
          </>
        ) : (
          <>
            <span>{assignedAreas.length} Ward{assignedAreas.length > 1 ? 's' : ''} Assigned</span>
            <ChevronDown className="w-3 h-3 text-teal-700" />
          </>
        )}
      </button>

      {/* Floating Multi-Select Dropdown with Local Draft */}
      {isOpen && (
        <div className="absolute left-0 z-50 mt-1 w-72 bg-white rounded-xl border border-slate-200 shadow-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
            <span className="text-xs font-bold text-slate-800">
              Assign Wards / Areas ({draftAreas.length} selected)
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100 cursor-pointer"
              title="Close and discard changes"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search Box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <CneInput
              type="text"
              placeholder="Search wards..."
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              className="w-full pl-7 pr-2 py-1 text-xs border border-slate-200 rounded-lg focus:outline-hidden focus:border-teal-500"
            />
          </div>

          {/* Quick Actions */}
          <div className="flex items-center justify-between text-[11px] text-teal-700 px-0.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const toAdd = filteredAreas.filter((a) => !draftAreas.includes(a));
                setDraftAreas((prev) => [...prev, ...toAdd]);
              }}
              className="hover:underline font-semibold cursor-pointer"
            >
              Select All Filtered
            </button>
            <button
              type="button"
              onClick={() => setDraftAreas([])}
              className="hover:underline font-semibold text-rose-600 cursor-pointer"
            >
              Clear All
            </button>
          </div>

          {/* Scrollable list of wards */}
          <div className="max-h-52 overflow-y-auto space-y-0.5 divide-y divide-slate-50 pr-1">
            {filteredAreas.length === 0 ? (
              <div className="text-xs text-slate-400 py-3 text-center">No matching wards</div>
            ) : (
              filteredAreas.map((area) => {
                const isChecked = draftAreas.includes(area);
                return (
                  <label
                    key={area}
                    className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-800 rounded-md hover:bg-teal-50/60 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleArea(area)}
                      className="rounded text-teal-600 focus:ring-teal-500 border-slate-300 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className={`truncate ${isChecked ? 'font-bold text-teal-900' : 'text-slate-700'}`}>
                      {area}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          {/* Footer Done Button */}
          <div className="border-t border-slate-100 pt-1.5 flex justify-end">
            <CneButton
              type="button"
              onClick={handleDone}
              className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors shadow-2xs"
            >
              Done
            </CneButton>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminRoles: React.FC<AdminRolesProps> = ({ user }) => {
  const [officers, setOfficers] = useState<Employee[]>(() => getCachedOfficers() || []);
  const [rolesMap, setRolesMap] = useState<{ [empId: string]: OfficerRoleState }>({});
  const [areasList, setAreasList] = useState<string[]>([]);
  const [areasError,setAreasError]=useState(''),[areasBusy,setAreasBusy]=useState(false);const areasPending=React.useRef(false);
  const loadAreas=async(fresh=false)=>{if(areasPending.current)return;areasPending.current=true;setAreasBusy(true);try{const res=await ApiService.getAreas(fresh);if(!res.success||!Array.isArray(res.data))throw new Error(res.message||'Unable to load clinical areas.');setAreasList(res.data.filter(a=>a.status==='ACTIVE').map(a=>a.name));setInactiveAreaNames(new Set(res.data.filter(a=>a.status==='INACTIVE').map(a=>String(a.name||'').trim().toUpperCase()).filter(Boolean)));setAreasError('');}catch(e){setAreasError(e instanceof Error?e.message:'Unable to load clinical areas.');}finally{areasPending.current=false;setAreasBusy(false);}};
  const [inactiveAreaNames, setInactiveAreaNames] = useState<Set<string>>(() => new Set<string>());
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [resettingId, setResettingId] = useState<string | null>(null);
  const resettingRef = useRef(false);
  const [updatingEmpId, setUpdatingEmpId] = useState<string | null>(null);
  const updatingEmpIdRef = useRef<string | null>(null);
  const [confirmResetOfficer, setConfirmResetOfficer] = useState<{ empId: string; name: string } | null>(null);
  const [removingWardKeys, setRemovingWardKeys] = useState<Set<string>>(() => new Set<string>());
  const removingWardsRef = useRef<Set<string>>(new Set<string>());

  const { success, error } = useToast();

  useEffect(() => {
    loadRolesData();
  }, []);

  const loadRolesData = async () => {
    setLoading(true);
    // Non-blocking background officer directory loading
    loadOfficersSingleFlight()
      .then((officersData) => {
        if (officersData && officersData.length > 0) {
          setOfficers(officersData);
        }
      })
      .catch(() => {});

    try {
      const [rolesRes] = await Promise.all([ApiService.getRoles(),loadAreas()]);


      if (rolesRes.success && rolesRes.data) {
        const map: { [empId: string]: OfficerRoleState } = {};
        rolesRes.data.forEach((r: any) => {
          const empId = (r.employeeId || '').trim().toLowerCase();
          if (empId) {
            // Extract assignedAreas from array or parse from area / departmentarea / department / ward string
            let assignedAreas: string[] = [];
            if (Array.isArray(r.assignedAreas) && r.assignedAreas.length > 0) {
              assignedAreas = r.assignedAreas.map((a: any) => String(a).trim()).filter(Boolean);
            } else {
              const rawAreaStr = r.area || r.assignedAreas || r.departmentarea || r.department || r.ward || '';
              if (typeof rawAreaStr === 'string' && rawAreaStr.trim()) {
                assignedAreas = rawAreaStr
                  .split(/[,;\n]+/)
                  .map((s) => s.trim())
                  .filter(Boolean);
              }
            }

            // Deduplicate assigned wards
            assignedAreas = Array.from(new Set(assignedAreas));

            // Explicit Role sheet selection alone determines permissions.
            const effectiveRole: UserRole = r.role === 'ADMIN' || r.role === 'AREA_INCHARGE'
              ? r.role : 'EMPLOYEE';

            const areaString = assignedAreas.join(', ');

            map[empId] = {
              role: effectiveRole,
              assignedAreas,
              area: areaString || r.area || ''
            };
          }
        });
        setRolesMap(map);
      }
    } catch (e: any) {
      error('Failed to load role permissions.');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (
    empId: string,
    newRole: UserRole,
    targetAssignedAreas?: string[]
  ) => {
    const normId = empId.toLowerCase().trim();
    const prev: OfficerRoleState = rolesMap[normId] || {
      role: 'EMPLOYEE',
      assignedAreas: [],
      area: ''
    };

    let nextAssignedAreas: string[] = [];
    if (newRole === 'ADMIN') {
      nextAssignedAreas = [];
    } else if (targetAssignedAreas !== undefined) {
      nextAssignedAreas = targetAssignedAreas.map((a) => a.trim()).filter(Boolean);
    } else {
      // Area assignment is independent of role; even an EMPLOYEE can have
      // descriptive assigned areas without management permissions.
      nextAssignedAreas = [...prev.assignedAreas];
    }

    // Deduplicate
    nextAssignedAreas = Array.from(new Set(nextAssignedAreas));

    const effectiveRole: UserRole = newRole;
    if (newRole === 'AREA_INCHARGE' && nextAssignedAreas.length === 0) {
      error('Assign at least one ward before setting AREA_INCHARGE. Wards alone never change the role.');
      return;
    }

    const nextAreaString = nextAssignedAreas.join(', ');

    // Avoid redundant update calls
    const areasUnchanged =
      prev.assignedAreas.length === nextAssignedAreas.length &&
      prev.assignedAreas.every((a, i) => a === nextAssignedAreas[i]);
    if (prev.role === effectiveRole && areasUnchanged && targetAssignedAreas === undefined) return;
    if (updatingEmpIdRef.current === empId || updatingEmpId) return;

    updatingEmpIdRef.current = empId;
    setUpdatingEmpId(empId);
    try {
      const res = await ApiService.updateRole(empId, effectiveRole, nextAssignedAreas);
      if (res.success) {
        success(
          `Role for ${empId} updated to ${effectiveRole}${
            effectiveRole === 'AREA_INCHARGE' && nextAssignedAreas.length > 0
              ? ` (${nextAreaString})`
              : ''
          }.`,
          'Role Updated'
        );
        setRolesMap((prevMap) => ({
          ...prevMap,
          [normId]: {
            role: effectiveRole,
            assignedAreas: nextAssignedAreas,
            area: nextAreaString
          }
        }));
      } else {
        if (res.errorCode === 'AREA_INACTIVE') {
          error('This ward/area is currently inactive. Please select an active ward/area.');
        } else {
          error(res.message || 'Failed to update role.');
        }
        setRolesMap((prevMap) => ({
          ...prevMap,
          [normId]: prev
        }));
      }
    } catch (e: any) {
      error(e?.message || 'Error updating role.');
      setRolesMap((prevMap) => ({
        ...prevMap,
        [normId]: prev
      }));
    } finally {
      updatingEmpIdRef.current = null;
      setUpdatingEmpId(null);
    }
  };

  const handleRemoveWard = async (empId: string, wardToRemove: string) => {
    const removeKey = `${empId}:${wardToRemove}`;
    // Defensive guard: return immediately if already removing this ward
    if (removingWardsRef.current.has(removeKey)) return;
    if (updatingEmpId === empId) return;

    // Synchronously set removing state before any async calls
    removingWardsRef.current.add(removeKey);
    setRemovingWardKeys((prev) => {
      const next = new Set(prev);
      next.add(removeKey);
      return next;
    });

    try {
      const normId = empId.toLowerCase().trim();
      const current = rolesMap[normId];
      const currentAreas = current?.assignedAreas || [];
      const updatedAreas = currentAreas.filter((w) => w !== wardToRemove);
      const targetRole: UserRole = current?.role || 'EMPLOYEE';
      if (targetRole === 'AREA_INCHARGE' && updatedAreas.length === 0) {
        error('Change the role to EMPLOYEE explicitly before removing the final assigned ward.');
        return;
      }
      await handleRoleChange(empId, targetRole, updatedAreas);
    } finally {
      removingWardsRef.current.delete(removeKey);
      setRemovingWardKeys((prev) => {
        const next = new Set(prev);
        next.delete(removeKey);
        return next;
      });
    }
  };

  const executeAdminResetPassword = async (empId: string, name: string) => {
    if (resettingRef.current || resettingId) return;
    resettingRef.current = true;
    setResettingId(empId);
    try {
      const res = await ApiService.adminResetPassword(empId);
      if (res.success) {
        success(res.message || `Password access for ${name} has been reset. The employee must use Create / Reset Password.`, 'Password Access Reset');
        setConfirmResetOfficer(null);
      } else {
        error(res.message || 'Failed to reset password access.');
      }
    } catch (e: any) {
      error('Error resetting employee password access.');
    } finally {
      resettingRef.current = false;
      setResettingId(null);
    }
  };

  const PAGE_SIZE = 50;
  const [currentPage, setCurrentPage] = useState(1);

  const filteredOfficers = useMemo(() => {
    if (!searchTerm.trim()) return officers;
    const q = searchTerm.toLowerCase();
    return officers.filter((o) => {
      const empId = (o.employeeId || '').toLowerCase().trim();
      const roleObj = rolesMap[empId];
      const roleStr = (roleObj?.role || 'EMPLOYEE').toLowerCase();
      const areaStr = (roleObj?.area || (roleObj?.assignedAreas || []).join(', ')).toLowerCase();
      return (
        (o.name || '').toLowerCase().includes(q) ||
        (o.employeeId || '').toLowerCase().includes(q) ||
        (o.designation || '').toLowerCase().includes(q) ||
        roleStr.includes(q) ||
        areaStr.includes(q)
      );
    });
  }, [officers, searchTerm, rolesMap]);

  // Reset to page 1 whenever the search term changes
  const handleSearchChange = (val: string) => {
    setSearchTerm(val);
    setCurrentPage(1);
  };

  const sortedFilteredOfficers = useMemo(() => {
    return [...filteredOfficers].sort((a, b) => {
      const roleDiff =
        getUserRolePriority(a, rolesMap) -
        getUserRolePriority(b, rolesMap);

      if (roleDiff !== 0) {
        return roleDiff;
      }

      return compareEmployeeIdOrName(a, b);
    });
  }, [filteredOfficers, rolesMap]);

  const totalPages = Math.max(1, Math.ceil(sortedFilteredOfficers.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedOfficers = useMemo(() => {
    const start = (safeCurrentPage - 1) * PAGE_SIZE;
    return sortedFilteredOfficers.slice(start, start + PAGE_SIZE);
  }, [sortedFilteredOfficers, safeCurrentPage]);

  return (
    <div className="cne-page-screen space-y-4 pb-4 sm:space-y-5">
      {/* Schedule-inspired compact header with search beside the Role title. */}
      <div className="space-y-2">
        <PageHeader title="Roles & Permissions" icon={<PageRoleIcon className="h-3.5 w-3.5"/>} endIcon={<PageRoleIcon className="h-5 w-5"/>} subtitle="Manage explicit roles and assigned wards · Admin & Employee RBAC"/>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto lg:items-center">
            <div className="relative w-full sm:flex-1 lg:w-[330px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" aria-hidden="true" />
              <CneInput id="role-search" type="search" aria-label="Search nursing officer by name, ID or designation"
                placeholder="Search name, ID, designation..." value={searchTerm}
                onChange={e => handleSearchChange(e.target.value)}
                className="w-full min-h-10 pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus-visible:outline-2 focus-visible:outline-teal-600" />
            </div>
            
          </div>
        </div>
      </div>

      {/* Roles Table */}
      <CneCard className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden 2xl:overflow-visible">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
            <span className="text-xs font-medium">Loading data</span>
          </div>
        ) : (
          <>
            <CneTableShell className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain cne-page-scroll-table" role="region" aria-label="Employee roles" tabIndex={0}>
              <table className="w-full min-w-[860px] text-left text-xs border-collapse">
              <thead>
                <tr className="bg-teal-50 border-b border-teal-200 text-slate-700 font-bold uppercase text-[11px]">
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Employee ID</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Officer Name</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Designation</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Assigned Role</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Assign Ward</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4">Assigned Wards</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3 px-4 text-right">Password Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedOfficers.map((officer) => {
                  const empId = (officer.employeeId || '').toLowerCase().trim();
                  const roleObj: OfficerRoleState = rolesMap[empId] || { role: 'EMPLOYEE', assignedAreas: [], area: '' };
                  const role: UserRole = roleObj.role;
                  const assignedAreas: string[] = roleObj.assignedAreas || [];
                  const isCurrentLoggedUser = empId === (user.employeeId || '').toLowerCase().trim();
                  const isResetting = resettingId === officer.employeeId;

                  return (
                    <tr key={officer.employeeId} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {officer.employeeId}
                        {isCurrentLoggedUser && (
                          <span className="ml-2 text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-normal">
                            You
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {officer.name}
                      </td>

                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {officer.designation}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <select
                            value={role}
                            disabled={updatingEmpId === officer.employeeId}
                            onChange={(e) => handleRoleChange(officer.employeeId, e.target.value as UserRole)}
                            className={`px-3 py-1 text-xs font-bold rounded-lg border focus:outline-hidden disabled:opacity-60 cursor-pointer ${
                              role === 'ADMIN'
                                ? 'bg-purple-50 text-purple-900 border-purple-300'
                                : role === 'AREA_INCHARGE'
                                ? 'bg-teal-50 text-teal-900 border-teal-300'
                                : 'bg-slate-100 text-slate-800 border-slate-300'
                            }`}
                          >
                            <option value="EMPLOYEE">EMPLOYEE</option>
                            <option value="AREA_INCHARGE">AREA_INCHARGE</option>
                            <option value="ADMIN">ADMIN</option>
                          </select>

                          {updatingEmpId === officer.employeeId && (
                            <CneSpinner className="w-3.5 h-3.5 animate-spin text-purple-700 shrink-0" />
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {role !== 'ADMIN' ? (
                          <AreaMultiSelect
                            employeeId={officer.employeeId}
                            assignedAreas={assignedAreas}
                            areasList={areasList} areasError={areasError} areasBusy={areasBusy} onRetryAreas={()=>{void loadAreas(true);}}
                            disabled={updatingEmpId === officer.employeeId}
                            onSave={(newAreas) => {
                              // Editing wards cannot change role; server rejects
                              // an Area Incharge with no assigned areas.
                              handleRoleChange(officer.employeeId, role, newAreas);
                            }}
                          />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {role !== 'ADMIN' && assignedAreas.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[320px]">
                            {assignedAreas.map((ward) => {
                              const removeKey = `${officer.employeeId}:${ward}`;
                              const isRemoving = removingWardKeys.has(removeKey);
                              const isOfficerUpdating = updatingEmpId === officer.employeeId;
                              const isWardInactive = inactiveAreaNames.has(ward.trim().toUpperCase());

                              return (
                                <span
                                  key={ward}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    isWardInactive
                                      ? 'bg-slate-100 text-slate-600 border-slate-300'
                                      : 'bg-teal-50 text-teal-900 border-teal-200'
                                  }`}
                                >
                                  <span>{isWardInactive ? `${ward} — Inactive` : ward}</span>
                                  <button
                                    type="button"
                                    disabled={isRemoving || isOfficerUpdating}
                                    onClick={() => handleRemoveWard(officer.employeeId, ward)}
                                    className="text-teal-600 hover:text-rose-600 hover:bg-rose-50 rounded p-0.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    title={isRemoving ? `Removing ${ward}...` : `Remove ${ward}`}
                                    aria-label={`Remove ${ward}`}
                                  >
                                    {isRemoving ? (
                                      <CneSpinner className="w-3 h-3 animate-spin text-teal-700" />
                                    ) : (
                                      <X className="w-3 h-3" />
                                    )}
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <CneButton
                          type="button"
                          onClick={() => setConfirmResetOfficer({ empId: officer.employeeId, name: officer.name })}
                          disabled={isResetting || updatingEmpId === officer.employeeId}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                          title="Clear the current password and require registered-email OTP verification"
                        >
                          {isResetting ? (
                            <CneSpinner className="w-3 h-3 animate-spin text-amber-600" />
                          ) : (
                            <KeyRound className="w-3 h-3 text-amber-600" />
                          )}
                          <span>{isResetting ? 'Resetting...' : 'Require Password Reset'}</span>
                        </CneButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CneTableShell>

          {/* Pagination Controls */}
          {sortedFilteredOfficers.length > 0 && (
            <CnePagination className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="font-medium">
                Showing <span className="font-bold text-slate-900">{(safeCurrentPage - 1) * PAGE_SIZE + 1}</span> to{' '}
                <span className="font-bold text-slate-900">{Math.min(safeCurrentPage * PAGE_SIZE, sortedFilteredOfficers.length)}</span> of{' '}
                <span className="font-bold text-slate-900">{sortedFilteredOfficers.length}</span> officers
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
        </>
      )}
    </CneCard>

      {/* Admin Require Password Reset Confirmation Modal */}
      {confirmResetOfficer && (
        <LegacyPopup label="Require password reset" onRequestClose={()=>setConfirmResetOfficer(null)} canClose={resettingId === null} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Require Password Reset?</h3>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Clear the current password for <strong className="text-slate-800">{confirmResetOfficer.name}</strong> ({confirmResetOfficer.empId})? Existing sessions will be invalidated, and the employee must use <strong className="text-slate-800">Create / Reset Password</strong> and verify the registered email before signing in again.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <CneButton
                type="button"
                onClick={() => setConfirmResetOfficer(null)}
                disabled={resettingId !== null}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-40"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={() => executeAdminResetPassword(confirmResetOfficer.empId, confirmResetOfficer.name)}
                disabled={resettingId !== null}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {resettingId === confirmResetOfficer.empId ? (
                  <>
                    <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                    <span>Resetting Access...</span>
                  </>
                ) : (
                  <span>Require Password Reset</span>
                )}
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}
    </div>
  );
};
