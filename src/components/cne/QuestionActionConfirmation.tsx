import React from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CheckCircle2, Trash2, AlertTriangle } from 'lucide-react';
import { useAccessibleDialog } from '../common/useAccessibleDialog';

export type QuestionConfirmation = {cneId:string} & (
  | {kind:'import';questionId:string}
  | {kind:'delete';questionId:string;ordinal:number}
  | {kind:'text';questionId:string}
  | {kind:'save';openQR:boolean;fingerprint:string;reviewCount:number;finalised:number;drafts:number}
);

/** In-app confirmation, never a native browser prompt. Portal avoids the parent modal's clipping. */
export function QuestionActionConfirmation({action,onCancel,onConfirm}:{action:QuestionConfirmation;onCancel:()=>void;onConfirm:()=>void}) {
  const ref=useAccessibleDialog({isOpen:true,onRequestClose:onCancel,initialFocus:'[data-confirm-cancel]'});
  const isDelete=action.kind==='delete';
  const title=action.kind==='import'?'Import Question?':isDelete?`Delete Question ${action.ordinal}?`:action.kind==='text'?'Switch to Text?':action.openQR?'Save & Continue to QR':'Confirm Educator Review';
  const label=action.kind==='import'?'Import Draft':isDelete?'Delete':action.kind==='text'?'Switch to Text':action.openQR?'Save & Next':'Confirm Review & Save';
  const Icon=action.kind==='import'?BookOpen:isDelete?Trash2:action.kind==='text'?AlertTriangle:CheckCircle2;
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/65 p-3 sm:p-5">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="question-confirm-title" aria-describedby="question-confirm-message" tabIndex={-1} className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5">
        <h3 id="question-confirm-title" className="flex items-center gap-2 text-base font-bold text-slate-900"><Icon aria-hidden="true" className={`h-5 w-5 shrink-0 ${isDelete?'text-rose-700':'text-purple-700'}`}/>{title}</h3>
        <div id="question-confirm-message" className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
          {action.kind==='import' && <p>The selected Question Bank item will be imported as a Draft. Review the options, answer and clinical rationale before finalising.</p>}
          {action.kind==='delete' && <p>This removes the question from the active set. A previously saved version is retained in Question History. Discarding an unsaved edited version restores its original saved question.</p>}
          {action.kind==='text' && <p>The clinical image will be unlinked from this question. Its Drive file will not be deleted.</p>}
          {action.kind==='save' && <>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-center"><strong className="block text-lg text-emerald-800">{action.finalised}</strong>Finalised</div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-center"><strong className="block text-lg text-amber-800">{action.drafts}</strong>Drafts</div>
            </div>
            {action.reviewCount>0 && <p>By confirming, you confirm educator review of {action.reviewCount} newly finalised AI or Question Bank question(s): each stem, option, correct answer, rationale and source. AI review is not clinical approval. Pay particular attention to any AI-corrected answer key or review warning.</p>}
            {action.openQR && <p>Only finalised questions will be used in the Post-Test. Save the current set and continue to QR?</p>}
          </>}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" data-confirm-cancel onClick={onCancel} className="min-h-11 flex-1 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700">Cancel</button>
          <button type="button" onClick={onConfirm} className={`min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold text-white ${isDelete?'bg-rose-700':'bg-purple-700'}`}>{label}</button>
        </div>
      </div>
    </div>,document.body);
}
