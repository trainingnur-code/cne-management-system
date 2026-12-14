import { CneButton, CneSpinner, CneToolbar } from './common/CneUi';
import { CacheRefresh } from './common/CacheRefresh';
import { DropdownRetry } from './cne/DropdownRetry';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BarChart3, Download, Loader2, Printer } from 'lucide-react';
import type { CNEAnalytics, CNEAnalyticsRegister, KayakalpModule, SessionUser } from '../types';
import { ApiService } from '../services/api';
import { getIndiaTodayIsoDate, formatCneDateDisplay } from '../utils';
import { FilterBarShell } from './common/FilterBarShell';
import { ConfirmDatePicker } from './cne/ConfirmDatePicker';
import { downloadReportCsv, downloadReportPdf, openReportPrint, reportFilterDescription, type ReportSection } from '../services/reportExports';

import { reportFetchPeriod, coversReportPeriod, isReportSnapshot, selectReportSnapshot, selectReportRegister, sameReportRevision, hasReportAttendance, kayakalpSection, type ExplorerDataset } from '../services/reportSnapshot';

import { type Period, buttonClass, primaryClass, overviewDefinitions, Metrics, Busy, Retry } from './reports/reportShared';
import { MonthlyChart, groupSection, postTopicSection, resourceSection, employeeSection, overviewMetrics, summarySection, monthSection, qualitySection, coverageSection, comparisonSection } from './reports/ReportsOverview';
import { ReportTable } from './reports/ReportDetailModal';
import { ReportExplorer, type ExplorerViewConfig, type NamedReportPreset4 } from './reports/ReportExplorer';
export { ReportExplorer } from './reports/ReportExplorer';
export { MultiSelect } from './reports/MultiSelect';
export { ExplorerChart } from './reports/ExplorerChart';
export { chartIntegerTicks, dashboardPreferences, chartLabelLines } from './reports/chartModel';
type View = 'overview' | 'explorer';
const tabs:Array<[View,string]>=[['overview','Overview'],['explorer','Report Explorer']];
const currentYear = (): Period => {
  const year = getIndiaTodayIsoDate().slice(0, 4);
  return { fromDate: `${year}-01-01`, toDate: `${year}-12-31`, search: '', cneType:'',area:'',mode:'' };
};
function previousYearDay(day:string):string {
  const y=Number(day.slice(0,4))-1,m=Number(day.slice(5,7)),d=Number(day.slice(8,10));
  return `${y}-${String(m).padStart(2,'0')}-${String(Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0')}`;
}
export const AdminReports:React.FC<{user:SessionUser}>=({user})=>{
  const [draft,setDraft]=useState<Period>(currentYear);const [applied,setApplied]:[Period,React.Dispatch<React.SetStateAction<Period>>]=useState<Period>(currentYear);const [loadedPeriod,setLoadedPeriod]=useState<Period>(currentYear);const [reload,setReload]=useState(0),[masterReload,setMasterReload]=useState(0),[active,setActive]=useState<View>('overview');
  const [dataset,setDataset]=useState<ExplorerDataset>('activity'),[detailsRequested,setDetailsRequested]=useState(false),[refreshed,setRefreshed]=useState(''),[explorerVisited,setExplorerVisited]=useState(false);
  const [overview,setOverview]=useState<{key:string;value:CNEAnalytics}|null>(null),[register,setRegister]=useState<{key:string;value:CNEAnalyticsRegister}|null>(null),[comparison,setComparison]=useState<{key:string;prior:CNEAnalytics}|null>(null);
  const [moduleMaster,setModuleMaster]=useState<{key:string;value:KayakalpModule[]}|null>(null);
  const [masterFailure,setMasterFailure]=useState<{scope:string;message:string}|null>(null);const masterRetryPending=useRef(false);
  const [masterBusy,setMasterBusy]=useState(true),[compareEnabled,setCompareEnabled]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[filterError,setFilterError]=useState(''),[registerBusy,setRegisterBusy]=useState(false),[registerError,setRegisterError]=useState(''),[registerRetry,setRegisterRetry]=useState(0),[compareBusy,setCompareBusy]=useState(false),[compareError,setCompareError]=useState(''),[pdfBusy,setPdfBusy]=useState(false),[pdfError,setPdfError]=useState('');
  const [targetText]=useState(''),[printing,setPrinting]=useState(false);
  const overviewExportGate=useRef(false),[printBusy,setPrintBusy]=useState(false);
  const sessionKey=`${user?.employeeId||''}:${user?.token||''}:${user?.role||''}`,appliedKey=JSON.stringify(loadedPeriod),overviewKey=JSON.stringify([appliedKey,reload,sessionKey]),masterKey=JSON.stringify([sessionKey,masterReload]);
  const savedExplorer=useRef<{session:string;config:ExplorerViewConfig}|null>(null);
  const [namedRevision4,setNamedRevision4]=useState(0),[presetNotice4,setPresetNotice4]=useState('');
  if(savedExplorer.current?.session!==sessionKey)savedExplorer.current=null;
  const latest=useRef(overviewKey);latest.current=overviewKey;const activePeriodKey=JSON.stringify(applied);const latestPeriod=useRef(activePeriodKey);latestPeriod.current=activePeriodKey;
  const loadedOverview=useRef(''),requestId=useRef(0),employeeRequestId=useRef(0),comparisonRequestId=useRef(0);
  const snapshot=overview?.key===overviewKey?overview.value:null;
  const rawRegister=register?.key===overviewKey?register.value:null;
  const data:CNEAnalytics|null=useMemo(()=>snapshot?selectReportSnapshot(snapshot,applied,getIndiaTodayIsoDate()):null,[snapshot,applied]);
  const reg:CNEAnalyticsRegister|null=useMemo(()=>rawRegister&&data?selectReportRegister(rawRegister,data):null,[rawRegister,data]);
  const master=moduleMaster?.key===sessionKey?moduleMaster.value:null;
  const masterError=masterFailure?.scope===sessionKey?masterFailure.message:'';
  const comparisonPeriods=useMemo(()=>{const today=getIndiaTodayIsoDate(),end=applied.toDate>today?today:applied.toDate;if(end<applied.fromDate)return null;const current={...applied,toDate:end};return {current,prior:{...current,fromDate:previousYearDay(current.fromDate),toDate:previousYearDay(end)}};},[applied]);
  const chartComparison=useMemo(()=>compareEnabled&&snapshot&&comparisonPeriods&&comparison?.key===overviewKey&&coversReportPeriod(comparison.prior.period,comparisonPeriods.prior)?{current:selectReportSnapshot(snapshot,comparisonPeriods.current,getIndiaTodayIsoDate()),prior:selectReportSnapshot(comparison.prior,comparisonPeriods.prior,getIndiaTodayIsoDate())}:null,[snapshot,comparison,comparisonPeriods,overviewKey,compareEnabled]);
  const compare=chartComparison?comparisonSection(chartComparison.current,chartComparison.prior):null;
  useEffect(()=>{let alive=true;setMasterBusy(true);if(user?.role==='ADMIN')ApiService.getKayakalpModules(masterReload>0).then(res=>{if(!alive)return;if(res.success&&Array.isArray(res.data)){setModuleMaster({key:sessionKey,value:res.data});setMasterFailure(null);}else setMasterFailure({scope:sessionKey,message:res.message||'Unable to load Kayakalp modules.'});}).catch(()=>{if(alive)setMasterFailure({scope:sessionKey,message:'Unable to load Kayakalp modules.'});}).finally(()=>{if(alive){setMasterBusy(false);masterRetryPending.current=false;}});else setMasterBusy(false);return()=>{alive=false;masterRetryPending.current=false;};},[masterKey]);
  const target=targetText.trim()!==''&&Number.isFinite(Number(targetText))&&Number(targetText)>=0?Number(targetText):null;
  useEffect(()=>{const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);return()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};},[]);
  useEffect(()=>{
    loadedOverview.current='';const id=++requestId.current;++employeeRequestId.current;++comparisonRequestId.current;
    setOverview(null);setRegister(null);setComparison(null);setCompareEnabled(false);setRegisterError('');setRegisterBusy(false);setRegisterRetry(0);setCompareBusy(false);setCompareError('');setPdfBusy(false);setPdfError('');setDetailsRequested(false);setRefreshed('');setExplorerVisited(false);setError('');
    if(!user?.employeeId||user.role!=='ADMIN'){setBusy(false);setError('Administrator access is required.');return;}
    setBusy(true);
    ApiService.getCNEAnalytics({...reportFetchPeriod(loadedPeriod),includeEmployees:false as const,...(reload>0?{fresh:true}:{})}).then(res=>{if(id!==requestId.current||latest.current!==overviewKey)return;if(res.success&&isReportSnapshot(res.data)){loadedOverview.current=overviewKey;setOverview({key:overviewKey,value:res.data});setRefreshed(res.data.retrievedAt?new Date(res.data.retrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',hour12:true})+' IST':'Unavailable');}else setError(res.message||'Reports V2 backend unavailable. Synchronize and deploy the matching backend before use.');}).catch(()=>{if(id===requestId.current&&latest.current===overviewKey)setError('Unable to generate report.');}).finally(()=>{if(id===requestId.current&&latest.current===overviewKey)setBusy(false);});
    return()=>{requestId.current++;employeeRequestId.current++;comparisonRequestId.current++;};
  },[appliedKey,reload,sessionKey]);
  useEffect(()=>{
    if(!snapshot||loadedOverview.current!==overviewKey||rawRegister||(!detailsRequested&&(active!=='explorer'||dataset!=='employees'))){setRegisterBusy(false);return;}
    const id=++employeeRequestId.current;setRegisterBusy(true);setRegisterError('');
    const request=registerRetry?ApiService.getCNEAnalytics({...loadedPeriod,includeEmployees:true,fresh:true}):ApiService.getCNEAnalytics({...loadedPeriod,includeEmployees:true});
    request.then(res=>{if(id!==employeeRequestId.current||latest.current!==overviewKey)return;if(res.success&&res.data?.snapshotVersion===1&&res.data.coverage&&hasReportAttendance(res.data)){if(sameReportRevision(snapshot,res.data))setRegister({key:overviewKey,value:res.data});else setRegisterError('Report data changed. Use Refresh to reload the report before opening the employee register.');}else setRegisterError(res.message||'Unable to load training register.');}).catch(()=>{if(id===employeeRequestId.current&&latest.current===overviewKey)setRegisterError('Unable to load training register.');}).finally(()=>{if(id===employeeRequestId.current&&latest.current===overviewKey)setRegisterBusy(false);});
    return()=>{employeeRequestId.current++;};
  },[active,dataset,detailsRequested,overviewKey,snapshot,rawRegister,registerRetry]);
  const validateAndApply=()=>{
    if(!draft.fromDate||!draft.toDate||draft.fromDate>draft.toDate){setFilterError('Select a valid From and To date.');return;}
    setFilterError('');const next={...applied,fromDate:draft.fromDate,toDate:draft.toDate};
    setLoadedPeriod(reportFetchPeriod(next));setApplied(next);setReload(v=>v+1);
  };
  const applyNamedPreset4=(p:NamedReportPreset4):string=>{
    if(!snapshot||!coversReportPeriod(snapshot.period,p.period)){setDraft(p.period);const message='Preset dates selected. Click Load Report, then Apply the preset again.';setPresetNotice4(message);return message;}
    const needsEmployees=p.dataset==='employees'||p.config.cards.slice(0,p.config.chartCount).some(c=>c.mode==='custom'&&c.dataset==='employees');
    if(needsEmployees&&!rawRegister){const message='This preset requires employee details. Use Retrieve employee details, then Apply again.';setPresetNotice4(message);return message;}
    savedExplorer.current={session:sessionKey,config:p.config};setDraft(p.period);setApplied(p.period);setDataset(p.dataset);setNamedRevision4(v=>v+1);setPresetNotice4('Saved report applied using loaded data.');return 'Saved report applied.';
  };
  const retryOverview=()=>{setLoadedPeriod(reportFetchPeriod(applied));setMasterReload(v=>v+1);setReload(v=>v+1);};
  const retryRegister=()=>{setRegister(null);setRegisterRetry(v=>v+1);};
  const comparePeriods=async()=>{
    if(!snapshot||!comparisonPeriods){setCompareError('No elapsed dates in the selected period.');return;}
    if(comparison?.key===overviewKey&&coversReportPeriod(comparison.prior.period,comparisonPeriods.prior)){setCompareEnabled(true);setCompareError('');return;}
    const id=++comparisonRequestId.current;setCompareBusy(true);setCompareError('');
    try{const previousPeriod=reportFetchPeriod(comparisonPeriods.prior);
      const previousResult=coversReportPeriod(snapshot.period,previousPeriod)?{success:true,data:snapshot}:await ApiService.getCNEAnalytics({...previousPeriod,includeEmployees:false as const});
      if(latest.current!==overviewKey||id!==comparisonRequestId.current)return;if(!previousResult.success||!isReportSnapshot(previousResult.data))throw new Error(('message' in previousResult && previousResult.message)||'Comparison data unavailable.');
      setComparison({key:overviewKey,prior:previousResult.data});setCompareEnabled(true);
    }catch(e){if(latest.current===overviewKey&&id===comparisonRequestId.current)setCompareError(e instanceof Error?e.message:'Comparison unavailable.');}finally{if(latest.current===overviewKey&&id===comparisonRequestId.current)setCompareBusy(false);}
  };
  const clearComparison=()=>{++comparisonRequestId.current;setCompareEnabled(false);setCompareBusy(false);setCompareError('');};
  const exportConsolidated=async()=>{
    if(!data||overviewExportGate.current)return;overviewExportGate.current=true;setPdfBusy(true);setPdfError('');
    try{let details=reg;if(!details){const response=await ApiService.getCNEAnalytics({...loadedPeriod,includeEmployees:true});if(latest.current!==overviewKey)return;if(!response.success||response.data?.snapshotVersion!==1||!hasReportAttendance(response.data))throw new Error(response.message||'Employee register unavailable.');if(!sameReportRevision(data,response.data))throw new Error('Report data changed. Use Refresh before exporting.');setRegister({key:overviewKey,value:response.data});details=selectReportRegister(response.data,data);}
      if(latest.current!==overviewKey||latestPeriod.current!==activePeriodKey)return;
      const sections=[summarySection(data),monthSection(data),groupSection('CNE types',data.types,true),groupSection('CNE categories',data.categories),groupSection('CNE area activity',data.areas),groupSection('Topic activity',data.topics),groupSection('Teaching modes',data.modes),kayakalpSection(data,master),coverageSection(details),employeeSection(details.employeeRows,details.coverage,target),resourceSection(data.resourceHours,false),resourceSection(data.resourceHours,true),postTopicSection(data),qualitySection(data)];
      if(compare)sections.push(compare);
      await downloadReportPdf('Consolidated CNE Report',sections,applied);
    }catch(e){if(latest.current===overviewKey)setPdfError(e instanceof Error?e.message:'Unable to create report PDF.');}finally{overviewExportGate.current=false;if(latest.current===overviewKey)setPdfBusy(false);}
  };
  const printOverview=async()=>{if(!data||overviewExportGate.current)return;overviewExportGate.current=true;setPrintBusy(true);setPdfError('');try{await openReportPrint('CNE Overview',[summarySection(data),monthSection(data),...(compare?[compare]:[])],applied,{retrieved:refreshed,chartRoot:'.cne-overview-print-chart'});}catch(e){setPdfError(e instanceof Error?e.message:'Unable to print or create PDF.');}finally{overviewExportGate.current=false;setPrintBusy(false);}};
  const table=(section:ReportSection,props:Partial<React.ComponentProps<typeof ReportTable>>={})=><ReportTable key={section.title} section={section} period={applied} printing={printing} retrieved={refreshed} {...props}/>;
  const registerNotice=registerBusy?<Busy text="Loading current roster and employee register…"/>:registerError?<Retry error={registerError} onRetry={retryRegister}/>:null;
  if(!user?.employeeId||user.role!=='ADMIN')return <p role="alert" className="cne-page-screen text-sm">Administrator access is required.</p>;
  return <div className="cne-page-screen cne-reports-v2 space-y-3 pb-4" key={sessionKey}>
    <h1 className="sr-only print:not-sr-only text-xl font-bold">Reports &amp; Statistics — AIIMS Rishikesh</h1>
    <div className="hidden print:block text-sm whitespace-pre-line">From {formatCneDateDisplay(applied.fromDate)} to {formatCneDateDisplay(applied.toDate)}{'\n'}{reportFilterDescription(applied)}{'\n'}{tabs.find(t=>t[0]===active)?.[1]}{'\n'}Last retrieved: {refreshed||'Unavailable'}</div>
    <div className="print:hidden"><FilterBarShell title="Reports & Statistics" icon={<BarChart3 size={14}/>} actions={<div className="cne-report-header-actions">{data&&!busy&&<nav aria-label="Report sections" className="flex flex-wrap gap-1 print:hidden">{tabs.map(([id,label])=><button key={id} onClick={()=>{setActive(id);if(id==='explorer')setExplorerVisited(true);}} aria-pressed={active===id} className={active===id?"cne-report-purple":"cne-report-purple-outline"}>{label}</button>)}</nav>}<CacheRefresh retrievedAt={snapshot?.retrievedAt??null} busy={busy} onRefresh={retryOverview}/></div>}>
      <CneToolbar className="flex flex-wrap gap-2 items-center"><div className="w-full sm:w-[160px]"><ConfirmDatePicker id="cne-report-from" value={draft.fromDate} onChange={fromDate=>setDraft(p=>({...p,fromDate}))} placeholder="From Date" inlineLabel="From:" compact/></div><div className="w-full sm:w-[160px]"><ConfirmDatePicker id="cne-report-to" value={draft.toDate} onChange={toDate=>setDraft(p=>({...p,toDate}))} minDate={draft.fromDate} placeholder="To Date" inlineLabel="To:" compact/></div><CneButton onClick={validateAndApply} className={primaryClass} disabled={busy}>Load Report</CneButton><div className="ml-auto flex flex-wrap gap-1">{active==='overview'&&<CneButton className={buttonClass} onClick={printOverview} disabled={!data||busy||registerBusy||pdfBusy||printBusy}>{printBusy?<CneSpinner size={13} className="animate-spin"/>:<Printer size={13}/>} {printBusy?'Preparing Print…':'Print'}</CneButton>}{active==='overview'&&<CneButton className={buttonClass} onClick={exportConsolidated} disabled={!data||busy||pdfBusy||printBusy||registerBusy||masterBusy}>{pdfBusy?<CneSpinner size={13} className="animate-spin"/>:<Download size={13}/>}Consolidated PDF</CneButton>}</div><DropdownRetry error={masterError} loading={masterBusy} onRetry={()=>{if(masterBusy||masterRetryPending.current)return;masterRetryPending.current=true;setMasterReload(v=>v+1);}} label="Kayakalp modules"/><p className="text-[11px] text-slate-600">{data?`Loaded: ${formatCneDateDisplay(applied.fromDate)} – ${formatCneDateDisplay(applied.toDate)}`:'No report currently loaded.'}{draft.fromDate!==applied.fromDate||draft.toDate!==applied.toDate?<strong className="text-amber-800"> · Date changes not loaded</strong>:null}</p><details className="cne-report-guide text-[11px] text-slate-600 print:hidden"><summary className="cursor-pointer font-semibold">Report guide</summary><p>Current-year data loads automatically. Load Report loads the selected reporting period. Refresh reloads the applied dates. Report filters and chart settings use the loaded data. Compatible filters, columns and chart settings are retained. Explicit session selections are checked against the new report; drill-down, cross-chart filters and presentation permissions are cleared. Confirmed attendance and known hours are counted for completed CNEs only. Session area is not employee posting. Current-roster coverage is not historical compliance. Selecting a preset replaces report filters, not the retrieved reporting period.</p></details></CneToolbar>
{filterError&&<p role="alert" className="mt-1 text-xs text-rose-700">{filterError}</p>}{pdfError&&<p role="alert" className="mt-1 text-xs text-rose-700">{pdfError}</p>}
    </FilterBarShell></div>
    {busy&&<Busy/>}{error&&!busy&&<Retry error={error} onRetry={retryOverview}/>}
    {data&&!busy&&<>
      <div key={overviewKey} className="space-y-3">
      {active==='overview'&&<>
        <Metrics items={overviewMetrics(data)}/>
        
        <div className="cne-overview-grid"><div className="cne-overview-print-chart"><MonthlyChart data={data} comparison={chartComparison} onCompare={comparePeriods} busy={compareBusy} error={compareError} onClear={clearComparison} period={applied} reg={reg} requestDetails={()=>setDetailsRequested(true)} registerNotice={registerNotice} printing={printing}/></div>
        <div className="cne-overview-status flex flex-wrap justify-between gap-2 rounded-md border border-teal-200 bg-white px-3 py-2 text-xs"><span title="Count of distinct scheduled CNE IDs in the loaded reporting period.">Scheduled: <strong>{data.kpis.scheduled}</strong></span><span title="Count of distinct cancelled CNE IDs in the loaded reporting period.">Cancelled: <strong>{data.kpis.canceled}</strong></span><span title="Scheduled CNEs with start date before the current India calendar date.">Overdue: <strong>{data.kpis.overdueScheduled}</strong></span><span title="Completed sessions with zero confirmed attendance visits.">Completed without attendance: <strong>{data.sessions.filter(s=>s.status==='Completed'&&!s.attendance).length}</strong></span><button className={`${buttonClass} print:hidden`} onClick={()=>downloadReportCsv(summarySection(data),applied)}><Download size={13}/>Summary CSV</button><button className={`${buttonClass} print:hidden`} disabled={pdfBusy} onClick={async()=>{setPdfBusy(true);setPdfError('');try{await downloadReportPdf('CNE Overview',[summarySection(data),monthSection(data),...(compare?[compare]:[])],applied);}catch{setPdfError('Unable to create PDF.');}finally{setPdfBusy(false);}}}><Download size={13}/>Summary PDF</button></div></div>
        <details className="rounded-md bg-[#F1F4F7] p-2 text-xs"><summary className="cursor-pointer font-semibold">Calculation Methods</summary>{overviewMetrics(data).map(([label],i)=><p className="mt-1" key={label}><strong>{label}:</strong> {overviewDefinitions[i]}</p>)}</details>
        {Object.values(data.quality).some(v=>v>0)&&<details className="text-xs"><summary>Data-quality alerts</summary>{table(qualitySection(data),{searchable:false})}</details>}
      </>}
      {(active==='explorer'||explorerVisited)&&<div className={active==='explorer'?'':'hidden print:hidden'}>{presetNotice4&&<p role="status" className="text-xs">{presetNotice4} {presetNotice4.includes('Retrieve employee details')&&!rawRegister&&<button type="button" className={buttonClass} disabled={registerBusy} onClick={()=>setDetailsRequested(true)}>Retrieve employee details</button>}{registerNotice}</p>}<ReportExplorer key={namedRevision4} accountKey={user.employeeId} onApplyNamedPreset={applyNamedPreset4} initialConfig={savedExplorer.current?.config} onConfiguration={config=>{if(latest.current===overviewKey)savedExplorer.current={session:sessionKey,config};}} data={data} reg={reg} master={master} period={applied} printing={printing} dataset={dataset} setDataset={setDataset} requestDetails={()=>setDetailsRequested(true)} registerNotice={registerNotice} masterBusy={masterBusy} refreshed={refreshed}/></div>}
      </div>
      <p className="text-[11px] text-slate-600">Confirmed attendance and known hours are counted for completed CNEs only. Internal employee identity requires a valid ID. Session area is not employee posting. Current-roster coverage is not historical compliance. External offsite attendance for internal staff is included.</p>
    </>}
  </div>;
};
