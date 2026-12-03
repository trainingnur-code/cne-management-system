import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, ChevronDown, Download, FileSpreadsheet, LoaderCircle, RefreshCw, Search, Users, X } from 'lucide-react';
import type { CNEAttendanceAnalysisResult, CNEAttendancePerson, CNEAttendanceSessionsResult, SessionUser } from '../types';
import { ApiService } from '../services/api';

const CNE_TYPES: Record<string, string> = {
  CENTRAL: 'Central CNE', WARD_LEVEL: 'Ward-Level CNE', DEPARTMENTAL: 'Departmental CNE',
  UNSCHEDULED_CENTRAL: 'Unscheduled Central', UNSCHEDULED_WARD_LEVEL: 'Unscheduled Ward-Level',
  EXTERNAL_OFFSITE: 'External Offsite', EXTERNAL_ONSITE: 'External Onsite'
};
const sources: Record<string, string> = { ALL: 'Any source', MANUAL: 'Manual', QR: 'QR', POST_TEST: 'Post-Test', RETROSPECTIVE: 'Retrospective' };
const card = 'min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4';
const label = 'mb-1 block text-xs font-semibold text-slate-600';
const control = 'min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function safeCsv(value: string | number | boolean | null | undefined): string {
  const raw = String(value ?? '');
  // Spreadsheet formula injection must not be possible through staff/CNE names.
  const guarded = /^[\s]*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}
function xmlEscape(value: string | number | boolean | null | undefined): string {
  const raw = String(value ?? '');
  const guarded = /^[\s]*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
  return guarded.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function downloadContent(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href; anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1500);
}
function csv(rows: Array<Array<string | number | boolean>>): string {
  return '\ufeff' + rows.map(row => row.map(safeCsv).join(',')).join('\r\n');
}
function excelWorksheet(title: string, rows: Array<Array<string | number | boolean>>): string {
  return `<Worksheet ss:Name="${xmlEscape(title)}"><Table>${rows.map(row => `<Row>${row.map(cell => `<Cell><Data ss:Type="String">${xmlEscape(cell)}</Data></Cell>`).join('')}</Row>`).join('')}</Table></Worksheet>`;
}

const PARTICIPANTS_PER_PAGE = 40;
const SNAPSHOT_MAX_PEOPLE = 2000;
const SESSION_PAGE_SIZE = 500;

export const AdminCNEAttendanceAnalysis: React.FC<{ user: SessionUser }> = ({ user }) => {
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectionExpanded, setSelectionExpanded] = useState(true);
  const [options, setOptions] = useState<CNEAttendanceSessionsResult | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [result, setResult] = useState<CNEAttendanceAnalysisResult | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [page, setPage] = useState(1);
  const [matrix, setMatrix] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [reload, setReload] = useState(0);
  const optionsId = useRef(0);
  const analysisId = useRef(0);
  const sessionKey = `${user.employeeId}:${user.role}:${user.token}`;
  const roleAllowed = user.role === 'ADMIN';

  // The entire completed-session list is fetched on opening or explicit Refresh.
  // Search, date range, and selection are pure browser-memory operations.
  useEffect(() => {
    const id = ++optionsId.current;
    analysisId.current++; setResultsLoading(false); setResultsError('');
    setOptionsLoading(true); setOptionsError(''); setOptions(null);
    setSelectedIds([]); setResult(null); setPage(1); setSelectionExpanded(true);
    if (!roleAllowed) {
      setOptionsError('Administrator access is required.'); setOptionsLoading(false);
      return () => { optionsId.current++; };
    }
    const loadSessions = async (): Promise<CNEAttendanceSessionsResult> => {
      const snapshot = await ApiService.getCNEAttendanceSessions({ snapshot: true });
      if (snapshot.success && snapshot.data) return snapshot.data;
      if (snapshot.errorCode !== 'CNE_SESSION_SNAPSHOT_TOO_LARGE')
        throw new Error(snapshot.message || 'Could not load completed CNE sessions.');
      // Large data fallback. All pages load ONCE; filters never request Sheets.
      const first = await ApiService.getCNEAttendanceSessions({ page: 1, pageSize: SESSION_PAGE_SIZE });
      if (!first.success || !first.data) throw new Error(first.message || 'Could not load completed CNE sessions.');
      const rows = [...first.data.records];
      const totalPages = Math.ceil(first.data.total / SESSION_PAGE_SIZE);
      for (let n = 2; n <= totalPages; n++) {
        if (id !== optionsId.current) throw new Error('Session changed during loading.');
        const next = await ApiService.getCNEAttendanceSessions({ page: n, pageSize: SESSION_PAGE_SIZE });
        if (!next.success || !next.data) throw new Error(next.message || 'Unable to load the complete CNE list.');
        rows.push(...next.data.records);
      }
      const unique = [...new Map(rows.map(s => [s.cneId.toUpperCase(), s] as const)).values()];
      if (unique.length !== first.data.total)
        throw new Error('CNE sessions changed while loading. Click Refresh to reload a consistent list.');
      return { records: unique, total: unique.length, truncated: false, maxSelectable: first.data.maxSelectable };
    };
    void loadSessions().then(data => {
      if (optionsId.current !== id) return;
      // Defense in depth: never expose non-completed sessions in this selector.
      setOptions({ ...data, records: data.records.filter(s => s.status === 'Completed') });
    }).catch((error: unknown) => {
      if (optionsId.current === id) setOptionsError(error instanceof Error ? error.message : 'Could not load CNE sessions.');
    }).finally(() => { if (optionsId.current === id) setOptionsLoading(false); });
    return () => { optionsId.current++; };
  }, [reload, sessionKey, roleAllowed]);

  const invalidDates = Boolean(fromDate && toDate && fromDate > toDate);
  const available = useMemo(() => {
    if (invalidDates) return [];
    const term = search.trim().toLocaleLowerCase();
    return (options?.records ?? []).filter(s => {
      if (fromDate && (!s.fromDate || s.fromDate < fromDate)) return false;
      if (toDate && (!s.fromDate || s.fromDate > toDate)) return false;
      return !term || [s.cneId, s.topic, s.cneType, CNE_TYPES[s.cneType] || '',
        s.area, s.modeOfTeaching, s.resourcePersons, s.resourcePersonNames || '']
        .some(v => String(v || '').toLocaleLowerCase().includes(term));
    });
  }, [options, search, fromDate, toDate, invalidDates]);
  const maxSelectable = options?.maxSelectable || 150;
  const selectedOnScreen = available.filter(s => selectedIds.includes(s.cneId)).length;
  const selectionChanged = () => {
    analysisId.current++; setResultsLoading(false); setResult(null); setResultsError(''); setPage(1);
  };
  const toggleCne = (id: string) => {
    selectionChanged();
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) :
      prev.length < maxSelectable ? [...prev, id] : prev);
  };
  const selectAll = () => {
    selectionChanged();
    setSelectedIds(prev => [...new Set([...prev, ...available.map(s => s.cneId)])].slice(0, maxSelectable));
  };
  const refresh = () => {
    analysisId.current++; optionsId.current++;
    ApiService.invalidateCache('getCNEAttendanceSessions');
    ApiService.invalidateCache('getCNEAttendanceAnalysis');
    setResultsLoading(false); setResultsError('');setResult(null);setSelectedIds([]);
    setSelectionExpanded(true); setPage(1); setReload(n => n + 1);
  };
  const generate = async () => {
    if (!selectedIds.length || resultsLoading || !roleAllowed) return;
    const id = ++analysisId.current;
    setResultsLoading(true); setResultsError('');setExportError('');setResult(null);setPage(1);
    try {
      const selected = [...selectedIds].sort();
      const response = await ApiService.getCNEAttendanceAnalysis({ cneIds: selected, snapshot: true });
      if (id !== analysisId.current) return;
      if (!response.success || !response.data) throw new Error(response.message || 'Could not calculate attendance.');
      if (response.data.hasMore || response.data.total !== response.data.people.length)
        throw new Error('Only part of the attendance data was returned. Please retry.');
      setResult(response.data); setSelectionExpanded(false);
    } catch (error: unknown) {
      if (id === analysisId.current) setResultsError(error instanceof Error ? error.message : 'Attendance analysis failed.');
    } finally { if (id === analysisId.current) setResultsLoading(false); }
  };
  const visiblePeople = useMemo(() => result?.people.slice((page - 1) * PARTICIPANTS_PER_PAGE,
    page * PARTICIPANTS_PER_PAGE) || [], [result, page]);
  const detailsById = (person: CNEAttendancePerson) => new Map(person.details.map(item => [item.cneId.toUpperCase(), item]));
  const dateDisplay = (raw: string) => raw ? raw.split('-').reverse().join('/') : '—';

  const exportResults = (format: 'summary' | 'matrix' | 'excel') => {
    if (!result || exporting || !roleAllowed) return;
    setExportError('');setExporting(true);
    try {
      // All participants are already in the authorized in-memory snapshot.
      // No Google Sheets requests for paging, display mode, or export.
      if (result.people.length > SNAPSHOT_MAX_PEOPLE || result.people.length !== result.total)
        throw new Error('Incomplete participant snapshot; refresh and try again.');
      const all = result.people;
      const sessions = result.selectedSessions;
      const summaryRows: Array<Array<string | number | boolean>> = [
        ['Participant Name','Employee/External ID','Participant Type','Verified ID','Attended','Selected CNEs','Percentage','Post-Tests Completed','Attendance Sources'],
        ...all.map(p => [p.name,p.employeeId,p.participantType,p.verifiedIdentity ? 'Yes' : 'No',
          p.attendedCount,sessions.length,`${p.percentage}%`,p.postTestCompletedCount,p.attendanceSources.join(', ')])
      ];
      const matrixRows: Array<Array<string | number | boolean>> = [
        ['Participant Name','Employee/External ID','Attendance',...sessions.map(s => `${s.cneId}: ${s.topic}`)],
        ...all.map(p => { const byId = detailsById(p); return [p.name,p.employeeId,`${p.attendedCount}/${sessions.length}`,
          ...sessions.map(s => { const d = byId.get(s.cneId.toUpperCase());return d?.attended ? `Attended (${d.attendanceSource || 'Confirmed'}${d.postTestCompleted ? ', Post-Test completed' : ''})` : 'No confirmed record'; })]; })
      ];
      const today = new Date().toISOString().slice(0,10);
      if (format === 'summary') downloadContent(`cne-attendance-summary-${today}.csv`, csv(summaryRows), 'text/csv;charset=utf-8');
      else if (format === 'matrix') downloadContent(`cne-attendance-matrix-${today}.csv`, csv(matrixRows), 'text/csv;charset=utf-8');
      else {
        const meta: Array<Array<string | number | boolean>> = [
          ['CNE Attendance Analysis','Admin-only report'], ['Selected CNEs',sessions.length],
          ['Unique Participants',result.summary.uniqueParticipants], ['Attendance Visits',result.summary.attendanceVisits],
          ['Note','Attendance across selected CNEs is not proof of mandatory-training compliance'],
          ['Identity','Name-only participants are not merged across sessions'],
          ['CNE ID','Topic','Type','Area','Date','Status'],
          ...sessions.map(s => [s.cneId,s.topic,CNE_TYPES[s.cneType] || s.cneType,s.area,s.fromDate,s.status])
        ];
        const workbook = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>` +
          `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
          excelWorksheet('Selected CNEs',meta) + excelWorksheet('Participants',summaryRows) + excelWorksheet('Attendance Matrix',matrixRows) + `</Workbook>`;
        downloadContent(`cne-attendance-analysis-${today}.xml`, workbook, 'application/vnd.ms-excel;charset=utf-8');
      }
    } catch (error) { setExportError(error instanceof Error ? error.message : 'Export failed.'); }
    finally { setExporting(false); }
  };

  if (!roleAllowed) return <div role="alert" className={card}>Administrator access is required.</div>;
  return <div className="cne-page-screen w-full min-w-0 space-y-3 pb-6">
    <header className="cne-page-heading flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-teal-100 bg-white px-3 py-3 shadow-sm sm:px-4">
      <div><h1 className="text-lg font-bold text-slate-900 sm:text-xl">CNE Attendance Analysis</h1>
        <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">Compare confirmed attendance in selected completed CNE sessions.</p></div>
      <button type="button" className={secondary} disabled={optionsLoading || resultsLoading} onClick={refresh}>
        <RefreshCw className="h-4 w-4" /> Refresh</button>
    </header>

    <section className={card} aria-label="Choose CNE sessions">
      <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={selectionExpanded}
        aria-controls="cne-analysis-session-selector" onClick={() => setSelectionExpanded(v => !v)}>
        <span className="min-w-0"><span className="block text-sm font-bold text-slate-900">Choose CNE sessions</span>
          <span className="block text-xs text-slate-500">{selectedIds.length} selected · {options?.records.length ?? 0} completed sessions available
            {result ? ' · Analysis ready' : ''}</span></span>
        <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-teal-700">
          {selectionExpanded ? 'Hide selection' : 'Change selection'}
          <ChevronDown className={`h-4 w-4 transition-transform ${selectionExpanded ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {selectionExpanded && <div id="cne-analysis-session-selector" className="mt-3 space-y-3 border-t border-slate-100 pt-3">
        <div aria-label="Filter CNE sessions" className="grid grid-cols-1 items-end gap-2 lg:grid-cols-[minmax(0,1fr)_170px_170px]">
          <label className="min-w-0"><span className={label}><Search className="mr-1 inline h-3.5 w-3.5" />Filter CNE sessions</span>
            <input type="search" className={control} value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search topic, CNE ID, type, ward, teaching mode, Resource Person..." /></label>
          <label><span className={label}>From Date</span><input type="date" className={control} value={fromDate} onChange={e => setFromDate(e.target.value)}/></label>
          <label><span className={label}>To Date</span><input type="date" className={control} value={toDate} onChange={e => setToDate(e.target.value)}/></label>
        </div>
        {invalidDates && <p role="alert" className="text-xs text-rose-700">From Date must not be later than To Date.</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">{available.length} matching completed sessions · {selectedIds.length} selected</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={!available.length || optionsLoading || invalidDates} onClick={selectAll}>Select all filtered</button>
            <button type="button" className={secondary} disabled={!selectedIds.length} onClick={() => { selectionChanged();setSelectedIds([]); }}><X className="h-4 w-4" />Clear selection</button>
          </div>
        </div>
        {optionsLoading && <div role="status" className="flex items-center gap-2 py-4 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading completed CNEs…</div>}
        {optionsError && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{optionsError}</div>}
        {selectedIds.length >= maxSelectable && <p className="text-xs text-amber-800">Maximum {maxSelectable} CNEs can be selected.</p>}
        {!optionsLoading && !available.length && !optionsError && !invalidDates && <p className="py-3 text-sm text-slate-500">No matching completed CNEs.</p>}
        <div className="cne-scroll-panel max-h-[260px] space-y-1 overflow-y-auto" aria-label="Matching completed CNE sessions">
          {available.map(c => <label key={c.cneId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-transparent px-2 py-2 hover:border-teal-100 hover:bg-teal-50/60">
            <input type="checkbox" checked={selectedIds.includes(c.cneId)} onChange={() => toggleCne(c.cneId)}
              disabled={!selectedIds.includes(c.cneId) && selectedIds.length >= maxSelectable} className="h-4 w-4 shrink-0 accent-teal-700" />
            <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-slate-900">{c.topic || c.cneId}</span>
              <span className="block text-xs text-slate-500">{c.cneId} · {CNE_TYPES[c.cneType] || c.cneType} · {c.area} · {dateDisplay(c.fromDate)}</span></span>
            <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">Completed</span>
          </label>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <p className="text-xs text-slate-500">{selectedOnScreen} selected in current search; other selections remain saved.</p>
          <button type="button" className={primary} disabled={!selectedIds.length || resultsLoading || optionsLoading} onClick={() => { void generate(); }}>
            {resultsLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BarChart3 className="h-4 w-4"/>} Generate Analysis ({selectedIds.length})
          </button>
        </div>
      </div>}
    </section>

    {resultsLoading && <div role="status" className={`${card} flex items-center gap-2 text-sm text-slate-600`}><LoaderCircle className="h-5 w-5 animate-spin text-teal-700" /> Calculating verified attendance…</div>}
    {resultsError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{resultsError} <button type="button" className="ml-2 underline" onClick={()=>{void generate();}}>Retry</button></div>}

    {result && <>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Attendance metrics">
        {[
          ['Selected CNEs',result.selectedCount], ['Unique attendees',result.summary.uniqueParticipants],
          ['Attendance visits',result.summary.attendanceVisits], ['Attended all',result.summary.attendedAll]
        ].map(([title,value])=><div key={title} className={card}><p className="text-xs font-medium text-slate-500">{title}</p><p className="mt-1 text-xl font-bold text-teal-800">{value}</p></div>)}
      </section>
      <p className="text-xs text-slate-500">A count like (3/{result.selectedCount}) means confirmed attendance in 3 selected sessions, not mandatory-training compliance. {result.summary.postTestCompletions} Post-Test completions were recorded across attendance visits.</p>
      <section className={card}>
        <h2 className="mb-2 text-sm font-bold text-slate-900">Attendance frequency</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {result.frequency.filter(x=>x.participants>0).map(item=>{
            const max=Math.max(1,...result.frequency.map(d=>d.participants));
            return <div key={item.attendedCount} className="flex items-center gap-2 text-xs text-slate-700">
              <span className="w-12 shrink-0 font-semibold">{item.attendedCount}/{result.selectedCount}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{width:`${item.participants/max*100}%`}}/></div>
              <span className="w-8 shrink-0 text-right font-bold">{item.participants}</span>
            </div>;
          })}
          {result.summary.uniqueParticipants===0 && <span className="text-sm text-slate-500">No confirmed attendance for the selected CNEs.</span>}
        </div>
      </section>
      <section className={card} aria-label="Participant-wise CNE attendance">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="text-sm font-bold text-slate-900">Participants</h2><p className="text-xs text-slate-500">{result.total} matching participants · ({result.selectedCount} selected CNEs)</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} onClick={()=>setMatrix(v=>!v)}>{matrix?'Participant cards':'Matrix view'}</button>
            <button type="button" className={secondary} disabled={exporting} onClick={()=>exportResults('summary')}><Download className="h-4 w-4"/> Summary CSV</button>
            <button type="button" className={secondary} disabled={exporting} onClick={()=>exportResults('matrix')}><Download className="h-4 w-4"/> Matrix CSV</button>
            <button type="button" className={secondary} disabled={exporting} onClick={()=>exportResults('excel')}><FileSpreadsheet className="h-4 w-4"/> Excel XML</button>
          </div>
        </div>
        {exportError && <p role="alert" className="mt-2 text-sm text-rose-700">{exportError}</p>}
        {exporting && <p role="status" className="mt-2 text-sm text-teal-700"><LoaderCircle className="inline h-4 w-4 animate-spin"/> Preparing export…</p>}
        {matrix && <p className="mt-2 text-xs text-slate-500">The table shows up to the first 20 selected CNEs. Download Matrix CSV or Excel XML for all selected sessions.</p>}
        <div className="mt-3 space-y-2">
          {matrix ? <div className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain rounded-lg border border-slate-200" role="region" aria-label="CNE attendance matrix" tabIndex={0}>
            <table className="min-w-full whitespace-nowrap text-left text-xs"><thead className="bg-slate-50"><tr><th className="sticky left-0 top-0 z-30 bg-teal-50 px-3 py-2">Participant</th><th className="px-3 py-2">Attended</th>
              {result.selectedSessions.slice(0,20).map((s,i)=><th key={s.cneId} className="px-3 py-2" title={`${s.cneId}: ${s.topic}`}>CNE {i+1}</th>)}
            </tr></thead><tbody>{visiblePeople.map(p=>{const byId=detailsById(p);return <tr key={p.key} className="border-t border-slate-100">
              <td className="sticky left-0 bg-white px-3 py-2 font-medium">{p.name}</td><td className="px-3 py-2 font-bold text-teal-800">{p.attendedCount}/{result.selectedCount}</td>
              {result.selectedSessions.slice(0,20).map(s=><td key={s.cneId} className="px-3 py-2 text-center">{byId.get(s.cneId.toUpperCase())?.attended ? <CheckCircle2 aria-label="Attended" className="mx-auto h-4 w-4 text-emerald-600"/> : <span title="No confirmed attendance record">—</span>}</td>)}
            </tr>;})}</tbody></table>
          </div> : visiblePeople.map(p=><details key={p.key} className="rounded-lg border border-slate-200 bg-white open:border-teal-200">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-3 text-sm hover:bg-slate-50">
              <span className="flex min-h-8 min-w-8 items-center justify-center rounded-full bg-teal-50 text-teal-700"><Users className="h-4 w-4"/></span>
              <span className="min-w-0 flex-1"><span className="block break-words font-semibold text-slate-800">{p.name}</span>
                <span className="block text-xs text-slate-500">{p.employeeId || 'No verified ID'} · {p.participantType}{!p.verifiedIdentity?' · Not merged across sessions':''}</span></span>
              <span className="shrink-0 rounded-lg bg-teal-50 px-3 py-1 text-sm font-bold text-teal-800">({p.attendedCount}/{result.selectedCount})</span>
              <span className="text-xs text-slate-600">{p.percentage}%</span><ChevronDown className="h-4 w-4 text-slate-500"/>
            </summary>
            <div className="space-y-1 border-t border-slate-100 p-3">{result.selectedSessions.map(s=>{
              const d=p.details.find(x=>x.cneId.toUpperCase()===s.cneId.toUpperCase());
              return <div key={s.cneId} className="flex items-start gap-2 text-xs text-slate-700">
                {d?.attended ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center text-slate-400">—</span>}
                <span className="min-w-0 flex-1"><span className="font-medium">{s.topic}</span> <span className="text-slate-500">({s.cneId}, {dateDisplay(s.fromDate)})</span>
                  <span className="block text-slate-500">{d?.attended?`Confirmed · ${sources[d.attendanceSource || ''] || d.attendanceSource || 'Attendance'}${d.postTestCompleted ? ' · Post-Test completed' : ''}`:'No confirmed attendance record'}</span></span>
              </div>;
            })}</div>
          </details>)}
          {!visiblePeople.length && <p className="py-5 text-sm text-slate-500">No confirmed attendees for this selection.</p>}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <p className="text-xs text-slate-500">Page {page} of {Math.max(1, Math.ceil(result.total / PARTICIPANTS_PER_PAGE))} · {result.total} participants</p>
          <div className="flex gap-2"><button type="button" className={secondary} disabled={page<=1||resultsLoading} onClick={()=>setPage(n=>Math.max(1,n-1))}>Previous</button>
            <button type="button" className={secondary} disabled={page * PARTICIPANTS_PER_PAGE >= result.total || resultsLoading} onClick={()=>setPage(n=>n+1)}>Next</button></div>
        </div>
      </section>
    </>}
    <p className="text-xs text-slate-500">Admin-only. Confirmed attendance is counted once per person per CNE. Missing attendance means no confirmed record, not a verified absence. No assessment answers are retrieved.</p>
  </div>;
};
