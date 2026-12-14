import React,{createContext,useState} from 'react';
import {createPortal} from 'react-dom';
import {PopupCloseButton} from './DetailDialog';
import {useAccessibleDialog} from './useAccessibleDialog';
export type HealthTab='overview'|'diagnostics'|'models'|'performance'|'security';
export const HealthTabContext=createContext<HealthTab>('models');
export function useHealthPreference<T extends string>(key:string,values:readonly T[],fallback:T){
 const [value,setValue]=useState<T>(()=>{try{const v=localStorage.getItem(key);return values.includes(v as T)?v as T:fallback;}catch{return fallback;}});
 return [value,(v:T)=>{setValue(v);try{localStorage.setItem(key,v);}catch{}}] as const;
}
export function HealthDialog({title,children,onClose,canClose=true}:{title:string;children:React.ReactNode;onClose:()=>void;canClose?:boolean}){
 const ref=useAccessibleDialog({isOpen:true,onRequestClose:onClose,canClose,initialFocus:'[data-cne-popup-close]'});
 return createPortal(<div onClick={e=>e.stopPropagation()} className="sh-page sh-overlay" style={{containerType:'normal'}}><div ref={ref} className="sh-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><div className="sh-toolbar"><h3>{title}</h3><PopupCloseButton onClose={onClose} canClose={canClose}/></div>{children}</div></div>,document.body);
}
