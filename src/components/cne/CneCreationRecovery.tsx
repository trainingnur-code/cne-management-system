import {AlertTriangle,RotateCcw} from 'lucide-react';
import React from 'react';
import {ApiService} from '../../services/api';
export function CneCreationRecovery({retrospective,busy,onBusy,onRecovered,onError}:{retrospective:boolean;busy:boolean;onBusy:(v:boolean)=>void;onRecovered:(id?:string)=>void;onError:(s:string)=>void}){
 const pending=ApiService.getPendingCNECreation(retrospective);
 const inFlight=React.useRef(false);
 if(!pending)return null;
 async function resume(){if(busy||inFlight.current)return;inFlight.current=true;onBusy(true);try{const r=await ApiService.resumeCNECreation(retrospective);if(r.success)onRecovered(r.data?.cneId);else onError(r.message||'Original submission not yet confirmed.');}catch{onError('Original submission not yet confirmed. Retry the same request.');}finally{inFlight.current=false;onBusy(false);}}
 return <div role="status" className="w-full flex flex-wrap items-center gap-2 p-3 border border-amber-200 bg-amber-50 rounded-lg text-xs text-amber-900 mr-auto"><AlertTriangle className="h-4 w-4 shrink-0"/><p className="flex-1 min-w-0">Original submission awaiting confirmation: {pending.payload.topic||'CNE'}. Do not create a second record.</p><button type="button" disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-white font-semibold min-h-10 disabled:opacity-50" onClick={()=>void resume()}><RotateCcw className="h-4 w-4"/>Resume original submission</button></div>;
}
