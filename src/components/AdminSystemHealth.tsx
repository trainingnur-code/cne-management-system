import { AdminAiPerformance } from './AdminAiPerformance';
import {ApplicationPerformancePanel} from './common/ApplicationPerformancePanel';
import {HealthDialog,HealthTabContext,useHealthPreference} from './common/SystemHealthUi';
import type {HealthTab} from './common/SystemHealthUi';
import './system-health.css';
import {PageHeader} from './common/PageHeader';
import React, {useEffect, useRef, useState} from 'react';
import {Activity, RefreshCw, LoaderCircle} from 'lucide-react';
import {ApiService} from '../services/api';
import type {SessionUser} from '../types';

type Check = {name:string; status:'OK'|'WARNING'|'ERROR'|'NOT_CHECKED'; detail:string};
type Health = {checkedAt:string;full:boolean;checks:Check[]};
const labels = {OK:'OK', WARNING:'Review', ERROR:'Error', NOT_CHECKED:'Not checked'};
const colors = {OK:'text-emerald-700 bg-emerald-50',WARNING:'text-amber-800 bg-amber-50',ERROR:'text-rose-700 bg-rose-50',NOT_CHECKED:'text-slate-600 bg-slate-100'};
const diagnosticGroup=(name:string)=>/AI|Gemini|model|provider|quota|email/i.test(name)?'AI Configuration & Services':/feedback|audit|correction|suggestion/i.test(name)?'Feedback & Audit Records':/question|score|post.test|assessment/i.test(name)?'Questions & Assessment':/CNE|participant|attendance|QR|receipt|external/i.test(name)?'CNE & Attendance Integrity':'Database & Sheet Structure';
export const AdminSystemHealth: React.FC<{user:SessionUser}> = ({user}) => {
  const [tab,setTab]=useHealthPreference<HealthTab>('cne.health.tab.v2',['overview','diagnostics','models','performance','security'],'overview');
  const [query,setQuery]=useState(''),[resultFilter,setResultFilter]=useState('all'),[sort,setSort]=useState('recent');
  const [confirmSecurity,setConfirmSecurity]=useState<{all:boolean;target:string}|null>(null);
  const [cacheConfirm,setCacheConfirm]=useState(false);
  const [data,setData]=useState<Health|null>(null);
  const [busy,setBusy]=useState(false);
  const [runningCheck,setRunningCheck]=useState<'quick'|'full'|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [timings,setTimings]=useState(()=>ApiService.getApiTimings());
  const [cache,setCache]=useState(()=>ApiService.getMemoryUsage());
  const [lastChecked,setLastChecked]=useState<number|null>(null);
  const [targetEmployeeId,setTargetEmployeeId]=useState('');
  const [securityBusy,setSecurityBusy]=useState(false);
  const [securityAction,setSecurityAction]=useState<'all'|'employee'|null>(null);
  const [securityMessage,setSecurityMessage]=useState('');
  const securityRunning=useRef(false);
  const revoke=async(all:boolean,target:string)=>{
    if(user.role!=='ADMIN'||securityRunning.current)return;
    if(!all&&!target)return;

    securityRunning.current=true;setSecurityAction(all?'all':'employee');setSecurityBusy(true);setSecurityMessage('');setNotice('');
    try {
      const result=await ApiService.executeAction(all?'revokeAllLoginSessions':'revokeEmployeeSessions',all?{confirmation:'LOG OUT ALL'}:{targetEmployeeId:target});
      if(result.success){
        if(all||target.toUpperCase()===user.employeeId.trim().toUpperCase()){ApiService.logout();return;}
        setSecurityMessage('Employee login sessions revoked.');
      }else setSecurityMessage(result.message||'Session revocation was not confirmed.');
    }catch{setSecurityMessage('Session revocation was not confirmed. Retry or check the backend.');}
    finally{securityRunning.current=false;setSecurityBusy(false);setSecurityAction(null);}
  };
  const generation=useRef(0), running=useRef(false);
  const sessionKey=`${user.employeeId}:${user.token}`;
  const liveSession=useRef(sessionKey); liveSession.current=sessionKey;
  const run=async(full:boolean)=>{
    if(running.current||user.role!=='ADMIN')return;
    running.current=true;const id=++generation.current;
    const isCurrent=()=>id===generation.current&&liveSession.current===sessionKey;
    setBusy(true);setRunningCheck(full?'full':'quick');setError('');setNotice('');
    try{
      const res=await ApiService.executeAction<Health>('getSystemHealth',{full});
      if(!isCurrent())return;
      if(!res.success||!res.data)throw new Error('Unable to complete diagnostics. Check backend deployment.');
      setNotice(full?'Full diagnostics completed. Review service results below.':'Quick check completed.');setData(res.data);setLastChecked(Date.parse(res.data.checkedAt));setTimings(ApiService.getApiTimings());setCache(ApiService.getMemoryUsage());
    }catch{if(isCurrent())setError('Diagnostics could not be completed. Use Quick check or Full diagnostics to retry.');}
    finally{if(isCurrent()){running.current=false;setBusy(false);setRunningCheck(null);}}
  };
  useEffect(()=>{let active=true;setData(null);setLastChecked(null);running.current=false;void Promise.resolve().then(()=>{if(active)void run(false);});return()=>{active=false;generation.current++;running.current=false;};},[sessionKey,user.role]);
  if(user.role!=='ADMIN')return <p role="alert">Administrator access required.</p>;
  const recent=timings.filter(x=>x.action!=='getSystemHealth');
  const average=recent.length?Math.round(recent.reduce((sum,x)=>sum+x.elapsedMs,0)/recent.length):null;
  const stamp=(v:number|string)=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
  const failed=recent.filter(x=>!x.ok).length;
  const filtered=recent.slice().reverse().filter(x=>x.action.toLowerCase().includes(query.toLowerCase())&&(resultFilter==='all'||x.ok===(resultFilter==='success'))).sort((a,b)=>sort==='slow'?b.elapsedMs-a.elapsedMs:0);
  const checkCounts=(['OK','WARNING','ERROR','NOT_CHECKED'] as const).map(status=>({status,count:(data?.checks||[]).filter(x=>x.status===status).length}));
  const cachePanel=<div className="sh-panel space-y-3"><div className="sh-toolbar"><h2>Browser data cache</h2><div className="sh-actions"><button onClick={()=>{setCache(ApiService.getMemoryUsage());setTimings(ApiService.getApiTimings());setNotice('Local statistics updated.');}}>Update local statistics</button><button className="sh-danger" onClick={()=>setCacheConfirm(true)}>Clear all</button></div></div><div className="grid grid-cols-2 gap-2">{[['General',cache.generalBytes,cache.generalLimit],['Reporting',cache.reportingBytes,cache.reportingLimit],['Clinical insight images',cache.insightBytes,cache.insightLimit]].map(([label,bytes,cap])=><div key={String(label)} className="sh-secondary"><strong>{label}</strong><p>{(Number(bytes)/1048576).toFixed(2)} / {Number(cap)/1048576} MiB</p><div className="sh-meter" role="meter" aria-label={String(label)+' cache'} aria-valuemin={0} aria-valuemax={Number(cap)} aria-valuenow={Number(bytes)}><span style={{width:`${Number(cap)>0?Math.min(100,100*Number(bytes)/Number(cap)):0}%`}}/></div></div>)}</div><dl className="sh-details-grid">{[['Entries',cache.entries],['Hits',cache.hits],['Misses',cache.misses],['Joined',cache.joined],['Requests avoided',cache.requestsAvoided],['Evictions',cache.evictions]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><details><summary>Cached datasets ({cache.datasets.length})</summary>{cache.datasets.length?cache.datasets.map(d=><details key={d.action} className="sh-detail border-b border-slate-200"><summary>{d.action} · {d.entries}</summary><p className="sh-muted">Retrieved: {stamp(d.retrievedAt)} IST<br/>Expires: {stamp(d.expiresAt)} IST</p><button aria-label={`Clear ${d.action} cache`} onClick={()=>{ApiService.clearDataCache(d.action);setCache(ApiService.getMemoryUsage());setNotice('Dataset cache cleared.');}}>Clear dataset</button></details>):<p className="sh-muted">No cached datasets.</p>}</details><p className="sh-muted">Per-tab serialized memory estimate, not actual heap. Clearing cache retains login; open views may need retrieval. Local controls do not call the backend.</p></div>;
  return <section className="cne-page-screen sh-page space-y-3 p-3 md:p-4">
    <PageHeader title="System Health" icon={<Activity className="h-3.5 w-3.5"/>} decorative={false} compactActions subtitle={<span>{lastChecked?`Last successful ${data?.full?'full':'quick'} check: ${stamp(lastChecked)} IST`:'Not checked'} · On demand · Version 1.0.2</span>} actions={<div className="sh-actions"><button disabled={busy} aria-busy={runningCheck==='quick'} onClick={()=>void run(false)} className="sh-primary flex items-center gap-2">{runningCheck==='quick'?<><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>Checking…</>:<><RefreshCw className="h-4 w-4" aria-hidden="true"/>Quick check</>}</button><button disabled={busy} onClick={()=>{setTab('diagnostics');void run(true);}} aria-busy={runningCheck==='full'}>{runningCheck==='full'?<><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>Running diagnostics…</>:'Full diagnostics'}</button></div>}/>
    {notice&&<p role="status" className="sh-notice">{notice}</p>}
    <nav className="sh-tabs" aria-label="System Health sections">{([['overview','Overview'],['diagnostics','Diagnostics'],['models','AI Models'],['performance','AI Performance'],['security','Security']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    {busy&&<p role="status" className="sh-notice flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin"/>Checking services…</p>}{error&&<p role="alert" className="sh-notice sh-fail">{error} {data?'Previous results retained; not current.':''}</p>}
    <div hidden={tab!=='overview'} className="space-y-3"><div className="sh-kpis">{[['Recent API average',average===null?'Not measured':`${(average/1000).toFixed(2)} s`],['Recent requests',recent.length],['Failed requests',`${failed}${recent.length?` (${(100*failed/recent.length).toFixed(1)}%)`:''}`],['Browser cache',`${Math.round(cache.estimatedBytes/1024)} KB`]].map(([label,value])=><div key={label} className="sh-kpi"><p className="sh-muted">{label}</p><p className="sh-value">{value}</p></div>)}</div><div className="sh-grid sh-overview-grid">{cachePanel}<div className="sh-panel space-y-2"><div className="sh-toolbar"><h2>Service checks</h2><button onClick={()=>setTab('diagnostics')}>Details</button></div><p className="sh-muted">{data?(data.full?'Full diagnostics':'Quick check only'):'Not yet checked'}</p>{data?checkCounts.map(({status,count})=><div key={status} className="sh-toolbar"><span className={colors[status]+' rounded px-2'}>{labels[status]}</span><strong>{count}</strong></div>):<p>No diagnostic results.</p>}<p className="sh-muted">Unchecked services are not confirmed healthy.</p></div><div className="sh-panel space-y-2"><h2>AI & security</h2><p className="sh-muted">AI configuration and performance are retrieved on demand.</p><div className="sh-actions"><button onClick={()=>setTab('models')}>Manage AI models</button><button onClick={()=>setTab('performance')}>AI performance</button><button onClick={()=>setTab('security')}>Session security</button></div><p className="sh-muted">24-hour login sessions · revocation on next authenticated request.</p></div></div></div>
    <div hidden={tab!=='diagnostics'} className="sh-grid"><div className="sh-panel space-y-2"><h2>Diagnostic details</h2><p className="sh-muted">{data?`${data.full?'Full':'Quick'} check · ${stamp(data.checkedAt)} IST`:'No results yet'}</p><div className="sh-scroll" role="region" aria-label="Diagnostic details" tabIndex={0}>{['Database & Sheet Structure','CNE & Attendance Integrity','Questions & Assessment','Feedback & Audit Records','AI Configuration & Services'].map(group=>{const groupChecks=(data?.checks||[]).filter(x=>diagnosticGroup(x.name)===group);return groupChecks.length?<details key={group} className="sh-detail border-b border-slate-200"><summary className="font-semibold">{group} ({groupChecks.length}) · {groupChecks.filter(x=>x.status==='WARNING'||x.status==='ERROR').length} findings</summary>{groupChecks.map((x,i)=><details key={x.name+i} className="sh-detail border-b border-slate-200"><summary><span className="sh-toolbar"><span>{x.name}</span><span className={colors[x.status]+' rounded px-2'}>{labels[x.status]}</span></span></summary><p className="sh-muted">{x.detail}</p></details>)}</details>:null;})}</div><p className="sh-muted">Gemini configuration does not confirm provider access. Backup verification is not implemented.</p></div><div className="sh-panel space-y-2"><div className="sh-toolbar"><h2>Recent API timings</h2><button onClick={()=>{setTimings(ApiService.getApiTimings());setNotice('Local API timings updated.');}}>Update local</button></div><div className="sh-actions"><input aria-label="Filter operations" placeholder="Search operation" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Filter result" value={resultFilter} onChange={e=>setResultFilter(e.target.value)}><option value="all">All results</option><option value="success">Success</option><option value="failed">Failed</option></select><select aria-label="Sort API timings" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Newest first</option><option value="slow">Slowest first</option></select></div><div className="sh-scroll max-h-[50vh]" role="region" aria-label="Recent API timings" tabIndex={0}><table><thead><tr><th>Operation</th><th>Browser</th><th>Backend</th><th>Result</th></tr></thead><tbody>{filtered.map((x,i)=><tr key={i}><td>{x.action}</td><td>{x.elapsedMs} ms</td><td>{x.backendMs==null?'—':`${x.backendMs} ms`}</td><td className={x.ok?'sh-pass':'sh-fail'}>{x.ok?'Success':'Failed'}</td></tr>)}</tbody></table>{!filtered.length&&<p className="sh-muted">No matching requests.</p>}</div><p className="sh-muted">This browser session; network requests only. Provider timings are separate.</p></div></div>
    {tab==='diagnostics'&&<ApplicationPerformancePanel onUpdate={()=>{setTimings(ApiService.getApiTimings());setCache(ApiService.getMemoryUsage());}}/>}
    <div hidden={tab!=='models'&&tab!=='performance'}><HealthTabContext.Provider value={tab}><AdminAiPerformance key={sessionKey}/></HealthTabContext.Provider></div>
    <div hidden={tab!=='security'} className="sh-grid"><div className="sh-panel space-y-2"><h2>Session security</h2><p>Fixed 24-hour login</p><p className="sh-muted">Revocation on next authenticated request. No authentication sheet polling.</p></div><div className="sh-panel space-y-2"><h2>Employee session control</h2><label className="flex flex-col gap-1">Employee ID<input value={targetEmployeeId} onChange={event=>setTargetEmployeeId(event.target.value)} maxLength={100} disabled={securityBusy} placeholder="Enter Employee ID"/></label><button className="sh-danger" disabled={securityBusy||!targetEmployeeId.trim()} onClick={()=>setConfirmSecurity({all:false,target:targetEmployeeId.trim()})} aria-busy={securityAction==='employee'}>{securityAction==='employee'?<><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>Revoking…</>:'Revoke employee sessions'}</button></div><div className="sh-panel space-y-2"><h2>Emergency logout</h2><p className="sh-muted">Revokes all login sessions including your own. QR participant verification is unaffected.</p><button className="sh-danger" disabled={securityBusy} onClick={()=>setConfirmSecurity({all:true,target:''})} aria-busy={securityAction==='all'}>{securityAction==='all'?<><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>Revoking…</>:'Force logout all users'}</button></div>{securityBusy&&<p role="status">Revoking sessions…</p>}{securityMessage&&<p role="status" className="sh-notice sh-span">{securityMessage}</p>}</div>
    {confirmSecurity&&<HealthDialog title="Confirm session revocation" onClose={()=>setConfirmSecurity(null)}><p>{confirmSecurity.all?'Log out all staff, including your own session?':`Revoke all login sessions for ${confirmSecurity.target}?`}</p><button className="sh-danger" onClick={()=>{const c=confirmSecurity;setConfirmSecurity(null);void revoke(c.all,c.target);}}>Confirm revocation</button></HealthDialog>}
    {cacheConfirm&&<HealthDialog title="Clear browser data cache?" onClose={()=>setCacheConfirm(false)}><p>Cached data for this tab will be removed. Login and Sheet records are retained.</p><button className="sh-danger" onClick={()=>{ApiService.clearDataCache();setCache(ApiService.getMemoryUsage());setCacheConfirm(false);setNotice('Browser data cache cleared.');}}>Clear all data cache</button></HealthDialog>}
  </section>;
};
