import React from 'react';
import { RefreshCw } from 'lucide-react';
import { ApiService } from '../../services/api';
export function CacheRefresh({action,retrievedAt,busy,onRefresh,timestampNote,iconOnly=false}:{iconOnly?:boolean;timestampNote?:string;action?:string;retrievedAt?:string|number|null;busy:boolean;onRefresh:()=>void}){
  const at=retrievedAt !== undefined ? retrievedAt : action ? ApiService.getDatasetRetrievedAt(action) : null;
  const date=at ? new Date(at) : null;
  const valid=date && Number.isFinite(date.getTime()) ? date : null;
  const full=valid?`${valid.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',hour12:true})} IST`:'Retrieval timestamp unavailable';
  const short=valid?`${valid.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short'})}, ${valid.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase()}`:'—';
  return <div className="cne-cache-refresh flex min-w-0 flex-wrap items-center justify-end gap-2 text-[11px] text-slate-600"><span title={timestampNote?`${full} · ${timestampNote}`:full} aria-label={timestampNote?`${full} · ${timestampNote}`:full}>Updated: {short}</span><button type="button" disabled={busy} onClick={onRefresh} aria-label="Refresh current data" aria-busy={busy} title={iconOnly?'Refresh current data':undefined} className={`inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-teal-200 bg-white px-2 font-medium text-teal-800 disabled:opacity-50 ${iconOnly?'min-w-11 sm:min-w-8 focus-visible:outline-2 focus-visible:outline-teal-600':''}`}><RefreshCw className={`h-3.5 w-3.5 ${busy?'animate-spin':''}`} aria-hidden="true"/>{!iconOnly&&'Refresh'}</button></div>;
}
