import './components/common/popup-reliability.css';
import { handlePopupHistoryBack, requestPopupBack } from './components/common/useAccessibleDialog';
import { RenderRecoveryBoundary } from './components/common/RenderRecoveryBoundary';
import { clearQuizDiagnostics } from './services/quizDiagnostics';
import { WorkspaceHost, canLeaveWorkspace, hasWorkspace, requestWorkspaceBack, handleWorkspaceHistoryBack } from './components/common/WorkspacePage';
import React, { lazy, Suspense, useState, useEffect } from 'react';
import { LoaderCircle } from 'lucide-react';
import { ViewMode, SessionUser } from './types';
import { ApiService, CNE_SESSION_STORAGE_KEY, CNE_SESSION_CHANGED_EVENT } from './services/api';
import { ToastProvider, useToast } from './components/Toast';
import { Navbar } from './components/Navbar';
import { DesktopSidebar } from './components/DesktopSidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { CneHomePage } from './components/CneHomePage';
import { scheduleIdlePrefetch } from './services/routePrefetch';
import { ADMIN_VIEWS, readViewFromUrl, writeViewToUrl } from './services/viewNavigation';
import type { CalendarViewState } from './components/CNECalendar';

const SuggestionDialog = lazy(() => import('./components/learning/LearningFeedback').then(m=>({default:m.SuggestionDialog})));
const LoginModal = lazy(() => import('./components/LoginModal').then((m) => ({ default: m.LoginModal })));
const ChangePasswordModal = lazy(() => import('./components/ChangePasswordModal').then((m) => ({ default: m.ChangePasswordModal })));
const ForgotPasswordModal = lazy(() => import('./components/ForgotPasswordModal').then((m) => ({ default: m.ForgotPasswordModal })));
const CNEPostTestModal = lazy(() => import('./components/cne/CNEPostTestModal').then((m) => ({ default: m.CNEPostTestModal })));
const MyCNERecords = lazy(() => import('./components/MyCNERecords').then((m) => ({ default: m.MyCNERecords })));
const CNECalendar = lazy(() => import('./components/CNECalendar').then((m) => ({ default: m.CNECalendar })));
const CNESchedule = lazy(() => import('./components/CNESchedule').then((m) => ({ default: m.CNESchedule })));
const LearningResourcesPage = lazy(() => import('./components/cne/LearningResourcesPage').then((m) => ({ default: m.LearningResourcesPage })));
const Gallery = lazy(() => import('./components/Gallery').then((m) => ({ default: m.Gallery })));
const QuizPage = lazy(() => import('./components/QuizPage').then((m) => ({ default: m.QuizPage })));
const AdminRoles = lazy(() => import('./components/AdminRoles').then((m) => ({ default: m.AdminRoles })));
const AdminReports = lazy(() => import('./components/AdminReports').then((m) => ({ default: m.AdminReports })));
const AdminSystemHealth = lazy(() => import('./components/AdminSystemHealth').then(m => ({default:m.AdminSystemHealth})));
const AdminDeletedCNEArchive = lazy(() => import('./components/AdminDeletedCNEArchive').then((m) => ({ default: m.AdminDeletedCNEArchive })));
const AdminContent = lazy(() => import('./components/AdminContent').then((m) => ({ default: m.AdminContent })));
const AdminWardLevelCneOutcome = lazy(() => import('./components/AdminWardLevelCneOutcome').then((m) => ({ default: m.AdminWardLevelCneOutcome })));

const PageLoadingFallback: React.FC = () => (
  <div role="status" aria-live="polite" className="flex min-h-[220px] items-center justify-center gap-2 text-sm font-medium text-slate-600">
    <LoaderCircle className="h-5 w-5 animate-spin text-teal-700" aria-hidden="true" />
    Loading page…
  </div>
);

const AppContent: React.FC = () => {
  const [user, setUser] = useState<SessionUser | null>(() => ApiService.getSessionUser());
  const [suggestionPage,setSuggestionPage]=useState<string|null>(null);
  useEffect(()=>{setSuggestionPage(null);if(!user?.employeeId)return;const open=(e:Event)=>{if(ApiService.getSessionUser()?.employeeId===user.employeeId)setSuggestionPage(String((e as CustomEvent).detail||'dashboard'));};window.addEventListener('cne:open-suggestion',open);return()=>window.removeEventListener('cne:open-suggestion',open);},[user?.employeeId]);
  const [activeView, setActiveView] = useState<ViewMode>(readViewFromUrl);
  const [calendarReturnState, setCalendarReturnState] = useState<CalendarViewState | null>(null);
  const [requestedFullCneId, setRequestedFullCneId] = useState<string | null>(null);

  // Root-level QR Post-Test Deep-Link State
  const [rootQrToken, setRootQrToken] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('postTest');
      return token && token.trim() ? token.trim() : null;
    } catch (e) {
      return null;
    }
  });

  // Modals state
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  // A guest's requested page is resumed only after a successful login.
  const [pendingGuestView, setPendingGuestView] = useState<ViewMode | null>(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);

  const { success, info } = useToast();

  useEffect(() => {
    return scheduleIdlePrefetch(Boolean(user && user.employeeId));
  }, [user?.employeeId]);

  // Synchronize storage changes, explicit logout and server rejection without network polling.
  useEffect(() => {
    const applySession = () => {
      const next = ApiService.getSessionUser();
      if (next?.token === user?.token) return;
      clearQuizDiagnostics();
      ApiService.clearSessionMemory();
      setUser(next);
      setIsLoginOpen(false);
      setIsChangePasswordOpen(false);
      setIsForgotPasswordOpen(false);
      setPendingGuestView(null);
      setActiveView('dashboard');
      writeViewToUrl('dashboard', true);
      setRequestedFullCneId(null);
      setCalendarReturnState(null);
      if (!next && user) info('Your session has ended. Please log in again.', 'Session Ended');
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === CNE_SESSION_STORAGE_KEY || event.key === null) applySession();
    };
    const checkExpiry = () => { if (user && !ApiService.getSessionUser()) applySession(); };
    // Existing local expiry check; no calls to Apps Script.
    const interval = user ? window.setInterval(checkExpiry, 60 * 1000) : undefined;
    window.addEventListener('storage', onStorage);
    window.addEventListener(CNE_SESSION_CHANGED_EVENT, applySession);
    window.addEventListener('focus', checkExpiry);
    return () => {
      if (interval !== undefined) window.clearInterval(interval);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CNE_SESSION_CHANGED_EVENT, applySession);
      window.removeEventListener('focus', checkExpiry);
    };
  }, [user?.employeeId, user?.token, info]);


  // Restore public route names across refresh and browser Back/Forward. QR tokens
  // remain in the query string and are not touched by route navigation.
  useEffect(() => {
    const handleLocationChange = (event: Event) => {
      if (event.type === 'popstate' && (handlePopupHistoryBack() || handleWorkspaceHistoryBack())) return;
      const next = readViewFromUrl();
      if (hasWorkspace() && next === activeView) return;
      if (hasWorkspace() && rootQrToken) { writeViewToUrl(activeView, true); return; }
      const applyLocation = () => {
      if (ADMIN_VIEWS.includes(next) && user?.employeeId && user.role !== 'ADMIN') {
        info('This section requires administrator access.', 'Access Restricted');
        writeViewToUrl('dashboard', true);
        setActiveView('dashboard');
        return;
      }
      setRequestedFullCneId(null);
      setActiveView(next);
      if (!user?.employeeId && next !== 'dashboard' && !rootQrToken) {
        setPendingGuestView(next);
        setIsLoginOpen(true);
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
      };
      if(hasWorkspace() && !canLeaveWorkspace(()=>{writeViewToUrl(next,true);applyLocation();})) {writeViewToUrl(activeView,true);return;}
      applyLocation();
    };
    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, [user?.employeeId, user?.role, rootQrToken, info, activeView]);

  // Deep links into staff pages require login; public QR post-tests are allowed.
  useEffect(() => {
    if (!user?.employeeId && activeView !== 'dashboard' && !rootQrToken) {
      setPendingGuestView(activeView);
      setIsLoginOpen(true);
    }
  }, []);

  // Reject a directly pasted admin URL if the restored session is non-admin.
  useEffect(() => {
    if (user?.employeeId && user.role !== 'ADMIN' && ADMIN_VIEWS.includes(activeView)) {
      setActiveView('dashboard');
      writeViewToUrl('dashboard', true);
      info('This page requires administrator access.', 'Access Restricted');
    }
  }, [user?.employeeId, user?.role]);

  const handleCloseRootQrPostTest = () => {
    setRootQrToken(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('postTest')) {
        url.searchParams.delete('postTest');
        const newSearch = url.searchParams.toString();
        const newUrl = url.pathname + (newSearch ? `?${newSearch}` : '') + url.hash;
        window.history.replaceState({}, document.title, newUrl);
      }
    } catch (e) {}
  };

  const handleLoginSuccess = (loggedInUser: SessionUser) => {
    setUser(loggedInUser);
    setIsLoginOpen(false);
    // Resume any authenticated staff page, but never grant unauthorized admin pages.
    if (pendingGuestView) {
      const permitted = !ADMIN_VIEWS.includes(pendingGuestView) || loggedInUser.role === 'ADMIN';
      const destination = permitted ? pendingGuestView : 'dashboard';
      setActiveView(destination);
      writeViewToUrl(destination, true);
      setRequestedFullCneId(null);
      setCalendarReturnState(null);
      if (!permitted) info('Administrator access is required for that page.', 'Access Restricted');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setPendingGuestView(null);
    success(`Welcome, ${loggedInUser.name}`, 'Authentication Successful');
  };

  const handleLogout = () => {
    const proceed = () => {
    clearQuizDiagnostics();
    void ApiService.signOut().then(result => {
      if (!result.success && !ApiService.getSessionUser()) info('Local sign-out completed. Server invalidation was not confirmed; use emergency logout if needed.', 'Session Security');
    }).catch(() => {
      if (!ApiService.getSessionUser()) info('Local sign-out completed. Server invalidation was not confirmed.', 'Session Security');
    });
    setUser(null);
    setIsLoginOpen(false);
    setPendingGuestView(null);
    setActiveView('dashboard');
    writeViewToUrl('dashboard', true);
    setRequestedFullCneId(null);
    setCalendarReturnState(null);
    info('You have been signed out.', 'Session Ended');
    };
    if (!hasWorkspace() || canLeaveWorkspace(proceed)) proceed();
  };

  const handleNavigate = (view: ViewMode) => {
    const destination = view === 'home' ? 'dashboard' : view;
    if (hasWorkspace() && rootQrToken) { info('Return from the Post-Test before navigating.', 'Post-Test'); return; }
    if (requestPopupBack()) return;
    if (hasWorkspace() && destination === activeView) { requestWorkspaceBack(); return; }
    const proceed = () => {
    if (!user?.employeeId && destination !== 'dashboard') {
      // Every staff-only Quick Link, not just Calendar and Schedule, can be resumed.
      setPendingGuestView(destination);
      info(destination === 'calendar'
        ? 'Please log in with your Employee ID to view the full CNE Calendar and session details.'
        : destination === 'cne-schedule'
        ? 'Please log in with your Employee ID to view the complete CNE Schedule and session details.'
        : 'Please log in with your Employee ID to access this section.', 'Login Required');
      setIsLoginOpen(true);
      return;
    }
    if (ADMIN_VIEWS.includes(destination) && user?.role !== 'ADMIN') {
      info('Only the administrator can access this section.', 'Access Restricted');
      return;
    }
    setPendingGuestView(null);
    setRequestedFullCneId(null);
    setCalendarReturnState(null);
    setActiveView(destination);
    writeViewToUrl(destination);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    if (!hasWorkspace() || canLeaveWorkspace(proceed)) proceed();
  };
  const openFullCneDetailsFromCalendar = (cneId: string, context: CalendarViewState) => {
    const proceed = () => {
    if (!user?.employeeId) return;
    setCalendarReturnState(context);
    setRequestedFullCneId(cneId);
    setActiveView('cne-schedule');
    writeViewToUrl('cne-schedule');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    if (!hasWorkspace() || canLeaveWorkspace(proceed)) proceed();
  };

  const backToCalendar = () => {
    setRequestedFullCneId(null);
    setActiveView('calendar');
    writeViewToUrl('calendar', true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="cne-app-shell flex min-h-screen bg-slate-100 font-sans text-slate-900 antialiased selection:bg-teal-200 selection:text-teal-950">
      {/* Desktop navigation consumes its own width; the workspace fills the rest. */}
      {user?.employeeId && (
        <DesktopSidebar
          user={user}
          activeView={activeView}
          onSelectView={handleNavigate}
        />
      )}
      <div className="cne-app-workspace flex min-h-screen min-w-0 flex-1 flex-col">
        <Navbar
          user={user}
          activeView={activeView}
          onOpenLogin={() => setIsLoginOpen(true)}
          onChangePasswordClick={() => setIsChangePasswordOpen(true)}
          onLogout={handleLogout}
        />
        {!ApiService.getAppsScriptUrl()&&user?.employeeId&&activeView!=='dashboard'&&<div role="alert" className="mx-3 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{(import.meta as any).env?.DEV===true?'Development demonstration — backend is not configured.':'CNE backend URL is missing or invalid. Contact the administrator.'}</div>}
        <div className="flex-1 w-full min-w-0 px-3 sm:px-4 lg:px-5 2xl:px-6 pt-3 sm:pt-4 pb-24 md:pb-7">
        {/* Main Content Area */}
        <main className="cne-main-content w-full min-w-0" data-cne-view={user?.employeeId ? activeView : 'dashboard'}>
          <WorkspaceHost><RenderRecoveryBoundary key={activeView+':'+(user?.employeeId||'guest')} scope={activeView==='quiz'?'quiz-render':'app-render'}><Suspense fallback={<PageLoadingFallback />}>
          {(!user || !user.employeeId || activeView === 'dashboard') && (
            <CneHomePage
              user={user}
              onNavigate={handleNavigate}
            />
          )}

          {user && user.employeeId && activeView === 'my-cne-records' && (
            <MyCNERecords user={user} />
          )}

          {user && user.employeeId && activeView === 'calendar' && (
            <CNECalendar user={user} initialViewState={calendarReturnState}
              onViewFullCneDetails={openFullCneDetailsFromCalendar} />
          )}

          {user && user.employeeId && activeView === 'cne-schedule' && (
            <CNESchedule user={user} initialCneId={requestedFullCneId}
              onBackToCalendar={calendarReturnState && requestedFullCneId ? backToCalendar : undefined} />
          )}

          {user && user.employeeId && activeView === 'learning-resources' && (
            <LearningResourcesPage user={user} />
          )}

          {user && user.employeeId && activeView === 'gallery' && <Gallery user={user} />}

          {user && user.employeeId && activeView === 'quiz' && <QuizPage user={user} />}

          {/* Admin Protected Views */}
          {activeView === 'admin-areas' && user?.role === 'ADMIN' && (
            <AdminContent user={user} defaultTab="wards" />
          )}

          {activeView === 'admin-teaching-modes' && user?.role === 'ADMIN' && (
            <AdminContent user={user} defaultTab="teaching" />
          )}

          {activeView === 'admin-roles' && user?.role === 'ADMIN' && (
            <AdminRoles user={user} />
          )}

          {activeView === 'admin-content' && user?.role === 'ADMIN' && (
            <AdminContent user={user} />
          )}

          {activeView === 'admin-reports' && user?.role === 'ADMIN' && (
            <AdminReports user={user} />
          )}

          {activeView === 'admin-system-health' && user?.role === 'ADMIN' && <AdminSystemHealth user={user} />}

          {activeView === 'admin-deleted-cne-archive' && user?.role === 'ADMIN' && (
            <AdminDeletedCNEArchive user={user} />
          )}

          {activeView === 'admin-ward-level-cne-outcome' && user?.role === 'ADMIN' && (
            <AdminWardLevelCneOutcome user={user} />
          )}
          </Suspense></RenderRecoveryBoundary></WorkspaceHost>
        </main>
      </div>

      {/* Four primary destinations + More on phones; desktop uses a collapsible sidebar. */}
      {user?.employeeId && (
        <MobileBottomNav user={user} activeView={activeView} onSelectView={handleNavigate} />
      )}

      {user?.employeeId&&suggestionPage!==null&&<Suspense fallback={<PageLoadingFallback/>}><SuggestionDialog key={user.employeeId} page={suggestionPage} close={()=>setSuggestionPage(null)}/></Suspense>}
      {/* Footer */}
      <footer className="cne-app-footer hidden border-t py-2.5 text-center text-xs mt-auto md:block">
        <div className="w-full px-3 sm:px-4 lg:px-5 2xl:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>© 2026 Nursing Informatics | Nursing Services | AIIMS Rishikesh</span>
          
        </div>
      </footer>

      </div>{/* End fluid workspace */}

      {/* Global Modals */}
      <Suspense fallback={null}>
      {isLoginOpen && (
        <LoginModal
          isOpen={isLoginOpen}
          onClose={() => {
            setIsLoginOpen(false);
            setPendingGuestView(null);
            // Canceling a protected deep link must not leave a hidden route
            // that unexpectedly becomes visible on the next ordinary login.
            if (!user?.employeeId && activeView !== 'dashboard') {
              setActiveView('dashboard');
              writeViewToUrl('dashboard', true);
            }
          }}
          onLoginSuccess={handleLoginSuccess}
          onOpenForgotPassword={() => {
            setIsLoginOpen(false);
            setIsForgotPasswordOpen(true);
          }}
        />
      )}

      {isChangePasswordOpen && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          forced={false}
          onClose={() => setIsChangePasswordOpen(false)}
          user={user}
          onPasswordChanged={(updatedUser) => {
            if (updatedUser) {
              setUser(updatedUser);
            } else {
              const stored = ApiService.getSessionUser();
              if (stored) {
                setUser(stored);
              }
            }
            setIsChangePasswordOpen(false);
          }}
        />
      )}

      {isForgotPasswordOpen && (
        <ForgotPasswordModal
          isOpen={isForgotPasswordOpen}
          onClose={() => {
            setIsForgotPasswordOpen(false);
            setPendingGuestView(null);
            if (!user?.employeeId && activeView !== 'dashboard') {
              setActiveView('dashboard');
              writeViewToUrl('dashboard', true);
            }
          }}
          onBackToLogin={() => {
            setIsForgotPasswordOpen(false);
            setIsLoginOpen(true);
          }}
        />
      )}

      {/* Root-Level QR Post-Test Deep-Link Modal */}
      {rootQrToken && (
        <CNEPostTestModal
          qrToken={rootQrToken}
          user={user}
          onClose={handleCloseRootQrPostTest}
        />
      )}
      </Suspense>
    </div>
  );
};

export default function App() {
  return (
    <RenderRecoveryBoundary scope="app-render"><ToastProvider>
      <AppContent />
    </ToastProvider></RenderRecoveryBoundary>
  );
}
