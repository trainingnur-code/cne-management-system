import React from 'react';
import {ApiService} from '../../services/api';
export function CneCreationRecovery({retrospective,busy,onBusy,onRecovered,onError}:{retrospective:boolean;busy:boolean;onBusy:(v:boolean)=>void;onRecovered:(id?:string)=>void;onError:(s:string)=>void}){
 const pending=ApiService.getPendingCNECreation(retrospective);
 const inFlight=React.useRef(false);
 if(!pending)return null;
 async function resume(){if(busy||inFlight.current)return;inFlight.current=true;onBusy(true);try{const r=await ApiService.resumeCNECreation(retrospective);if(r.success)onRecovered(r.data?.cneId);else onError(r.message||'Original submission not yet confirmed.');}catch{onError('Original submission not yet confirmed. Retry the same request.');}finally{inFlight.current=false;onBusy(false);}}
 return <div className="p-2 border border-amber-200 bg-amber-50 rounded-lg text-xs text-amber-900 mr-auto"><p>Original submission awaiting confirmation: {pending.payload.topic||'CNE'}. Do not create a second record.</p><button type="button" disabled={busy} className="font-semibold underline mt-1 disabled:opacity-50" onClick={()=>void resume()}>Resume original submission</button></div>;
}
