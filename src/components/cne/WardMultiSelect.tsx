import React, { useMemo, useState, useEffect, useRef } from 'react';
import { ChevronDown, Search, Loader2 } from 'lucide-react';
import { DropdownRetry } from './DropdownRetry';

export type WardStaffCounts = Record<string, number | null>;

/** Only the canonical primary ward is used for ownership and reporting. */
export function choosePrimaryWard(current: string, selected: string[], eligible: string[]): string {
  const eligibleKeys = new Set(eligible.map((x) => x.trim().toUpperCase()));
  const active = selected.filter((x) => eligibleKeys.has(x.trim().toUpperCase()));
  return active.some((x) => x.trim().toUpperCase() === current.trim().toUpperCase())
    ? active.find((x) => x.trim().toUpperCase() === current.trim().toUpperCase()) || ''
    : active[0] || '';
}

interface Props {
  availableWards: string[];
  eligiblePrimaryWards: string[];
  selected: string[];
  primaryWard: string;
  staffCounts: WardStaffCounts;
  staffCountError?: string;
  isLoading?: boolean;
  loadError?: string;
  onRetry?: () => void;
  showCounts?: boolean;
  onChange: (selected: string[], primary: string) => void;
  disabled?: boolean;
  allowSelectAll?: boolean; // Admin-only: caller MUST gate by authenticated role
}

export const WardMultiSelect: React.FC<Props> = ({
  availableWards,
  eligiblePrimaryWards,
  selected,
  primaryWard,
  staffCounts,
  staffCountError,
  isLoading = false,
  loadError = '',
  onRetry,
  showCounts = true,
  onChange,
  disabled,
  allowSelectAll = false
}) => {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (disabled || isLoading || loadError) setExpanded(false);
  }, [disabled, isLoading, loadError]);

  useEffect(() => {
    if (!expanded) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [expanded]);

  const displayed = useMemo(
    () => (allowSelectAll && selected.some(x => x.trim().toUpperCase() === 'CNE CELL') ? ['CNE Cell', ...availableWards.filter(w => w.trim().toUpperCase() !== 'CNE CELL')] : availableWards).filter((name) => name.toLowerCase().includes(query.toLowerCase().trim())),
    [availableWards, query, allowSelectAll, selected]
  );

  const selectedTotal = selected.reduce((sum: number, name) => {
    if (name.trim().toUpperCase() === 'CNE CELL') return sum;
    const value = staffCounts[name.trim().toUpperCase()];
    return sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  }, 0);

  const eligible = new Set([...eligiblePrimaryWards, ...(allowSelectAll ? ['CNE Cell'] : [])].map((x) => x.trim().toUpperCase()));
  const allWardNames = useMemo(() => ['CNE Cell', ...availableWards.filter(w => w.trim().toUpperCase() !== 'CNE CELL')], [availableWards]);
  const allSelected = allowSelectAll && allWardNames.every(w => selected.some(s => s.trim().toUpperCase() === w.trim().toUpperCase()));

  const toggleWard = (name: string) => {
    if (disabled || isLoading || loadError) return;
    const next = selected.some((x) => x.toUpperCase() === name.toUpperCase())
      ? selected.filter((x) => x.toUpperCase() !== name.toUpperCase())
      : [...selected, name];
    onChange(next, choosePrimaryWard(primaryWard, next, allowSelectAll ? [...eligiblePrimaryWards, 'CNE Cell'] : eligiblePrimaryWards));
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1">
      <button
        type="button"
        disabled={disabled || isLoading || Boolean(loadError) || availableWards.length === 0}
        aria-expanded={expanded}
        onClick={() => setExpanded((old) => !old)}
        className="w-full flex justify-between items-center gap-2 bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-left text-xs focus:ring-2 focus:ring-purple-500 disabled:opacity-60"
      >
        <span className="font-semibold text-purple-900">
          {isLoading ? 'Loading wards and staff counts...' : loadError ? 'Ward data unavailable' : !availableWards.length ? 'No active wards available' : selected.length ? `${selected.length} ward${selected.length > 1 ? 's' : ''} selected` : 'Select Department / Ward...'}
        </span>
        {isLoading ? <Loader2 className="w-3.5 h-3.5 text-purple-600 animate-spin" aria-label="Loading wards and staff counts" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
      </button>
      <DropdownRetry error={loadError} loading={isLoading} onRetry={onRetry} label="wards and staff counts" />
      </div>

      {expanded && !isLoading && !loadError && (
        <div className="mt-1 rounded-lg border border-slate-300 bg-white shadow-lg p-2 max-h-64 sm:max-h-80 flex flex-col z-50">
          <label className="flex items-center gap-2 border border-slate-200 rounded-md px-2 py-1 mb-2 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search wards"
              className="text-xs w-full outline-none"
            />
          </label>
          {allowSelectAll && <label className="flex items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-2 py-2 mb-2 cursor-pointer shrink-0">
            <input type="checkbox" checked={allSelected} disabled={disabled} onChange={(e) => {
              if (disabled) return;
              if (e.target.checked) onChange(allWardNames, 'CNE Cell');
              else onChange([], '');
            }} className="accent-teal-700" />
            <span className="text-xs font-bold text-teal-900">Select All Active Wards</span>
            <span className="text-[10px] text-teal-700">Primary: CNE Cell</span>
          </label>}
          <div className="space-y-0.5 min-h-0 flex-1 max-h-40 sm:max-h-52 overflow-y-auto overscroll-contain">
            {displayed.map((name) => {
              const active = selected.some((x) => x.trim().toUpperCase() === name.trim().toUpperCase());
              const count = staffCounts[name.trim().toUpperCase()];
              const isPrimary = primaryWard.trim().toUpperCase() === name.trim().toUpperCase();
              return (
                <label key={name} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    disabled={disabled}
                    onChange={() => toggleWard(name)}
                    className="accent-purple-700"
                  />
                  <span className="flex-1 text-xs text-slate-800">
                    {name} {showCounts ? (staffCountError ? '(staff count unavailable)' : `(${typeof count === 'number' && Number.isFinite(count) ? count : 0} staff)`) : ''}
                  </span>
                  {isPrimary && (
                    <span className="text-[10px] font-semibold bg-purple-100 text-purple-800 px-1 rounded">Primary</span>
                  )}
                  {!eligible.has(name.trim().toUpperCase()) && (
                    <span className="text-[9px] text-slate-500">Participating only</span>
                  )}
                </label>
              );
            })}
            {!displayed.length && <p className="text-xs text-slate-500 px-2 py-1">No matching wards</p>}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0 bg-white">
            <span className="text-xs text-slate-600" aria-live="polite">{selected.length} selected</span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="px-4 py-2 min-h-9 bg-teal-700 text-white rounded-md text-xs font-semibold hover:bg-teal-800 focus-visible:ring-2 focus-visible:ring-teal-600"
            >Done</button>
          </div>
        </div>
      )}

      {selected.length > 0 && (
        <div className="mt-1.5 text-[11px] text-slate-600 space-y-1">
          <p className="break-words">{selected.join(', ')}</p>
          {showCounts && (
            <p>{selected.length} ward(s) · Total Allotted Staff: <strong>{staffCountError ? 'Unavailable' : selectedTotal}</strong></p>
          )}
          {!primaryWard && (
            <p className="text-rose-600">Select at least one ward within your authorized responsibility.</p>
          )}
        </div>
      )}
      {!loadError && (
        <>
          {showCounts && staffCountError && (
            <p role="alert" className="mt-1 text-[11px] text-amber-700">{staffCountError}</p>
          )}
        </>
      )}
    </div>
  );
};
