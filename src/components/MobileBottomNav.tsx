import React, { useEffect, useRef, useState } from 'react';
import { Archive, Award, BarChart3, BookOpen, CalendarDays, ClipboardList, ClipboardCheck,
  FileSpreadsheet, FileText, House, Images, Menu, ShieldCheck, UsersRound, X } from 'lucide-react';
import { SessionUser, ViewMode } from '../types';
import { prefetchRoute } from '../services/routePrefetch';

interface MobileBottomNavProps {
  user: SessionUser;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
}

/** Fixed five-item mobile navigation; less-used and admin pages are in More. */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ user, activeView, onSelectView }) => {
  const isAdmin = user.role === 'ADMIN';
  const [moreOpen, setMoreOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const primary = [
    { id: 'dashboard' as ViewMode, label: 'Home', icon: House },
    { id: 'calendar' as ViewMode, label: 'Calendar', icon: CalendarDays },
    { id: 'cne-schedule' as ViewMode, label: 'Schedule', icon: ClipboardList },
    { id: 'my-cne-records' as ViewMode, label: 'Records', icon: Award }
  ];
  const extra = [
    { id: 'learning-resources' as ViewMode, label: 'Learning Resources', icon: BookOpen },
    { id: 'quiz' as ViewMode, label: 'Quiz & Clinical Learning', icon: ClipboardCheck },
    { id: 'gallery' as ViewMode, label: 'Class Photos', icon: Images },
    ...(isAdmin ? [
      { id: 'admin-reports' as ViewMode, label: 'Reports & Statistics', icon: BarChart3 },
      { id: 'admin-cne-attendance-analysis' as ViewMode, label: 'CNE Attendance Analysis', icon: UsersRound },
      { id: 'admin-deleted-cne-archive' as ViewMode, label: 'Deleted CNE Archive', icon: Archive },
      { id: 'admin-content' as ViewMode, label: 'Admin Content', icon: FileText },
      { id: 'admin-roles' as ViewMode, label: 'Roles & Permissions', icon: ShieldCheck },
      { id: 'admin-ward-level-cne-outcome' as ViewMode, label: 'Ward-Level CNE Outcome', icon: FileSpreadsheet }
    ] : [])
  ];
  const extraSelected = extra.some(item => item.id === activeView) ||
    activeView === 'admin-areas' || activeView === 'admin-teaching-modes';
  const goTo = (view: ViewMode) => { setMoreOpen(false); onSelectView(view); };
  useEffect(() => { setMoreOpen(false); }, [activeView, user.employeeId]);
  useEffect(() => {
    if (!moreOpen) return;
    const focusFrame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMoreOpen(false); triggerRef.current?.focus(); }
    };
    const onPointer = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node) &&
          triggerRef.current && !triggerRef.current.contains(event.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('keydown', onEscape);
    document.addEventListener('pointerdown', onPointer);
    return () => { window.cancelAnimationFrame(focusFrame); document.removeEventListener('keydown', onEscape); document.removeEventListener('pointerdown', onPointer); };
  }, [moreOpen]);
  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-30 bg-slate-900/30 md:hidden" aria-hidden="true" onClick={() => setMoreOpen(false)} />
      )}
      <div className="fixed inset-x-0 bottom-0 z-40 bg-white md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        {moreOpen && (
          <div id="cne-mobile-more-menu" ref={panelRef} role="menu"
            aria-label="More CNE pages"
            onKeyDown={event => {
              const items = Array.from((event.currentTarget as HTMLDivElement).querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key) || !items.length) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
                (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
              items[next]?.focus();
            }}
            className="mx-2 mb-2 max-h-[65dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
              <span className="text-sm font-bold text-slate-900">More pages</span>
              <button type="button" onClick={() => { setMoreOpen(false); triggerRef.current?.focus(); }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-100" aria-label="Close more pages">
                <X className="h-4 w-4" />
              </button>
            </div>
            {extra.map(item => {
              const Icon = item.icon;
              const selected = activeView === item.id;
              return <button key={item.id} type="button" role="menuitem" aria-current={selected ? 'page' : undefined}
                onFocus={() => prefetchRoute(item.id, isAdmin)} onClick={() => goTo(item.id)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium ${selected
                  ? 'bg-teal-50 text-teal-900' : 'text-slate-700 hover:bg-slate-50'}`}>
                <Icon className="h-5 w-5 shrink-0" /> {item.label}
              </button>;
            })}
          </div>
        )}
        <nav className="grid grid-cols-5 border-t border-slate-200 bg-white/98 px-1 shadow-[0_-8px_24px_rgba(15,23,42,0.08)]"
          aria-label="Mobile navigation">
          {primary.map(item => {
            const Icon = item.icon;
            const selected = activeView === item.id;
            return <button key={item.id} type="button" aria-current={selected ? 'page' : undefined}
              onClick={() => goTo(item.id)} onFocus={() => prefetchRoute(item.id, isAdmin)}
              className={`flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 ${selected
                ? 'text-teal-800' : 'text-slate-500'}`}>
              <Icon className={`h-5 w-5 ${selected ? 'stroke-[2.5]' : ''}`} />
              <span className="truncate text-[11px] font-semibold">{item.label}</span>
            </button>;
          })}
          <button id="cne-mobile-more-trigger" ref={triggerRef} type="button" aria-haspopup="menu"
            aria-controls="cne-mobile-more-menu" aria-expanded={moreOpen}
            aria-current={extraSelected ? 'page' : undefined} onClick={() => setMoreOpen(value => !value)}
            className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 ${extraSelected || moreOpen
              ? 'text-teal-800' : 'text-slate-500'}`}>
            <Menu className="h-5 w-5" /><span className="text-[11px] font-semibold">More</span>
          </button>
        </nav>
      </div>
    </>
  );
};
