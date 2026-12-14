import React from 'react';
import {createPortal} from 'react-dom';
import {useAccessibleDialog} from './useAccessibleDialog';

/** Adapter for existing fixed modal surfaces: retain content, styling and
 * operation-specific dismiss callbacks, with no additional data requests. */
export function LegacyPopup({onRequestClose,canClose=true,label,children,onClick,...rest}:React.HTMLAttributes<HTMLDivElement>&{onRequestClose:()=>void;canClose?:boolean;label:string}) {
 const ref=useAccessibleDialog({isOpen:true,onRequestClose,canClose,initialFocus:'[data-cne-popup-close]'});
 return createPortal(<div {...rest} ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={e=>{e.stopPropagation();if(canClose&&e.target===e.currentTarget)onClick?.(e);}}>{children}</div>,document.body);
}
