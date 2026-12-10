import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
export const TOAST_DURATION={success:10000,info:10000,warning:15000,error:20000} as const;
export function ToastLayer({children}:{children:React.ReactNode}){
 const [target,setTarget]=useState<HTMLElement|null>(()=>typeof document==='undefined'?null:(document.fullscreenElement as HTMLElement|null)||document.body);
 useEffect(()=>{const update=()=>setTarget((document.fullscreenElement as HTMLElement|null)||document.body);document.addEventListener('fullscreenchange',update);return()=>document.removeEventListener('fullscreenchange',update);},[]);
 return target?createPortal(<div className="fixed right-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-4 z-[10000] flex flex-col gap-2 max-w-sm w-full px-4 pointer-events-none max-h-[65dvh] overflow-y-auto" data-cne-toast-layer="true" aria-label="Notifications">{children}<style>{'body:has(.cne-dashboard-present) [data-cne-toast-layer]{visibility:hidden}'}</style></div>,target):null;
}
export function TimedToast({duration,onDismiss,children,className=''}:{duration:number;onDismiss:()=>void;children:React.ReactNode;className?:string}){
 const [hover,setHover]=useState(false),[focus,setFocus]=useState(false);const paused=hover||focus;const remaining=useRef(duration),dismiss=useRef(onDismiss);dismiss.current=onDismiss;
 useEffect(()=>{if(paused)return;const started=Date.now();const timeout=window.setTimeout(()=>dismiss.current(),Math.max(0,remaining.current));return()=>{window.clearTimeout(timeout);remaining.current=Math.max(0,remaining.current-(Date.now()-started));};},[paused,duration]);
 return <div className={'pointer-events-auto relative overflow-hidden rounded-lg '+className} onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocusCapture={()=>setFocus(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocus(false);}}>{children}<div aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] w-full bg-current opacity-40 origin-left" style={{animation:`cne-toast-countdown ${duration}ms linear forwards`,animationPlayState:paused?'paused':'running'}}/><style>{'@keyframes cne-toast-countdown{from{transform:scaleX(1)}to{transform:scaleX(0)}}'}</style></div>;
}
