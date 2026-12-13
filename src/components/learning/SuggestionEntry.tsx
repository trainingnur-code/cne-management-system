import React,{lazy,Suspense,useState} from 'react';
const FeedbackAdmin=lazy(()=>import('./LearningFeedback').then(m=>({default:m.FeedbackAdmin})));
export function SuggestionEntry({page,compact=false}:{page:string;compact?:boolean}){
  return <button type="button" title="Feedback & Suggestions" aria-label="Feedback & Suggestions" className="min-h-10 rounded-lg px-2 text-xs font-semibold" onClick={()=>window.dispatchEvent(new CustomEvent('cne:open-suggestion',{detail:page}))}>{compact?'✉':'Feedback & Suggestions'}</button>;
}
export function FeedbackAdminEntry(){const [open,setOpen]=useState(false);return <div className="w-full"><button type="button" aria-expanded={open} className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={()=>setOpen(v=>!v)}>Feedback & Suggestions review</button>{open&&<Suspense fallback={<p>Loading…</p>}><FeedbackAdmin/></Suspense>}</div>;}
