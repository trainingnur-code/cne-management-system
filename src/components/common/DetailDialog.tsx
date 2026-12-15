import React from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {useAccessibleDialog} from './useAccessibleDialog';
export const detailButton='inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50';
export const detailPrimary='inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
export const detailField='mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:ring-1 focus:ring-teal-500';
export function PopupCloseButton({onClose,canClose=true,label='Close'}:{onClose:()=>void;canClose?:boolean;label?:string}){
 return <button type="button" data-cne-popup-close aria-label={label} disabled={!canClose} onClick={e=>{e.stopPropagation();if(canClose)onClose();}} className="inline-flex h-11 w-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-white focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-40"><X className="h-5 w-5" aria-hidden="true"/></button>;
}
export function DetailDialog({title,onClose,children,wide=false,canClose=true,accent='teal',headerNotice}:{title:string;onClose:()=>void;children:React.ReactNode;wide?:boolean;canClose?:boolean;accent?:'teal'|'purple';headerNotice?:React.ReactNode}){
 const ref=useAccessibleDialog({isOpen:true,onRequestClose:onClose,canClose,initialFocus:'[data-cne-popup-close]'});
 return createPortal(<div onClick={e=>e.stopPropagation()} className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/50 p-3 sm:p-5"><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`flex max-h-[88dvh] w-full ${wide?'max-w-4xl':'max-w-lg'} flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800 shadow-xl`}><header className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 ${accent==='purple'?'border-purple-100 bg-purple-50/70':'border-teal-100 bg-teal-50/70'}`}><h2 className="min-w-0 break-words text-sm font-bold text-slate-900">{title}</h2><PopupCloseButton onClose={onClose} canClose={canClose}/></header>{headerNotice&&<div className="shrink-0">{headerNotice}</div>}<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm">{children}</div></div></div>,document.body);
}
