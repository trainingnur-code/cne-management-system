import { responseRetrievedAt } from '../services/memoryCache';
import { CneButton, CneCard, CneInput, CneTableShell, CneToolbar } from './common/CneUi';
import { CacheRefresh } from './common/CacheRefresh';
import { PageHeader } from './common/PageHeader';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ChevronLeft, ChevronRight, Download, Eye, LoaderCircle, Search, ShieldCheck, X } from 'lucide-react';
import type { DeletedCNEArchiveDetails, DeletedCNEArchiveParticipant, DeletedCNEArchiveRecord, SessionUser } from '../types';
import { ApiService } from '../services/api';

const PAGE_SIZE = 20;
const EXPORT_LIMIT = 2000;

// CSV downloads are local and Admin-triggered. Prefix formula-like values so
// spreadsheet programs do not interpret names or descriptions as formulas.
const escapeCsv = (value: unknown): string => {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
function downloadCsv(name: string, headings: string[], rows: unknown[][]): void {
  const csv = '\uFEFF' + [headings, ...rows].map(row => row.map(escapeCsv).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const dateLabel = (value: string): string => {
  if (!value) return '—';
  const iso = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : value;
};

const badgeClass = (status: string) => status.toLowerCase() === 'completed'
  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
  : status.toLowerCase() === 'canceled'
    ? 'bg-orange-50 text-orange-800 border-orange-200'
    : 'bg-slate-100 text-slate-700 border-slate-200';

export const AdminDeletedCNEArchive: React.FC<{ user: SessionUser }> = ({ user }) => {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [records, setRecords] = useState<DeletedCNEArchiveRecord[]>([]);
  const [listBusy, setListBusy] = useState(true);
  const [listError, setListError] = useState('');
  const [detailId, setDetailId] = useState('');
  const [detail, setDetail] = useState<DeletedCNEArchiveDetails | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [retrievedAt,setRetrievedAt]=useState<number|null>(null);
  const requestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const detailDialogRef = useRef<HTMLElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const sessionKey = `${user?.employeeId || ''}:${user?.token || ''}:${user?.role || ''}`;
  const sessionRef = useRef(sessionKey); sessionRef.current = sessionKey;
  // Download archive metadata once per page visit (or explicit Refresh).
  // Typing in Search and changing local pages never calls Apps Script.
  useEffect(() => {
    const current = ++requestRef.current;
    const session = sessionKey;
    const isCurrent = () => requestRef.current === current && session === sessionRef.current;
    setRecords([]); setRetrievedAt(null); setListBusy(true); setListError(''); setPage(1);
    if (user.role !== 'ADMIN') {
      setListBusy(false); setListError('Administrator access required.');
      return () => { requestRef.current++; };
    }
    const loadArchive = async (): Promise<DeletedCNEArchiveRecord[]> => {
      // One server-side Sheet read for ordinary archives. The backend safely
      // declines huge snapshots; then we fetch all pages only on initial load.
      const snapshot = await ApiService.getDeletedCNEArchivePage({ page: 1, pageSize: 100, snapshot: true });
      if (snapshot.success && snapshot.data) {if(isCurrent())setRetrievedAt(responseRetrievedAt(snapshot));return snapshot.data.records;}
      if (snapshot.errorCode !== 'ARCHIVE_SNAPSHOT_TOO_LARGE')
        throw new Error(snapshot.message || 'Unable to retrieve the archive.');
      const first = await ApiService.getDeletedCNEArchivePage({ page: 1, pageSize: 100 });
      if (!first.success || !first.data) throw new Error(first.message || 'Unable to retrieve the archive.');
      const all = [...first.data.records];
      const totalPages = Math.ceil(first.data.total / 100);
      for (let n = 2; n <= totalPages; n++) {
        if (!isCurrent()) return [];
        const result = await ApiService.getDeletedCNEArchivePage({ page: n, pageSize: 100 });
        if (!result.success || !result.data || result.data.total!==first.data.total)
          throw new Error(result.message || 'Archive changed while loading. Retrieve again.');
        all.push(...result.data.records);
      }
      if(all.length!==first.data.total||new Set(all.map(r=>r.cneId)).size!==all.length)throw new Error('Archive is incomplete or changed during retrieval. Retrieve again.');
      // Validate the complete result before displaying it.
      if(isCurrent())setRetrievedAt(Date.now());
      return [...new Map<string, DeletedCNEArchiveRecord>(
        all.map((record): [string, DeletedCNEArchiveRecord] => [record.cneId, record])
      ).values()]
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.cneId.localeCompare(b.cneId));
    };
    void loadArchive().then(all => {
      if (isCurrent()) setRecords(all);
    }).catch((error: unknown) => {
      if (isCurrent()) setListError(error instanceof Error ? error.message : 'Unable to retrieve the archive.');
    }).finally(() => { if (isCurrent()) setListBusy(false); });
    return () => { requestRef.current++; };
  }, [reload, sessionKey, user.role]);

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return records;
    return records.filter(c => [c.cneId, c.topic, c.cneType, c.area, c.status,
      c.deletedAt, c.deletedBy, c.deleteReason].some(value => String(value ?? '').toLocaleLowerCase().includes(term)));
  }, [records, search]);
  const shownRecords = useMemo(() => filteredRecords.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [filteredRecords, page]);
  const statusCounts = useMemo(() => filteredRecords.reduce((counts, c) => {
    if (c.status === 'Completed' || c.status === 'Scheduled' || c.status === 'Canceled') counts[c.status]++;
    return counts;
  }, { Completed: 0, Scheduled: 0, Canceled: 0 }), [filteredRecords]);
  const hasMore = page * PAGE_SIZE < filteredRecords.length;

  useEffect(() => {
    const current = ++detailRequestRef.current;
    const session = sessionKey;
    if (!detailId || user.role !== 'ADMIN') { setDetail(null); return; }
    setDetail(null); setDetailBusy(true); setDetailError('');
    ApiService.getDeletedCNEArchiveDetails({ cneId: detailId, participantPage: detailPage, participantPageSize: 50 })
      .then(response => {
        if (current !== detailRequestRef.current || session !== sessionRef.current) return;
        if (response.success && response.data) setDetail(response.data);
        else setDetailError(response.message || 'Unable to load archived CNE details.');
      }).catch((error: unknown) => {
        if (current === detailRequestRef.current && session === sessionRef.current)
          setDetailError(error instanceof Error ? error.message : 'Unable to load archived CNE details.');
      }).finally(() => { if (current === detailRequestRef.current && session === sessionRef.current) setDetailBusy(false); });
    return () => { detailRequestRef.current++; };
  }, [detailId, detailPage, sessionKey]);

  const openDetails = (record: DeletedCNEArchiveRecord) => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetailPage(1); setDetailId(record.cneId); setDetail(null); setExportError('');
  };
  const closeDetails = useCallback(() => {
    detailRequestRef.current++; setDetailId(''); setDetail(null); setDetailError(''); setExportError('');
  }, []);
  useEffect(() => {
    if (!detailId) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => detailCloseRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeDetails(); return; }
      if (event.key !== 'Tab' || !detailDialogRef.current) return;
      const focusable = detailDialogRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]'
      );
      const buttons: HTMLElement[] = Array.from(focusable).filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.getClientRects().length > 0
      );
      if (!buttons.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [detailId, closeDetails]);

  const downloadList = () => {
    if (!filteredRecords.length || exportBusy) return;
    if (filteredRecords.length > EXPORT_LIMIT) {
      setExportError('Export is limited to 2,000 archived CNEs. Narrow your search.'); return;
    }
    setExportError('');
    // Export only the browser-held, currently matching records — no Sheet call.
    downloadCsv('deleted-cne-archive.csv',
      ['CNE ID', 'Topic', 'Type', 'Ward / Area', 'From', 'To', 'Original Status', 'Deleted At', 'Deleted By', 'Deletion Reason'],
      filteredRecords.map(r => [r.cneId, r.topic, r.cneType, r.area, r.fromDate, r.toDate, r.status,
        r.deletedAt, r.deletedBy, r.deleteReason]));
  };
  const downloadDetail = () => {
    if (!detail) return;
    const { record, originalFields, summary } = detail;
    downloadCsv(`archived-cne-${record.cneId}-summary.csv`, ['Field', 'Value'], [
      ...originalFields.map(f => [f.label, f.value]),
      ['Deleted At', record.deletedAt], ['Deleted By', record.deletedBy], ['Deletion Reason', record.deleteReason],
      ['Total Participant Records', summary.totalParticipants], ['Confirmed Attendance', summary.confirmedAttendance],
      ['Post-Test Completed', summary.postTestCompleted], ['Average Post-Test %', summary.averagePostTestPercentage ?? '']
    ]);
  };
  const downloadParticipants = async () => {
    if (!detail || exportBusy) return;
    if (detail.participantTotal > EXPORT_LIMIT) {
      setExportError('Attendance export is limited to 2,000 participants. Contact the administrator for larger archival extracts.'); return;
    }
    setExportBusy(true); setExportError('');
    try {
      const rows: DeletedCNEArchiveParticipant[] = [];
      const pages = Math.max(1, Math.ceil(detail.participantTotal / 100));
      for (let n = 1; n <= pages; n++) {
        const response = await ApiService.getDeletedCNEArchiveDetails({
          cneId: detail.record.cneId, participantPage: n, participantPageSize: 100
        });
        if (!response.success || !response.data) throw new Error(response.message || 'Unable to export complete attendance.');
        rows.push(...response.data.participants);
      }
      downloadCsv(`archived-cne-${detail.record.cneId}-attendance.csv`,
        ['CNE ID', 'Participant Name', 'Employee ID', 'Type', 'Designation', 'Confirmed Attendance', 'Attendance Source',
         'Post-Test Completed', 'Post-Test Score', 'Post-Test Total', 'Post-Test %', 'Submitted At'],
        rows.map(p => [detail.record.cneId, p.name, p.employeeId || p.externalParticipantId, p.participantType, p.designation,
          p.attended ? 'Yes' : 'No', p.attendanceSource, p.postTestCompleted ? 'Yes' : 'No',
          p.postTestScore ?? '', p.postTestTotal ?? '', p.postTestPercentage ?? '', p.submittedAt]));
    } catch (error) { setExportError(error instanceof Error ? error.message : 'Attendance export failed.'); }
    finally { setExportBusy(false); }
  };

  if (user.role !== 'ADMIN') return <div className="p-5 text-sm text-rose-700">Administrator access is required.</div>;
  return <div className="cne-page-screen space-y-4 pb-10 text-slate-800">
    <header className="space-y-2">
      <PageHeader title="Deleted CNE Archive" icon={<Archive className="h-3.5 w-3.5"/>} endIcon={<Archive className="h-5 w-5"/>} subtitle="Admin-only, read-only history · No Restore or permanent deletion" compactActions actions={<CacheRefresh retrievedAt={retrievedAt} busy={listBusy} onRefresh={()=>{ApiService.clearDataCache('getDeletedCNEArchivePage');ApiService.clearDataCache('getDeletedCNEArchiveDetails');setReload(n=>n+1);}}/>}/>
    </header>
    <CneCard className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <label htmlFor="archive-search" className="mb-1.5 block text-xs font-semibold text-slate-700">Search archived CNEs</label>
      <CneToolbar className="flex flex-wrap items-center gap-2"><div className="relative min-w-[180px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <CneInput id="archive-search" type="search" value={search} maxLength={120}
          onChange={event => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search topic, ID, ward, type, status, or deletion details"
          className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm focus:border-teal-600" />
      </div><CneButton type="button" onClick={() => void downloadList()} disabled={exportBusy || !filteredRecords.length}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
          <Download className="h-4 w-4" /> Export archive CSV
        </CneButton></CneToolbar>
      <p className="mt-1.5 text-[11px] text-slate-500">
        Live search on {records.length} records loaded in this browser. Use Refresh to retrieve newer archive records.
      </p>
    </CneCard>
    {exportError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{exportError}</div>}
    {listBusy ? <div role="status" className="flex min-h-28 items-center justify-center gap-2 rounded-xl bg-white text-sm text-slate-600"><LoaderCircle className="h-5 w-5 animate-spin" /> Loading archive…</div>
      : listError ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{listError}</div>
        : <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Matching CNEs', filteredRecords.length], ['Completed', statusCounts.Completed],
              ['Scheduled', statusCounts.Scheduled], ['Canceled', statusCounts.Canceled]
            ].map(([label, count]) => <CneCard key={label} className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] text-slate-500">{label}</p><p className="text-xl font-bold text-slate-900">{count}</p>
            </CneCard>)}
          </div>
          <CneCard className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <CneTableShell className="cne-table-scroll hidden max-h-[70dvh] overflow-auto overscroll-contain md:block" role="region" aria-label="Deleted CNE archive" tabIndex={0}>
              <table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr>
                {['CNE Topic / ID', 'Type / Ward', 'Original Status', 'Deleted At', 'Deleted By', 'Action'].map(h => <th key={h} className="px-3 py-3 font-semibold">{h}</th>)}
              </tr></thead><tbody>
                {shownRecords.map(c => <tr key={c.cneId} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-3 py-3"><div className="max-w-[360px] font-semibold text-slate-900">{c.topic}</div><div className="text-[11px] text-slate-500">{c.cneId}</div></td>
                  <td className="px-3 py-3">{c.cneType}<div className="text-slate-500">{c.area}</div></td>
                  <td className="px-3 py-3"><span className={`rounded-md border px-2 py-1 text-[11px] ${badgeClass(c.status)}`}>{c.status}</span></td>
                  <td className="px-3 py-3">{dateLabel(c.deletedAt)}</td>
                  <td className="px-3 py-3">{c.deletedBy || '—'}</td>
                  <td className="px-3 py-3"><CneButton type="button" onClick={() => openDetails(c)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-teal-200 px-3 font-semibold text-teal-800 hover:bg-teal-50"><Eye className="h-4 w-4" /> View</CneButton></td>
                </tr>)}
              </tbody></table>
            </CneTableShell>
            <div className="divide-y divide-slate-100 md:hidden">
              {shownRecords.map(c => <article key={c.cneId} className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{c.topic}</p>
                  <p className="text-xs text-slate-500">{c.cneId} · {c.area}</p></div>
                  <span className={`shrink-0 rounded-md border px-2 py-1 text-[11px] ${badgeClass(c.status)}`}>{c.status}</span></div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>Deleted {dateLabel(c.deletedAt)}</span>
                  <CneButton type="button" onClick={() => openDetails(c)} className="min-h-10 rounded-lg bg-teal-700 px-3 font-semibold text-white">View details</CneButton></div>
              </article>)}
            </div>
            {!filteredRecords.length && <p className="p-6 text-center text-sm text-slate-500">No archived CNEs match your search.</p>}
          </CneCard>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>Page {page} of {Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE))} · {filteredRecords.length} results</span>
            <div className="flex gap-2"><CneButton type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}
              className="flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /> Previous</CneButton>
              <CneButton type="button" disabled={!hasMore} onClick={() => setPage(p => p + 1)}
                className="flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2 disabled:opacity-40">Next <ChevronRight className="h-4 w-4" /></CneButton></div>
          </div>
        </>}
    {detailId && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-2 sm:p-5" role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) closeDetails(); }}>
      <section ref={detailDialogRef} role="dialog" aria-modal="true" aria-labelledby="archived-cne-detail-title"
        className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0"><h2 id="archived-cne-detail-title" className="truncate text-base font-bold text-slate-900">Archived CNE details</h2>
            <p className="truncate text-xs text-slate-500">{detailId} · Read-only</p></div>
          <button ref={detailCloseRef} type="button" onClick={closeDetails} aria-label="Close archived CNE details" className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="cne-scroll-panel min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
          {detailBusy ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><LoaderCircle className="h-5 w-5 animate-spin" /> Loading archived details…</p>
            : detailError ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{detailError}</p>
              : detail && <>
                <div className="rounded-xl border border-slate-200 p-3">
                  <CneToolbar className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-slate-900">{detail.record.topic}</h3>
                    <span className={`rounded-md border px-2 py-1 text-xs ${badgeClass(detail.record.status)}`}>Originally {detail.record.status}</span></CneToolbar>
                  <div className="mt-2 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-3">
                    <div><strong>Type:</strong> {detail.record.cneType}</div><div><strong>Ward:</strong> {detail.record.area}</div>
                    <div><strong>Teaching mode:</strong> {detail.record.teachingMode}</div>
                    <div><strong>From:</strong> {dateLabel(detail.record.fromDate)}</div><div><strong>To:</strong> {dateLabel(detail.record.toDate)}</div>
                    <div><strong>Internal RP IDs:</strong> {detail.record.internalResourcePersons || '—'}</div>
                    <div><strong>External RP:</strong> {detail.record.externalResourcePersons || '—'}</div>
                  </div>
                  <div className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                    <strong>Deleted:</strong> {detail.record.deletedAt} · <strong>By:</strong> {detail.record.deletedBy || '—'}
                    <p className="mt-1"><strong>Reason:</strong> {detail.record.deleteReason || '—'}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['Participant records', detail.summary.totalParticipants],
                    ['Confirmed attendance', detail.summary.confirmedAttendance],
                    ['Post-Tests completed', detail.summary.postTestCompleted],
                    ['Mean Post-Test %', detail.summary.averagePostTestPercentage ?? '—']
                  ].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">{label}</p><p className="text-lg font-bold">{value}</p>
                  </div>)}
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <CneToolbar className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">Read-only participants and Post-Test results</h3>
                    <CneButton type="button" onClick={() => void downloadParticipants()} disabled={exportBusy || !detail.participantTotal}
                      className="flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-50"><Download className="h-4 w-4" /> Attendance CSV</CneButton></CneToolbar>
                  <CneTableShell className="cne-table-scroll mt-2 max-h-[350px] overflow-auto overscroll-contain" role="region" tabIndex={0} aria-label="Archived participant table">
                    <table className="w-full min-w-[540px] text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr>
                      {['Participant', 'Attendance', 'Source', 'Post-Test', 'Score'].map(t => <th key={t} className="px-2 py-2">{t}</th>)}
                    </tr></thead><tbody>{detail.participants.map((person, idx) => <tr key={person.participantId || `${person.name}-${idx}`} className="border-t border-slate-100">
                      <td className="px-2 py-2"><div className="font-semibold">{person.name || 'Unnamed'}</div><div className="text-slate-500">{person.employeeId || person.externalParticipantId || person.participantType}</div></td>
                      <td className="px-2 py-2">{person.attended ? 'Confirmed' : person.attendanceStatus || 'Unconfirmed'}</td>
                      <td className="px-2 py-2">{person.attendanceSource || '—'}</td>
                      <td className="px-2 py-2">{person.postTestCompleted ? 'Completed' : 'Not submitted'}</td>
                      <td className="px-2 py-2">{person.postTestCompleted && person.postTestScore !== null ? `${person.postTestScore}/${person.postTestTotal ?? '—'} (${person.postTestPercentage ?? '—'}%)` : '—'}</td>
                    </tr>)}</tbody></table>
                    {!detail.participants.length && <p className="p-4 text-center text-sm text-slate-500">No linked participants found.</p>}
                  </CneTableShell>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span>Page {detail.participantPage} · {detail.participantTotal} participant records</span>
                    <div className="flex gap-2"><CneButton type="button" disabled={detailPage <= 1} onClick={() => setDetailPage(p => p - 1)} className="min-h-9 rounded-lg border px-2 disabled:opacity-40">Previous</CneButton>
                      <CneButton type="button" disabled={!detail.hasMore} onClick={() => setDetailPage(p => p + 1)} className="min-h-9 rounded-lg border px-2 disabled:opacity-40">Next</CneButton></div>
                  </div>
                </div>
                <details className="rounded-xl border border-slate-200 p-3 text-xs"><summary className="cursor-pointer font-semibold text-slate-700">All original CNE fields</summary>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">{detail.originalFields.map(f => <div key={f.label} className="min-w-0 break-words"><span className="font-semibold text-slate-700">{f.label}: </span>{f.value || '—'}</div>)}</div>
                </details>
                <div className="flex justify-end"><CneButton type="button" onClick={downloadDetail}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white"><Download className="h-4 w-4" /> Export CNE details CSV</CneButton></div>
                {exportError && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{exportError}</p>}
              </>}
        </div>
        <div className="flex shrink-0 justify-between border-t border-slate-200 p-3"><div className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="h-4 w-4" /> Admin-only archival view</div>
          <CneButton type="button" onClick={closeDetails} className="min-h-10 rounded-lg border border-slate-200 px-4 text-xs font-semibold">Close</CneButton></div>
      </section>
    </div>}
  </div>;
};
