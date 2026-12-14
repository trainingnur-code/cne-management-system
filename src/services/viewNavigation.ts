/** Public route names only. Never put staff, quizzes, or CNE records into URLs. */
import type { ViewMode } from '../types';

export const ADMIN_VIEWS: readonly ViewMode[] = [
  'admin-content', 'admin-roles', 'admin-reports', 'admin-areas',
  'admin-teaching-modes', 'admin-ward-level-cne-outcome', 'admin-deleted-cne-archive', 'admin-system-health'
];
const ROUTES: readonly ViewMode[] = [
  'dashboard', 'calendar', 'cne-schedule', 'my-cne-records',
  'learning-resources', 'quiz', 'gallery', ...ADMIN_VIEWS
];

export function readViewFromUrl(): ViewMode {
  if (typeof window === 'undefined') return 'dashboard';
  let candidate = '';
  try { candidate = decodeURIComponent(window.location.hash.slice(1).replace(/^\//, '').split(/[?&]/)[0]); }
  catch { return 'dashboard'; }
  // Old attendance-analysis bookmarks now open the existing admin report page.
  if (candidate === 'admin-cne-attendance-analysis') return 'admin-reports';
  return candidate === 'home' ? 'dashboard' : ROUTES.includes(candidate as ViewMode) ? candidate as ViewMode : 'dashboard';
}

/** Uses history state for Back/Forward; preserves postTest query and other safe URL parameters. */
export function writeViewToUrl(view: ViewMode, replace = false): void {
  if (typeof window === 'undefined') return;
  const normalized = view === 'home' ? 'dashboard' : view;
  const nextHash = normalized === 'dashboard' ? '' : `#/${normalized}`;
  if (window.location.hash === nextHash) return;
  const next = window.location.pathname + window.location.search + nextHash;
  const state = {...window.history.state};
  delete state.cneWorkspaceOpen;
  delete state.cnePopupOpen;
  if (replace || window.history.state?.cneWorkspaceOpen || window.history.state?.cnePopupOpen) window.history.replaceState(state, '', next);
  else window.history.pushState(state, '', next);
}
