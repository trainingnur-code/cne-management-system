import React from 'react';

/** Quiz masthead visual language, with optional existing page actions. */
export function PageHeader({title,icon,endIcon=icon,actions,subtitle,decorative=true,embedded=false,compactActions=false}:{title:string;icon:React.ReactNode;endIcon?:React.ReactNode;actions?:React.ReactNode;subtitle?:React.ReactNode;decorative?:boolean;embedded?:boolean;compactActions?:boolean}){
  return <header className={`cne-unified-header relative min-w-0 overflow-hidden border-teal-100 bg-gradient-to-r from-white via-cyan-50 to-teal-100 px-3 py-2 sm:px-4 ${embedded?'border-b':'rounded-2xl border shadow-sm'}`}>
    {decorative&&<div className="pointer-events-none absolute -right-4 -top-12 h-40 w-40 rounded-full border-[24px] border-white/30" aria-hidden="true"/>}
    <div className={`relative flex min-w-0 items-center justify-between gap-3${compactActions&&actions?' cne-header-with-actions':''}`}>
      <div className="min-w-0"><h1 className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-teal-800"><span className="inline-flex shrink-0" aria-hidden="true">{icon}</span><span className="min-w-0 break-words">{title}</span></h1>{subtitle&&<div className="mt-1 text-xs text-slate-600">{subtitle}</div>}</div>
      <div className={compactActions&&actions?'cne-header-actions min-w-0':'shrink-0'}>{actions??<div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/70 text-teal-700 shadow-sm" aria-hidden="true">{endIcon}</div>}</div>
    </div>
  </header>;
}
