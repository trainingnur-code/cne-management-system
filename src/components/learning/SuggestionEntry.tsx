import {MessageSquarePlus} from 'lucide-react';
import React,{lazy,Suspense,useState} from 'react';
const FeedbackAdmin=lazy(()=>import('./LearningFeedback').then(m=>({default:m.FeedbackAdmin})));
export function SuggestionEntry({page,compact=false,placement='profile',onOpen}:{page:string;compact?:boolean;placement?:'sidebar'|'mobile'|'profile';onOpen?:()=>void}){
  return <button type="button" title="Feedback & Suggestions" aria-label="Feedback & Suggestions" className={`${placement==='sidebar'?'cne-sidebar-link':placement==='mobile'?'cne-mobile-nav-link':'text-teal-800 hover:bg-teal-50'} flex min-h-11 w-full items-center rounded-lg text-left ${compact?'justify-center px-2':'gap-3 px-3'}`} role={placement==='mobile'?'menuitem':undefined} onClick={()=>{onOpen?.();window.dispatchEvent(new CustomEvent('cne:open-suggestion',{detail:page}));}}><MessageSquarePlus className="h-[18px] w-[18px] shrink-0" aria-hidden="true"/>{!compact&&<span className="text-[13px] font-medium">Feedback &amp; Suggestions</span>}</button>;
}
export function FeedbackAdminEntry(){return <Suspense fallback={<p role="status" className="p-4 text-sm text-slate-500">Loading feedback tools…</p>}><FeedbackAdmin/></Suspense>;}
