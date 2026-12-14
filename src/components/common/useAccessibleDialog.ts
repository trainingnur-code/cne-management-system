import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

type Entry = { dialog: HTMLElement; close: () => void; canClose: () => boolean; opener: HTMLElement | null; backdrop: () => HTMLElement | null };
const OPEN_DIALOGS: Entry[] = [];
let originalBodyOverflow: string | null = null;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
const marker = 'cnePopupOpen';
let historyUrl = '';
let releasing = false;
let lastNestedEscape: { parent: HTMLElement; at: number }[] = [];
const visible = (node: HTMLElement | null): node is HTMLElement => !!node?.isConnected && !!node.getClientRects().length && !node.closest('[hidden],[inert],[aria-hidden="true"]') && getComputedStyle(node).visibility !== 'hidden';
const top = () => OPEN_DIALOGS.slice().reverse().find(e => visible(e.dialog));
const targets = (dialog: HTMLElement) => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
const focus = (entry: Entry, selector?: string) => {
  const preferred = selector ? entry.dialog.querySelector<HTMLElement>(selector) : null;
  (visible(preferred) && !preferred.matches(':disabled') ? preferred : targets(entry.dialog)[0] || entry.dialog).focus({preventScroll:true});
};
function updateTop() {
  const active = top();
  for (const e of OPEN_DIALOGS) {
    e.dialog.toggleAttribute('data-cne-popup-top', e === active);
  }
  document.body.toggleAttribute('data-cne-popup-open', !!active);
}
function armHistory() {
  // Workspaces already own a same-route sentinel. Reuse it rather than
  // stacking another browser entry over the active workspace.
  if (window.history.state?.cneWorkspaceOpen || releasing) return;
  historyUrl = window.location.href;
  if (!window.history.state?.[marker]) window.history.pushState({...window.history.state,[marker]:true}, '', historyUrl);
}
function releaseHistory() {
  if (!historyUrl || OPEN_DIALOGS.length || releasing) return;
  const same = window.location.href === historyUrl && window.history.state?.[marker];
  historyUrl = '';
  if (same) { releasing = true; window.history.back(); }
}
/** Consume Back even when close is blocked; never fall through to a parent. */
export function requestPopupBack(): boolean {
  const entry = top();
  if (!entry) return false;
  if (entry.canClose()) entry.close();
  return true;
}
/** App calls this before its existing workspace and route handlers. */
export function handlePopupHistoryBack(): boolean {
  if (releasing) { releasing = false; if (top()) armHistory(); return true; }
  if (!historyUrl) {
    // Forward into a stale, closed popup marker must not reopen data.
    if (window.history.state?.[marker]) { const state = {...window.history.state}; delete state[marker]; window.history.replaceState(state,'',window.location.href); }
    return false;
  }
  if (!top()) { historyUrl = ''; return false; }
  if (window.location.href !== historyUrl) window.history.pushState({...window.history.state,[marker]:true},'',historyUrl);
  else armHistory();
  requestPopupBack();
  return true;
}
/** Native fullscreen Escape can be delivered as fullscreenchange instead of keydown. */
export function consumeNestedFullscreenExit(parent: HTMLElement | null): boolean {
  if (!parent) return false;
  const recent = lastNestedEscape.some(e => e.parent === parent && Date.now()-e.at < 500);
  lastNestedEscape = lastNestedEscape.filter(e => e.parent !== parent);
  if(recent)return true;
  const active=top();
  if(active&&active.dialog!==parent&&OPEN_DIALOGS.some(e=>e.dialog===parent)){requestPopupBack();return true;}
  return false;
}
function handleKeyboard(event: KeyboardEvent) {
  const entry = top(); if (!entry) return;
  if (event.key === 'Escape') {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.repeat) {
      lastNestedEscape = OPEN_DIALOGS.filter(e=>e!==entry).map(e=>({parent:e.dialog,at:Date.now()}));
      requestPopupBack();
    }
    return;
  }
  if (event.key !== 'Tab') return;
  const items = targets(entry.dialog), first = items[0], last = items[items.length-1];
  const current = document.activeElement;
  if (!first) { event.preventDefault(); entry.dialog.focus(); return; }
  if (!entry.dialog.contains(current) || current === entry.dialog || (event.shiftKey ? current === first : current === last)) {
    event.preventDefault(); (event.shiftKey ? last : first).focus();
  }
}
function guardFocus(event: FocusEvent) {
  const entry = top();
  if (entry && event.target instanceof Node && !entry.dialog.contains(event.target)) focus(entry);
}
function guardBackground(event: Event) {
  const entry = top(); if (!entry || !(event.target instanceof Node)) return;
  // Permit the existing backdrop policy, but not controls behind it.
  const parent = entry.dialog.parentElement;
  const surface = parent && parent !== document.body && getComputedStyle(parent).position === 'fixed' ? parent : entry.dialog;
  if (!surface.contains(event.target) && !entry.backdrop()?.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); }
}
function workspaceBack(event: Event) { if (requestPopupBack()) event.preventDefault(); }
function attach() {
  document.addEventListener('keydown',handleKeyboard,true);
  document.addEventListener('focusin',guardFocus,true);
  document.addEventListener('pointerdown',guardBackground,true);
  document.addEventListener('click',guardBackground,true);
  document.addEventListener('cne:popup-back',workspaceBack);
}
function detach() {
  document.removeEventListener('keydown',handleKeyboard,true);
  document.removeEventListener('focusin',guardFocus,true);
  document.removeEventListener('pointerdown',guardBackground,true);
  document.removeEventListener('click',guardBackground,true);
  document.removeEventListener('cne:popup-back',workspaceBack);
}
/** Single event-driven stack; no observers, polling, storage or network reads. */
export function useAccessibleDialog(options: {
  isOpen: boolean;
  onRequestClose?: () => void;
  canClose?: boolean;
  initialFocus?: string;
  backdrop?: () => HTMLElement | null;
}): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement>(null);
  const latest = useRef(options); latest.current = options;
  useEffect(() => {
    if (!options.isOpen || typeof document === 'undefined') return;
    const dialog = dialogRef.current; if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry: Entry = {dialog,opener,backdrop:()=>latest.current.backdrop?.()??null,close:()=>latest.current.onRequestClose?.(),canClose:()=>!!latest.current.onRequestClose && (latest.current.canClose ?? true)};
    if (!OPEN_DIALOGS.length) {
      originalBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden'; attach(); armHistory();
    }
    // React can run a child's effect before its parent when both mount together.
    const child = OPEN_DIALOGS.findIndex(e=>dialog.contains(e.dialog));
    if (child>=0) OPEN_DIALOGS.splice(child,0,entry); else OPEN_DIALOGS.push(entry);
    updateTop(); if (top()===entry) focus(entry,latest.current.initialFocus);
    return () => {
      const wasTop = OPEN_DIALOGS[OPEN_DIALOGS.length-1]===entry;
      const i=OPEN_DIALOGS.indexOf(entry); if(i>=0) OPEN_DIALOGS.splice(i,1);
      dialog.removeAttribute('data-cne-popup-top'); lastNestedEscape=lastNestedEscape.filter(e=>e.parent!==dialog); updateTop();
      if (!OPEN_DIALOGS.length) {
        detach(); document.body.style.overflow = originalBodyOverflow ?? ''; originalBodyOverflow=null;
        // Defer so StrictMode cleanup/remount or same-commit replacement doesn't pop history.
        queueMicrotask(releaseHistory);
      }
      if (wasTop) {
        const expected=top();
        requestAnimationFrame(()=>{
          if(top()!==expected)return;
          if(visible(opener)&&opener!==document.body&&(!expected||expected.dialog.contains(opener))&&!opener.matches(':disabled')) opener.focus({preventScroll:true});
          else if(expected) focus(expected);
        });
      }
    };
  },[options.isOpen]);
  return dialogRef;
}
