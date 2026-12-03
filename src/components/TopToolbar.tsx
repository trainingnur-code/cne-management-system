import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, Award, Calendar, Sparkles, Activity, ShieldCheck,
  BarChart3, FileText, BookOpen, Images, ChevronDown,
  FileSpreadsheet, ClipboardCheck, MoreHorizontal
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SessionUser, ViewMode } from '../types';
import { prefetchRoute } from '../services/routePrefetch';

interface TopToolbarProps {
  user: SessionUser | null;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  upcomingCount?: number;
}

type NavItem = { id: ViewMode; label: string; icon: LucideIcon; badge?: number };

/** One desktop navigation bar, with infrequent destinations in a genuine More menu.
 * Mobile navigation is handled by MobileBottomNav; route/role guards stay in App.
 */
export const TopToolbar: React.FC<TopToolbarProps> = ({ user, activeView, onSelectView, upcomingCount = 0 }) => {
  const isAdmin = user?.role === 'ADMIN';
  const staffTabs: NavItem[] = [
    { id: 'dashboard' as ViewMode, label: 'Home', icon: LayoutDashboard },
    { id: 'calendar' as ViewMode, label: 'Calendar', icon: Calendar },
    { id: 'cne-schedule' as ViewMode, label: 'CNE Schedule', icon: Sparkles, badge: upcomingCount > 0 ? upcomingCount : undefined },
    { id: 'my-cne-records' as ViewMode, label: 'My Records', icon: Award },
    { id: 'learning-resources' as ViewMode, label: 'Learning', icon: BookOpen },
    { id: 'quiz' as ViewMode, label: 'Quiz', icon: ClipboardCheck },
    { id: 'gallery' as ViewMode, label: 'Class Photos', icon: Images },
    ...(isAdmin ? [{ id: 'admin-reports' as ViewMode, label: 'Reports & Stats', icon: BarChart3 }] : [])
  ];
  // Control Center state & logic for Admins. All admin-only links retain role guards.
  const controlCenterItems: NavItem[] = [
    { id: 'admin-content' as ViewMode, label: 'Admin Content', icon: FileText },
    { id: 'admin-roles' as ViewMode, label: 'Roles & Permissions', icon: ShieldCheck },
    { id: 'admin-system-health' as ViewMode, label: 'System Health', icon: Activity },
    { id: 'admin-ward-level-cne-outcome' as ViewMode, label: 'Ward-Level CNE Outcome', icon: FileSpreadsheet }
  ];
  const primaryTabs = staffTabs.slice(0, 5);
  const moreTabs = staffTabs.slice(5);
  const isControlCenterActive = controlCenterItems.some(item => item.id === activeView) ||
    activeView === 'admin-areas' || activeView === 'admin-teaching-modes';
  const isMoreActive = moreTabs.some(item => item.id === activeView);
  const [openMenu, setOpenMenu] = useState<'more' | 'admin' | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const adminRef = useRef<HTMLDivElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const adminTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpenMenu(null); }, [activeView, user?.employeeId]);
  useEffect(() => {
    if (!openMenu) return;
    const activeRef = openMenu === 'more' ? moreRef : adminRef;
    const activeTrigger = openMenu === 'more' ? moreTrigger : adminTrigger;
    const dismiss = (event: MouseEvent) => {
      if (activeRef.current && !activeRef.current.contains(event.target as Node)) setOpenMenu(null);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpenMenu(null); activeTrigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', keyboard);
    };
  }, [openMenu]);

  const goTo = (id: ViewMode) => { setOpenMenu(null); onSelectView(id); };
  const renderTab = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = activeView === item.id;
    return (
      <button key={item.id} id={`top-tab-${item.id}`} type="button"
        onMouseEnter={() => prefetchRoute(item.id, isAdmin)}
        onFocus={() => prefetchRoute(item.id, isAdmin)}
        onClick={() => goTo(item.id)} aria-current={isActive ? 'page' : undefined}
        className={`cne-desktop-nav-item inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors ${isActive
          ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:bg-teal-50 hover:text-teal-800'}`}>
        <Icon className="h-4 w-4" />
        <span>{item.label}</span>
        {item.badge !== undefined && <span className="rounded-full bg-teal-100 px-1.5 text-[11px] font-bold text-teal-900">{item.badge}</span>}
      </button>
    );
  };
  const renderMenuItem = (item: NavItem) => {
    const Icon = item.icon;
    const selected = activeView === item.id;
    return (
      <button key={item.id} type="button" role="menuitem" aria-current={selected ? 'page' : undefined}
        onMouseEnter={() => prefetchRoute(item.id, isAdmin)} onFocus={() => prefetchRoute(item.id, isAdmin)}
        onClick={() => goTo(item.id)}
        className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium ${selected
          ? 'bg-teal-50 text-teal-900' : 'text-slate-700 hover:bg-slate-50'}`}>
        <Icon className="h-4 w-4 shrink-0" /><span>{item.label}</span>
      </button>
    );
  };
  const dropdownKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from((event.currentTarget as HTMLDivElement).querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !buttons.length) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
    buttons[index]?.focus();
  };
  const toggleMenu = (which: 'more' | 'admin') => {
    const opening = openMenu !== which;
    setOpenMenu(opening ? which : null);
    if (opening) window.requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>(`#${which === 'more' ? 'top-more-menu' : 'control-center-dropdown-menu'} [role="menuitem"]`)?.focus();
    });
  };
  return (
    <div id="cne-top-toolbar" className="sticky top-16 z-20 hidden border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur-md md:block">
      <div className="relative mx-auto flex max-w-[1720px] items-center justify-between gap-2 px-4 py-1.5 sm:px-6 lg:px-8">
        <nav className="flex min-w-0 flex-wrap items-center gap-1" aria-label="Staff Navigation">
          {primaryTabs.map(renderTab)}
          <div className="relative" ref={moreRef}>
            <button id="top-tab-more" type="button" ref={moreTrigger} aria-haspopup="menu"
              aria-controls="top-more-menu" aria-expanded={openMenu === 'more'}
              aria-current={isMoreActive ? 'page' : undefined} onClick={() => toggleMenu('more')}
              onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); toggleMenu('more'); } }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${isMoreActive
                ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-teal-50 hover:text-teal-800'}`}>
              <MoreHorizontal className="h-4 w-4" /> More <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {openMenu === 'more' && (
              <div id="top-more-menu" role="menu" onKeyDown={dropdownKeys}
                className="absolute left-0 top-full z-50 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {moreTabs.map(renderMenuItem)}
              </div>
            )}
          </div>
        </nav>
        {isAdmin && (
          <div className="relative shrink-0 border-l border-slate-200 pl-2" ref={adminRef}>
            <button id="top-tab-control-center" type="button" ref={adminTrigger} aria-haspopup="menu"
              aria-controls="control-center-dropdown-menu" aria-expanded={openMenu === 'admin'}
              aria-current={isControlCenterActive ? 'page' : undefined} onClick={() => toggleMenu('admin')}
              onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); toggleMenu('admin'); } }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${isControlCenterActive
                ? 'bg-purple-700 text-white' : 'text-purple-800 hover:bg-purple-50'}`}>
              <ShieldCheck className="h-4 w-4" /> Admin <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {openMenu === 'admin' && (
              <div id="control-center-dropdown-menu" role="menu" onKeyDown={dropdownKeys}
                className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {controlCenterItems.map(renderMenuItem)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
