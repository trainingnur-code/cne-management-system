import React, {useEffect,useRef,useState} from 'react';
import { DropdownRetry } from './DropdownRetry';
import { KayakalpModule } from '../../types';
import { kayakalpNames, encodeKayakalpNames } from '../../services/kayakalp';

interface Props {id:string;modules:KayakalpModule[];value:string;onChange:(moduleName:string)=>void;disabled?:boolean;error?:string;loading?:boolean;onRetry?:()=>void;}
export const KayakalpModuleField: React.FC<Props> = ({id,modules,value,onChange,disabled=false,error='',loading=false,onRetry})=>{
  const selected=kayakalpNames(value),active=modules.filter(m=>m.status==='ACTIVE');
  const [open,setOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const close=()=>{setOpen(false);trigger.current?.focus();};
  useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&root.current?.contains(document.activeElement)){e.preventDefault();e.stopPropagation();close();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key,true);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key,true);};},[open]);
  useEffect(()=>{setOpen(false);},[disabled]);
  const choices=[...active.map(m=>({name:m.name,historical:false})),...selected.filter(name=>!active.some(m=>m.name===name)).map(name=>({name,historical:true}))];
  const visible=choices;
  const toggle=(name:string,checked:boolean)=>onChange(encodeKayakalpNames(checked?[...new Set([...selected,name])]:selected.filter(n=>n!==name)));
  return <div ref={root} className="space-y-1.5 min-w-0">
    <label htmlFor={id} className="block text-xs font-bold uppercase tracking-wider text-slate-700">Kayakalp Training Module <span className="font-medium normal-case tracking-normal text-slate-500">(Optional)</span></label><DropdownRetry error={error} loading={loading} onRetry={onRetry} label="Kayakalp modules"/>
    <button ref={trigger} id={id} type="button" aria-expanded={open} aria-controls={`${id}-choices`} disabled={disabled} onClick={()=>{setOpen(v=>!v);}} className="w-full min-h-11 rounded-lg border border-slate-300 bg-white p-2.5 text-left text-xs text-slate-800 focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-60">{selected.length?`${selected.length} module${selected.length===1?'':'s'} selected`:loading?'Loading modules…':error?'Modules unavailable':'Not applicable / No module selected'} <span aria-hidden="true" className="float-right">{open?'▴':'▾'}</span></button>
    {selected.length>0&&<div className="flex flex-wrap gap-1.5">{selected.map(name=><span key={name} className="inline-flex max-w-full items-center gap-1 break-words rounded-md bg-teal-100 px-2 py-1 text-xs text-teal-900"><span className="min-w-0 break-words">{name}</span><button type="button" disabled={disabled} aria-label={`Remove ${name}`} className="h-8 w-8 shrink-0 rounded hover:bg-teal-200" onClick={()=>onChange(encodeKayakalpNames(selected.filter(n=>n!==name)))}>×</button></span>)}</div>}
    {open&&!disabled&&<div id={`${id}-choices`} role="group" aria-label="Select Kayakalp training modules" className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs"><button type="button" className="min-h-10 rounded border px-2" onClick={()=>onChange(encodeKayakalpNames([...new Set([...selected,...active.map(m=>m.name)])]))}>Select All</button><button type="button" className="min-h-10 rounded border px-2" onClick={()=>onChange(encodeKayakalpNames([]))}>Clear All</button><span aria-live="polite">{selected.length} selected</span></div>
      <div className="max-h-56 overflow-y-auto space-y-1">{visible.map(m=><label key={m.name} className={`flex min-h-10 items-center gap-2 px-2 text-xs rounded ${selected.includes(m.name)?'bg-emerald-50 text-emerald-900 font-semibold':'hover:bg-slate-50'}`}><input type="checkbox" className="accent-teal-700 h-4 w-4 shrink-0" checked={selected.includes(m.name)} onChange={e=>toggle(m.name,e.target.checked)}/><span className="min-w-0 break-words">{m.name}{m.historical?' (Current — inactive or renamed)':''}</span></label>)}{!visible.length&&<p className="text-xs text-slate-500">No active modules available.</p>}</div>
    </div>}
  </div>;
};
