import React from 'react';
import { RefreshCw } from 'lucide-react';
import { ApiService } from '../../services/api';
export function CacheRefresh({action,busy,onRefresh}:{action:string;busy:boolean;onRefresh:()=>void}){
  const at=ApiService.getDatasetRetrievedAt(action);
  return <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-500"><span>{at?`Last cached retrieval: ${new Date(at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST`:'No retained response'}</span><button type="button" disabled={busy} onClick={onRefresh} aria-label="Retrieve current data" className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-teal-200 bg-white px-2 font-medium text-teal-800 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5"/>Retrieve</button></div>;
}
