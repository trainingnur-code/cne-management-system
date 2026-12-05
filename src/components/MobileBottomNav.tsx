import React, { useEffect, useRef, useState } from 'react';
import { Activity, Archive, Award, BarChart3, BookOpen, CalendarDays, ClipboardList, ClipboardCheck,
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
    { id: 'quiz' as ViewMode, label: 'Quiz', icon: ClipboardCheck }
  ];
  const extraGroups = [
    { label: '', items: [
      { id: 'my-cne-records' as ViewMode, label: 'My Records', icon: Award },
      { id: 'learning-resources' as ViewMode, label: 'Learning Resources', icon: BookOpen },
      { id: 'gallery' as ViewMode, label: 'Class Photos', icon: Images }
    ] },
    ...(isAdmin ? [
      { label: 'Reports & Analysis', items: [
        { id: 'admin-reports' as ViewMode, label: 'Reports & Statistics', icon: BarChart3 },
        { id: 'admin-cne-attendance-analysis' as ViewMode, label: 'CNE Attendance Analysis', icon: UsersRound },
        { id: 'admin-ward-level-cne-outcome' as ViewMode, label: 'Ward-Level CNE Outcome', icon: FileSpreadsheet },
        { id: 'admin-deleted-cne-archive' as ViewMode, label: 'Deleted CNE Archive', icon: Archive }
      ] },
      { label: 'Administration', items: [
        { id: 'admin-content' as ViewMode, label: 'Admin Content', icon: FileText },
        { id: 'admin-roles' as ViewMode, label: 'Roles & Permissions', icon: ShieldCheck },
        { id: 'admin-system-health' as ViewMode, label: 'System Health', icon: Activity }
      ] }
    ] : [])
  ];
  const extra = extraGroups.flatMap(group => group.items);
  const extraSelected = extra.some(item => item.id === activeView) ||
    (isAdmin && (activeView === 'admin-areas' || activeView === 'admin-teaching-modes'));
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
    const desktop = window.matchMedia('(min-width: 768px)');
    const onDesktop = () => { if (desktop.matches) setMoreOpen(false); };
    desktop.addEventListener('change', onDesktop);
    document.addEventListener('keydown', onEscape);
    document.addEventListener('pointerdown', onPointer);
    return () => { desktop.removeEventListener('change', onDesktop); window.cancelAnimationFrame(focusFrame); document.removeEventListener('keydown', onEscape); document.removeEventListener('pointerdown', onPointer); };
  }, [moreOpen]);
  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-30 bg-slate-900/30 md:hidden" aria-hidden="true" onClick={() => setMoreOpen(false)} />
      )}
      <div className="cne-mobile-nav fixed inset-x-0 bottom-0 z-40 md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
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
            className="cne-mobile-more mx-2 mb-2 max-h-[65dvh] overflow-y-auto overscroll-contain rounded-xl border p-2 shadow-xl">
            <div className="cne-mobile-more-heading flex items-center justify-between border-b px-3 py-1">
              <span className="text-sm font-bold">More pages</span>
              <button type="button" onClick={() => { setMoreOpen(false); triggerRef.current?.focus(); }}
                className="cne-mobile-nav-link inline-flex h-11 w-11 items-center justify-center rounded-lg" aria-label="Close more pages">
                <X className="h-4 w-4" />
              </button>
            </div>
            {extraGroups.map(group => (
              <div key={group.label || 'staff'} role="group" aria-label={group.label || 'Staff pages'} className="min-w-0">
                {group.label && <div role="presentation" className="cne-mobile-more-heading mt-2 border-t px-3 py-2 text-xs font-semibold">{group.label}</div>}
                {group.items.map(item => {
              const Icon = item.icon;
              const selected = activeView === item.id || (item.id === 'admin-content' && (activeView === 'admin-areas' || activeView === 'admin-teaching-modes'));
              return <button key={item.id} type="button" role="menuitem" aria-current={selected ? 'page' : undefined}
                onFocus={() => prefetchRoute(item.id, isAdmin)} onClick={() => goTo(item.id)}
                className="cne-mobile-nav-link flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium">
                <Icon className="h-5 w-5 shrink-0" /> {item.label}
              </button>;
                })}
              </div>
            ))}
          </div>
        )}
        <nav className="cne-mobile-nav-bar grid grid-cols-5 border-t px-1"
          aria-label="Mobile navigation">
          {primary.map(item => {
            const Icon = item.icon;
            const selected = activeView === item.id;
            return <button key={item.id} type="button" aria-label={item.id === 'quiz' ? 'Quiz & Clinical Learning' : item.label} aria-current={selected ? 'page' : undefined}
              onClick={() => goTo(item.id)} onFocus={() => prefetchRoute(item.id, isAdmin)}
              className="cne-mobile-nav-link flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2">
              <Icon className={`h-5 w-5 ${selected ? 'stroke-[2.5]' : ''}`} />
              <span className="truncate text-[11px] font-semibold">{item.label}</span>
            </button>;
          })}
          <button id="cne-mobile-more-trigger" ref={triggerRef} type="button" aria-haspopup="menu"
            aria-controls="cne-mobile-more-menu" aria-expanded={moreOpen}
            aria-current={extraSelected ? 'page' : undefined} onClick={() => setMoreOpen(value => !value)}
            className="cne-mobile-nav-link flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2">
            <Menu className="h-5 w-5" /><span className="text-[11px] font-semibold">More</span>
          </button>
        </nav>
      </div>
    </>
  );
};
