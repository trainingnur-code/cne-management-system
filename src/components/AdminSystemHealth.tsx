import { AdminAiPerformance } from './AdminAiPerformance';
import { CneButton, CneCard, CneStatCard, CneTableShell, CneToolbar } from './common/CneUi';
import { PageHeader } from './common/PageHeader';
import React, {useEffect, useRef, useState} from 'react';
import {Activity, RefreshCw, LoaderCircle} from 'lucide-react';
import {ApiService} from '../services/api';
import type {SessionUser} from '../types';

type Check = {name:string; status:'OK'|'WARNING'|'ERROR'|'NOT_CHECKED'; detail:string};
type Health = {checkedAt:string;full:boolean;checks:Check[]};
const labels = {OK:'OK', WARNING:'Review', ERROR:'Error', NOT_CHECKED:'Not checked'};
const colors = {OK:'text-emerald-700 bg-emerald-50',WARNING:'text-amber-800 bg-amber-50',ERROR:'text-rose-700 bg-rose-50',NOT_CHECKED:'text-slate-600 bg-slate-100'};
export const AdminSystemHealth: React.FC<{user:SessionUser}> = ({user}) => {
  const [data,setData]=useState<Health|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [timings,setTimings]=useState(()=>ApiService.getApiTimings());
  const [cache,setCache]=useState(()=>ApiService.getMemoryUsage());
  const [lastChecked,setLastChecked]=useState<number|null>(null);
  const [targetEmployeeId,setTargetEmployeeId]=useState('');
  const [securityBusy,setSecurityBusy]=useState(false);
  const [securityMessage,setSecurityMessage]=useState('');
  const securityRunning=useRef(false);
  const revoke=async(all:boolean)=>{
    if(user.role!=='ADMIN'||securityRunning.current)return;
    const target=targetEmployeeId.trim();
    if(!all&&!target)return;
    if(!window.confirm(all?'Log out all staff sessions, including your own? QR participant verification is unaffected.':`Revoke all login sessions for ${target}?`))return;
    securityRunning.current=true;setSecurityBusy(true);setSecurityMessage('');
    try {
      const result=await ApiService.executeAction(all?'revokeAllLoginSessions':'revokeEmployeeSessions',all?{confirmation:'LOG OUT ALL'}:{targetEmployeeId:target});
      if(result.success){
        if(all||target.toUpperCase()===user.employeeId.trim().toUpperCase()){ApiService.logout();return;}
        setSecurityMessage('Employee login sessions revoked.');
      }else setSecurityMessage(result.message||'Session revocation was not confirmed.');
    }catch{setSecurityMessage('Session revocation was not confirmed. Retry or check the backend.');}
    finally{securityRunning.current=false;setSecurityBusy(false);}
  };
  const generation=useRef(0), running=useRef(false);
  const sessionKey=`${user.employeeId}:${user.token}`;
  const liveSession=useRef(sessionKey); liveSession.current=sessionKey;
  const run=async(full:boolean)=>{
    if(running.current||user.role!=='ADMIN')return;
    running.current=true;const id=++generation.current;
    const isCurrent=()=>id===generation.current&&liveSession.current===sessionKey;
    setBusy(true);setError('');
    try{
      const res=await ApiService.executeAction<Health>('getSystemHealth',{full});
      if(!isCurrent())return;
      if(!res.success||!res.data)throw new Error('Unable to complete diagnostics. Check backend deployment.');
      setData(res.data);setLastChecked(Date.now());setTimings(ApiService.getApiTimings());setCache(ApiService.getMemoryUsage());
    }catch{if(isCurrent())setError('Diagnostics could not be completed. Use Refresh to retry.');}
    finally{if(isCurrent()){running.current=false;setBusy(false);}}
  };
  useEffect(()=>{let active=true;setData(null);setLastChecked(null);running.current=false;void Promise.resolve().then(()=>{if(active)void run(false);});return()=>{active=false;generation.current++;running.current=false;};},[sessionKey,user.role]);
  if(user.role!=='ADMIN')return <p role="alert">Administrator access required.</p>;
  const recent=timings.filter(x=>x.action!=='getSystemHealth');
  const average=recent.length?Math.round(recent.reduce((sum,x)=>sum+x.elapsedMs,0)/recent.length):null;
  return <section className="cne-page-screen space-y-3 p-3 md:p-4">
    <div className="space-y-2">
      <PageHeader title="System Health" icon={<Activity className="h-3.5 w-3.5"/>} endIcon={<Activity className="h-5 w-5"/>} subtitle="On-demand checks · no automatic polling"/>
      <CneToolbar className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-500">{lastChecked?`Last successful check: ${new Date(lastChecked).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST`:'Not checked'}</span>
      <button disabled={busy} onClick={()=>void run(false)} className="cne-control flex items-center gap-2 px-3 disabled:opacity-50"><RefreshCw className="h-4 w-4"/>Refresh</button>
      <CneButton disabled={busy} onClick={()=>void run(true)} className="rounded-lg bg-purple-700 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Run full diagnostics</CneButton></CneToolbar>
    </div>
    {busy&&<p role="status" className="flex items-center gap-2 text-sm text-teal-700"><LoaderCircle className="h-4 w-4 animate-spin"/>Checking services…</p>}
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error} {data?'Previous results are shown below.':''}</p>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {[{label:'Recent API average',value:average===null?'Not measured':`${average} ms`},{label:'Recent requests',value:String(recent.length)},{label:'Failed requests',value:String(recent.filter(x=>!x.ok).length)},{label:'Browser memory cache',value:`${cache.entries} entries / ${Math.round(cache.estimatedBytes/1024)} KB`}].map(x=><CneStatCard key={x.label} className="cne-page-card p-3"><p className="text-xs text-slate-600">{x.label}</p><p className="mt-1 text-lg font-semibold text-teal-800">{x.value}</p></CneStatCard>)}
    </div>
    <CneCard className="cne-page-card space-y-3 p-3">
      <CneToolbar className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold text-teal-800">Browser data cache</h2><div className="flex flex-wrap gap-2"><button className="cne-control px-2 text-xs" onClick={()=>setCache(ApiService.getMemoryUsage())}>Update local statistics</button><button className="cne-control px-2 text-xs" onClick={()=>{ApiService.clearDataCache();setCache(ApiService.getMemoryUsage());}}>Clear all data cache</button></div></CneToolbar>
      <div className="grid grid-cols-2 gap-2 text-xs">{[["General",cache.generalBytes,cache.generalLimit],["Reporting",cache.reportingBytes,cache.reportingLimit]].map(([label,bytes,cap])=><div key={String(label)} className="rounded-lg bg-slate-50 p-2"><strong>{label}</strong><p>{(Number(bytes)/1048576).toFixed(2)} / {Number(cap)/1048576} MiB</p><progress className="w-full accent-teal-700" value={Number(bytes)} max={Number(cap)}/></div>)}</div>
      <p className="text-xs text-slate-600">Hits: {cache.hits} · Misses: {cache.misses} · Joined: {cache.joined} · Requests avoided: {cache.requestsAvoided} · Evictions: {cache.evictions}</p>
      <CneTableShell className="cne-table-scroll overflow-auto"><table className="w-full min-w-[540px] text-left text-xs"><thead><tr><th className="p-2">Dataset</th><th>Entries</th><th>Latest retrieval (IST)</th><th>Next expiry (IST)</th><th>Action</th></tr></thead><tbody>{cache.datasets.map(d=><tr key={d.action} className="border-t"><td className="p-2">{d.action}</td><td>{d.entries}</td><td>{new Date(d.retrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td>{new Date(d.expiresAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td><button className="cne-control px-2" aria-label={`Clear ${d.action} cache`} onClick={()=>{ApiService.clearDataCache(d.action);setCache(ApiService.getMemoryUsage());}}>Clear</button></td></tr>)}</tbody></table></CneTableShell>
      <p className="text-xs text-slate-500">Serialized RAM estimates only, not actual heap size. Clearing data does not log you out. Open views may still show their loaded data until explicitly retrieved. Local statistics do not call the backend.</p>
    </CneCard>
    <details className="cne-page-card space-y-3 p-3 border-rose-200">
      <summary className="cursor-pointer text-sm font-bold text-rose-800">Session Security</summary><div><p className="text-xs text-slate-600">Fixed 24-hour login · revocation on next authenticated request · no authentication sheet polling</p></div>
      <CneToolbar className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">Employee ID<input value={targetEmployeeId} onChange={event=>setTargetEmployeeId(event.target.value)} maxLength={100} disabled={securityBusy} className="cne-control px-3" placeholder="Enter Employee ID"/></label>
        <CneButton disabled={securityBusy||!targetEmployeeId.trim()} onClick={()=>void revoke(false)} className="rounded-lg border border-rose-700 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50">Revoke employee sessions</CneButton>
        <CneButton disabled={securityBusy} onClick={()=>void revoke(true)} className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Force logout all users</CneButton>
      </CneToolbar>
      {securityBusy&&<p role="status" className="text-xs text-slate-600">Revoking sessions…</p>}{securityMessage&&<p role="status" className="text-sm text-slate-700">{securityMessage}</p>}
    </details>
    <AdminAiPerformance key={sessionKey}/>
    <details className="cne-page-card overflow-hidden"><summary className="cursor-pointer p-3 text-sm font-bold">Diagnostic details</summary><CneTableShell className="cne-table-scroll max-h-[50vh] overflow-auto" role="region" aria-label="Diagnostic details" tabIndex={0}><table className="w-full min-w-[480px] text-left text-xs"><thead className="sticky top-0 bg-teal-100 text-teal-900"><tr><th className="p-2">Check</th><th className="p-2">Status</th><th className="p-2">Details</th></tr></thead><tbody>{(data?.checks||[]).map((x,i)=><tr key={x.name+i} className="border-t border-slate-200"><td className="p-2 font-medium">{x.name}</td><td className="p-2"><span className={`rounded px-2 py-1 ${colors[x.status]}`}>{labels[x.status]}</span></td><td className="p-2">{x.detail}</td></tr>)}</tbody></table></CneTableShell></details>
    <details className="cne-page-card overflow-hidden"><summary className="cursor-pointer p-3 text-sm font-bold">Recent API timings (this browser session)</summary><CneTableShell className="cne-table-scroll max-h-[45vh] overflow-auto" role="region" aria-label="Recent API timings" tabIndex={0}><table className="w-full min-w-[480px] text-left text-xs"><thead className="sticky top-0 bg-teal-100 text-teal-900"><tr><th className="p-2">Action</th><th className="p-2">Browser ms</th><th className="p-2">Backend ms</th><th className="p-2">Result</th></tr></thead><tbody>{recent.slice().reverse().map((x,i)=><tr key={i} className="border-t border-slate-200"><td className="p-2">{x.action}</td><td className="p-2">{x.elapsedMs}</td><td className="p-2">{x.backendMs??'—'}</td><td className="p-2">{x.ok?'Success':'Failed'}</td></tr>)}</tbody></table></CneTableShell><p className="p-3 text-xs text-slate-500">Network requests only; no persistent telemetry. No provider quota estimates or backup guarantees.</p></details>
  </section>;
};
