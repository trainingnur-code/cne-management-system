import { SuggestionEntry } from './learning/SuggestionEntry';
import React, { useEffect, useState } from 'react';
import {
  Archive, Award, BarChart3, BookOpen, CalendarDays, ChevronDown, ChevronLeft,
  ChevronRight, ClipboardCheck, ClipboardList, FileSpreadsheet, FileText,
  GraduationCap, House, Images, MoreHorizontal,
  Activity, ShieldCheck
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SessionUser, ViewMode } from '../types';
import { prefetchRoute } from '../services/routePrefetch';

interface DesktopSidebarProps {
  user: SessionUser;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
}

type SidebarItem = { id: ViewMode; label: string; icon: LucideIcon };

const mainItems: SidebarItem[] = [
  { id: 'dashboard', label: 'Home', icon: House },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'cne-schedule', label: 'CNE Schedule', icon: ClipboardList },
  { id: 'my-cne-records', label: 'My Records', icon: Award },
  { id: 'quiz', label: 'Quiz & Clinical Learning', icon: ClipboardCheck }
];
const moreItems: SidebarItem[] = [
  { id: 'learning-resources', label: 'Learning Resources', icon: BookOpen },
  { id: 'gallery', label: 'Class Photos', icon: Images }
];
const reportItems: SidebarItem[] = [
  { id: 'admin-reports', label: 'Reports & Statistics', icon: BarChart3 },
  { id: 'admin-ward-level-cne-outcome', label: 'Ward-Level CNE Outcome', icon: FileSpreadsheet },
  { id: 'admin-deleted-cne-archive', label: 'Deleted CNE Archive', icon: Archive }
];
const adminItems: SidebarItem[] = [
  { id: 'admin-content', label: 'Admin Content', icon: FileText },
  { id: 'admin-roles', label: 'Roles & Permissions', icon: ShieldCheck },
  { id: 'admin-system-health', label: 'System Health', icon: Activity }
];
const preferenceKey = 'cne.desktopSidebar.collapsed.v1';

function readCollapsedPreference(): boolean {
  try {
    const saved = window.localStorage.getItem(preferenceKey);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    // Tablets and smaller desktops start compact, but can be expanded manually.
    return window.innerWidth < 1200;
  } catch {
    return typeof window !== 'undefined' && window.innerWidth < 1200;
  }
}

/** Desktop-only, sticky and width-aware navigation. One accordion group at a time.
 * Clicking a closed group while collapsed expands the sidebar so its links stay
 * keyboard- and touch-accessible; no offscreen or hover-only flyouts are required.
 */
export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  user, activeView, onSelectView
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPreference);
  const isAdmin = user.role === 'ADMIN';
  type GroupId = 'more' | 'reports' | 'admin';
  const [openGroup, setOpenGroup] = useState<GroupId | null>(null);
  const moreSelected = moreItems.some(item => item.id === activeView);
  const reportSelected = isAdmin && reportItems.some(item => item.id === activeView);
  const adminSelected = isAdmin && (adminItems.some(item => item.id === activeView) ||
    activeView === 'admin-areas' || activeView === 'admin-teaching-modes');

  const updateCollapsed = (value: boolean) => {
    setCollapsed(value);
    try { window.localStorage.setItem(preferenceKey, String(value)); } catch { /* storage unavailable */ }
  };
  const selectedGroup: GroupId | null = moreSelected ? 'more' : reportSelected ? 'reports' : adminSelected ? 'admin' : null;
  useEffect(() => { setOpenGroup(selectedGroup); }, [activeView, selectedGroup, user.employeeId, isAdmin]);

  const toggleCollapsed = () => {
    if (collapsed) setOpenGroup(selectedGroup);
    else setOpenGroup(null);
    updateCollapsed(!collapsed);
  };
  const choose = (id: ViewMode) => {
    if (mainItems.some(item => item.id === id)) setOpenGroup(null);
    onSelectView(id);
  };
  const renderItem = (item: SidebarItem, nested = false) => {
    const Icon = item.icon;
    const selected = activeView === item.id ||
      (item.id === 'admin-content' && (activeView === 'admin-areas' || activeView === 'admin-teaching-modes'));
    return (
      <button key={item.id} id={`sidebar-tab-${item.id}`} type="button"
        title={collapsed ? item.label : undefined}
        aria-label={item.label} aria-current={selected ? 'page' : undefined}
        onMouseEnter={() => prefetchRoute(item.id, isAdmin)}
        onFocus={() => prefetchRoute(item.id, isAdmin)}
        onClick={() => choose(item.id)}
        className={`cne-sidebar-link flex min-h-11 w-full items-center rounded-xl text-left transition-colors ${collapsed ? 'justify-center px-2' : `gap-3 px-3 ${nested ? 'pl-8' : ''}`} ${selected
          ? 'font-semibold'
          : 'font-medium'}`}>
        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        {!collapsed && <span className="min-w-0 text-[13px] leading-5">{item.label}</span>}
      </button>
    );
  };
  const renderGroup = (id: GroupId) => {
    if (id !== 'more' && !isAdmin) return null;
    const admin = id === 'admin';
    const reports = id === 'reports';
    const open = openGroup === id;
    const selected = selectedGroup === id;
    const GroupIcon = admin ? ShieldCheck : reports ? BarChart3 : MoreHorizontal;
    const groupName = admin ? 'Administration' : reports ? 'Reports & Analysis' : 'More';
    const children = admin ? adminItems : reports ? reportItems : moreItems;
    return (
      <div className="min-w-0">
        <button type="button" id={`sidebar-${id}-trigger`}
          aria-label={groupName} title={collapsed ? groupName : undefined}
          aria-expanded={!collapsed && open}
          data-admin={admin ? 'true' : 'false'} data-selected={selected ? 'true' : 'false'}
          aria-controls={`sidebar-${id}-items`}
          onClick={() => {
            if (collapsed) { updateCollapsed(false); setOpenGroup(id); }
            else setOpenGroup(value => value === id ? null : id);
          }}
          className={`cne-sidebar-group flex min-h-11 w-full items-center rounded-xl text-left transition-colors ${collapsed ? 'justify-center px-2' : 'gap-3 px-3'} ${selected ? 'font-semibold' : 'font-medium'}`}>
          <GroupIcon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          {!collapsed && <><span className="flex-1 text-[13px]">{groupName}</span><ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" /></>}
        </button>
        {!collapsed && open && (
          <div id={`sidebar-${id}-items`} className="mt-1 space-y-1" aria-label={`${groupName} pages`}>
            {children.map(item => renderItem(item, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside id="cne-desktop-sidebar" aria-label="Desktop application sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
      className={`cne-desktop-sidebar sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-r md:flex ${collapsed ? 'w-[68px]' : 'w-[224px]'}`}>
      <div className="cne-sidebar-brand flex min-h-[56px] items-center justify-center border-b px-2">
        <div role="img" aria-label="CNE Portal" title="CNE Portal"
          className="cne-sidebar-logo flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
          <GraduationCap className="h-6 w-6" aria-hidden="true" />
        </div>
      </div>
      <button id="cne-sidebar-toggle" type="button" aria-expanded={!collapsed}
        aria-controls="cne-sidebar-navigation" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggleCollapsed}
        className={`cne-sidebar-toggle mx-2 mt-2 flex min-h-10 items-center rounded-lg ${collapsed ? 'justify-center' : 'justify-end gap-2 px-2'}`}>
        {!collapsed && <span className="text-xs font-medium">Collapse</span>}
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
      <nav id="cne-sidebar-navigation" aria-label="Staff Navigation"
        className="cne-scroll-panel min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-2 py-2">
        {mainItems.map(item => renderItem(item))}
        {renderGroup('more')}
        {isAdmin && <div className="cne-sidebar-divider my-2 space-y-1 border-t pt-2">
          {renderGroup('reports')}
          {renderGroup('admin')}
        </div>}
      </nav>
      <div className="cne-sidebar-divider shrink-0 border-t px-2 py-2">
        <SuggestionEntry page={activeView} compact={collapsed} placement="sidebar"/>
        <div className={`cne-sidebar-profile mb-2 flex min-w-0 items-center rounded-xl py-2 ${collapsed ? 'justify-center px-1' : 'gap-2 px-2'}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-100 text-xs font-bold text-purple-800" aria-hidden="true">
            {(user.name || 'U').trim().slice(0, 1).toUpperCase()}
          </span>
          {!collapsed && <div className="min-w-0 flex-1">
            <div className="cne-sidebar-profile-name truncate text-xs font-semibold" title={user.name}>{user.name}</div>
            <div className="cne-sidebar-profile-meta truncate text-[11px]">{user.designation} · {user.role}</div><div className="cne-sidebar-profile-meta text-[10px]">Version 1.0.2</div>
          </div>}
        </div>
      </div>
    </aside>
  );
};
