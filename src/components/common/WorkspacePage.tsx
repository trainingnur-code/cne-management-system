import React, { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import './workspace-page.css';
import { DetailDialog, detailButton } from './DetailDialog';

// A transient, in-memory presentation stack. No IDs, records, or protected state
// are stored in the URL, history state, localStorage or sessionStorage. A history marker only records that a workspace is open.
type Section = {label:string; pageTitle:string; disabled:boolean; open:()=>void};
type Entry = { sections: () => Section[] | undefined; url:string; id: symbol; title: () => string; busy: () => boolean; dirty: () => boolean; close: () => void; scroll: number; opener: HTMLElement | null };
const entries: Entry[] = [];
const listeners = new Set<() => void>();
let revision = 0;
let host: HTMLDivElement | null = null;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => revision;
const notify = () => { revision++; listeners.forEach(listener => listener()); };
const top = () => entries[entries.length - 1];
const navigationParent = () => entries.slice().reverse().find(item => item.sections() !== undefined);
let lastOrigin: { owner:symbol|undefined; scroll:number; opener:HTMLElement|null } | undefined;
const rememberOrigin = () => { lastOrigin = {owner:top()?.id,scroll:window.scrollY,opener:document.activeElement instanceof HTMLElement ? document.activeElement : null}; };
export const hasWorkspace = () => entries.length > 0;
const historyMarker = 'cneWorkspaceOpen';
let historyUrl = '';
let historyClosing = false;
function armWorkspaceHistory() {
  if (!window.history?.pushState) return;
  historyUrl=window.location.href;
  if(window.history.state?.[historyMarker])return;
  window.history.pushState({...window.history.state,[historyMarker]:true}, '', historyUrl);
}
// Popstate is routed here by App before changing the main view. Re-arm the
// same-route sentinel even when Back is blocked by a pending/dirty operation.
export function handleWorkspaceHistoryBack(): boolean {
  if (historyClosing) { historyClosing=false; return true; }
  if (!entries.length || !historyUrl) {
    if(window.history?.state?.[historyMarker]){const state={...window.history.state};delete state[historyMarker];window.history.replaceState(state,'',window.location.href);}
    return false;
  }
  if (window.location.href!==historyUrl) {
    window.history.pushState({...window.history.state,[historyMarker]:true}, '', historyUrl);
  } else armWorkspaceHistory();
  requestWorkspaceBack();
  return true;
}
function releaseWorkspaceHistory() {
  if (entries.length || !historyUrl) return;
  const same=window.location.href===historyUrl && window.history?.state?.[historyMarker];
  historyUrl='';
  if (same) { historyClosing=true; window.history.back(); }
}
type PendingExit = { items: Entry[]; stack: Entry[]; proceed: () => void };
let pendingExit: PendingExit | null = null;
function cancelExit() { if (pendingExit) { pendingExit=null; notify(); } }
function confirmExit() {
  const request=pendingExit;
  if (!request) return;
  cancelExit();
  // Recheck the exact stack and current mutation state, not stale render values.
  if (request.stack.length!==entries.length || request.stack.some((item,i)=>entries[i]!==item) || request.items.some(item=>item.busy())) return;
  request.proceed();
}
function allowExit(items: Entry[], proceed?: () => void): boolean {
  if (pendingExit || items.some(item => item.busy())) return false;
  if (!items.some(item => item.dirty())) return true;
  if (proceed) { pendingExit={items:[...items],stack:[...entries],proceed}; notify(); }
  return false;
}
export const canLeaveWorkspace = (proceed?:()=>void) => allowExit(entries,proceed);
export function requestWorkspaceBack(): void {
  if (typeof CustomEvent !== 'undefined' && !document.dispatchEvent(new CustomEvent('cne:popup-back',{cancelable:true}))) return;
  const item = top();
  if (item && allowExit([item],()=>item.close())) item.close();
}

function openSection(title: string) {
  const current=top(), parent=navigationParent();
  if (!current || !parent || current.title()===title || parent.busy()) return;
  const action=parent.sections()?.find(s=>s.pageTitle===title);
  if (title!==parent.title() && (!action || action.disabled)) return;
  const parentIndex=entries.indexOf(parent);
  const existingIndex=entries.findIndex((entry,index)=>index>=parentIndex&&entry.title()===title);
  const remainingIndex=existingIndex>=0?existingIndex:parentIndex;
  const leaving=entries.slice(remainingIndex+1);
  const proceed=()=>{
    const nextAction=parent.sections()?.find(s=>s.pageTitle===title);
    if(parent.busy() || (title!==parent.title() && (!nextAction || nextAction.disabled)))return;
    if(leaving.length){lastOrigin={owner:entries[remainingIndex].id,scroll:leaving[0].scroll,opener:leaving[0].opener};leaving.slice().reverse().forEach(entry=>entry.close());}
    if(existingIndex<0)nextAction?.open();
  };
  if (allowExit(leaving.length?leaving:[parent],proceed)) proceed();
}

export function WorkspaceHost({ children }: { children: React.ReactNode }) {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const attach = useCallback((element: HTMLDivElement | null) => {
    if (host !== element) { host = element; notify(); }
  }, []);
  useLayoutEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (entries.some(item => item.busy() || item.dirty())) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, []);
  return <><div hidden={hasWorkspace()} className="cne-workspace-base" onClickCapture={rememberOrigin}>{children}</div><div ref={attach} className="cne-workspace-host" />{pendingExit&&<DetailDialog title="Unsaved changes" onClose={cancelExit}><p>Leaving this screen will discard unsaved changes.</p><div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={detailButton} onClick={cancelExit}>Continue editing</button><button type="button" className="min-h-11 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white" onClick={confirmExit}>Discard &amp; Leave</button></div></DetailDialog>}</>;
}

type Props = { title: string; onBack: () => void; busy?: boolean; dirty?: boolean; asPopup?: boolean; sections?: Section[]; children: React.ReactNode };
export function WorkspacePage(props: Props) {
  const latest = useRef(props); latest.current = props;
  const id = useRef(Symbol('workspace'));
  const heading = useRef<HTMLHeadingElement>(null);
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const asPopup = Boolean(props.asPopup);
  const target = host;
  const navSignature = props.sections?.map(item=>`${item.pageTitle}:${item.disabled}`).join("|");
  useLayoutEffect(() => { if (props.sections) notify(); }, [navSignature, props.busy]);
  useLayoutEffect(() => {
    if (asPopup || !target) return;
    const origin = lastOrigin?.owner === top()?.id ? lastOrigin : undefined;
    lastOrigin=undefined;
    const item: Entry = { id: id.current, title: () => latest.current.title, sections:()=>latest.current.sections, url:window.location.href,
      busy: () => Boolean(latest.current.busy), dirty: () => Boolean(latest.current.dirty), close: () => latest.current.onBack(),
      scroll: origin?.scroll ?? window.scrollY, opener: origin?.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null) };
    entries.push(item); if(entries.length===1) armWorkspaceHistory(); notify();
    return () => {
      const wasTop = top() === item;
      const index = entries.indexOf(item);
      if (index >= 0) entries.splice(index, 1);
      if(pendingExit?.stack.includes(item)) cancelExit();
      notify();
      const expected = top();
      if (wasTop) window.requestAnimationFrame(() => {
        if(!entries.length) releaseWorkspaceHistory();
        if (top() !== expected || item.url !== window.location.href || host?.querySelector?.('.cne-workspace-loading')) return;
        window.scrollTo({ top: item.scroll, behavior: 'instant' });
        if (item.opener?.isConnected && item.opener.getClientRects().length) item.opener.focus({ preventScroll: true });
      });
    };
  }, [asPopup, target]);
  const active = top()?.id === id.current;
  useLayoutEffect(() => {
    if (!active) return;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [active]);
  if (asPopup) return <>{props.children}</>;
  if (!target) return null;
  const parent = entries[entries.length - 2];
  const navigation = navigationParent();
  const sections = navigation?.sections();
  const compact = !!navigation && !!sections && (props.title===navigation.title() || sections.some(s=>s.pageTitle===props.title));
  return createPortal(<section hidden={!active} className="cne-workspace-page" aria-label={props.title} onClickCapture={rememberOrigin}>
    {compact?<h1 className="sr-only" ref={heading} tabIndex={-1}>{props.title}</h1>:<div className="cne-workspace-heading">
      <button type="button" onClick={requestWorkspaceBack} disabled={props.busy} className="cne-workspace-back"><ArrowLeft size={16} aria-hidden="true"/> Back{active && parent ? ` to ${parent.title()}` : ''}</button>
      <h1 ref={heading} tabIndex={-1}>{props.title}</h1>
      {props.busy && <span role="status" className="cne-workspace-busy">Operation in progress</span>}
    </div>}
    {active && navigation && sections && <div className="cne-workspace-nav-row"><nav aria-label="CNE activities" className="cne-workspace-tabs">
      {[{label:"Overview",pageTitle:navigation.title(),disabled:false},...sections].map(section=><button key={section.pageTitle} type="button" aria-current={props.title===section.pageTitle?"page":undefined} disabled={props.busy||navigation.busy()||section.disabled} onClick={()=>openSection(section.pageTitle)}>{section.label}</button>)}
    </nav>{compact&&<button type="button" onClick={requestWorkspaceBack} disabled={props.busy} className="cne-workspace-back cne-workspace-back-right" aria-label="Back to previous screen"><ArrowLeft size={16} aria-hidden="true"/> Back</button>}</div>}
    {compact&&props.busy&&<span role="status" className="sr-only">Operation in progress</span>}
    {props.children}
  </section>, target);
}

// Small confirmations originating in the hidden list retain their existing
// behaviour and appear above the workspace rather than behind the hidden list.
export function WorkspaceOverlay({ children }: { children: React.ReactNode }) {
  return typeof document === 'undefined' ? <>{children}</> : createPortal(children, document.body);
}

// Suspense fallback lives in the visible host, not inside the hidden parent list.
// It is present only while React cannot render the selected activity.
export function WorkspaceActivityLoading({title,onCancel,error=false}:{title:string;onCancel:()=>void;error?:boolean}) {
  const target=host;
  const content=<div className="cne-workspace-loading"><div role={error?'alert':'status'} className="cne-workspace-loading-message">{!error&&<span className="cne-workspace-loading-dot" aria-hidden="true"/>}<div>{error?`Unable to open ${title}.`:`Opening ${title}…`}{error&&<p className="text-xs">Return and try again. If the page module failed to download, reload the application.</p>}</div></div><button type="button" className="cne-workspace-back" onClick={onCancel}><ArrowLeft size={16} aria-hidden="true"/> Back</button></div>;
  return target?createPortal(content,target):content;
}
