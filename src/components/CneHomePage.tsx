import type { HomeDashboardData } from '../types';
import {LegacyPopup} from './common/LegacyPopup';
import { CneButton } from './common/CneUi';
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  X
} from 'lucide-react';
import {
  CNERecord,
  GalleryItem,
  CoordinatorDeskInfo,
  NewsEventItem,
  ProgramImpactStats,
  QuickLinkItem,
  SessionUser,
  ViewMode
} from '../types';
import { ApiService } from '../services/api';
import { responseRetrievedAt } from '../services/memoryCache';
import {
  INITIAL_CHAIRPERSON_MESSAGE,
  INITIAL_COORDINATOR_DESK,
  INITIAL_NEWS_EVENTS,
  INITIAL_QUICK_LINKS,
} from '../services/initialData';
import { formatCneDateTimeDisplay, formatCneDateDisplay, getCneParticipatingWards, parseToIsoDateString, getIndiaTodayIsoDate, getSafeExternalUrl } from '../utils';
import { useToast } from './Toast';

// Critical Above-the-fold Widgets (Immediately Available)
import { UpcomingClassesWidget } from './home/UpcomingClassesWidget';
import { InstitutionalImpactWidget } from './home/InstitutionalImpactWidget';
import { NewsCircularsWidget } from './home/NewsCircularsWidget';
import { ClassMomentsWidget } from './home/ClassMomentsWidget';
import { QuickLinksWidget } from './home/QuickLinksWidget';
import { CnoLeadershipCard } from './home/CnoLeadershipCard';

// Below-the-fold Informational Widgets (Loaded on Demand)
const CertificationWorkflowWidget = lazy(() =>
  import('./home/CertificationWorkflowWidget').then((m) => ({ default: m.CertificationWorkflowWidget }))
);
const CoordinatorDeskCard = lazy(() =>
  import('./home/CoordinatorDeskCard').then((m) => ({ default: m.CoordinatorDeskCard }))
);

interface CneHomePageProps {
  user: SessionUser | null;
  onNavigate: (view: ViewMode) => void;
}

/** Small ward preview in the home popup; the full CNE details view lists every ward. */
const CompactHomeWards: React.FC<{ cne: CNERecord }> = ({ cne }) => {
  const [expanded, setExpanded] = useState(false);
  const wards = getCneParticipatingWards(cne);
  if (wards.length <= 1) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
      <span className="font-semibold text-slate-600">Participating wards ({wards.length})</span>
      <div className={`mt-1.5 flex flex-wrap gap-1 ${expanded ? 'max-h-28 overflow-y-auto' : ''}`}>
        {(expanded ? wards : wards.slice(0, 4)).map((ward, idx) => <span key={`${ward}-${idx}`} className="rounded bg-teal-50 px-2 py-1 text-teal-800">{ward}</span>)}
      </div>
      {wards.length > 4 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)} className="mt-1.5 font-semibold text-teal-700 underline">{expanded ? 'Show fewer wards' : `View all ${wards.length} wards`}</button>}
    </div>
  );
};

export const CneHomePage: React.FC<CneHomePageProps> = ({
  user,
  onNavigate
}) => {
  // Home uses the lightweight dashboard bootstrap; when a fresh authorized Schedule
  // response is already cached, its today's-CNE records can be reused.
  const [upcomingClasses, setUpcomingClasses] = useState<CNERecord[]>(() => ApiService.getCachedHomeDashboard()?.upcomingClasses || []);
  const [newsEvents, setNewsEvents] = useState<NewsEventItem[]>(() => ApiService.getCachedData<NewsEventItem[]>('getNewsEvents') || INITIAL_NEWS_EVENTS);
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>(() => ApiService.getCachedData<GalleryItem[]>('getGallery') || []);
  const [galleryLoading, setGalleryLoading] = useState(true);
  const [galleryLoadFailed, setGalleryLoadFailed] = useState(false);
  const [quickLinks, setQuickLinks] = useState<QuickLinkItem[]>(() => ApiService.getCachedData<QuickLinkItem[]>('getQuickLinks') || INITIAL_QUICK_LINKS);
  const [coordinatorDesk, setCoordinatorDesk] = useState<CoordinatorDeskInfo>(() => ApiService.getCachedData<CoordinatorDeskInfo>('getCoordinatorDesk') || INITIAL_COORDINATOR_DESK);
  const [chairpersonPhotoUrl, setChairpersonPhotoUrl] = useState('');
  const [impactStats, setImpactStats] = useState<ProgramImpactStats | null>(() => ApiService.getCachedHomeDashboard()?.impactStats || null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [homeStatus,setHomeStatus]=useState<'loading'|'ready'|'cached'|'error'>(()=>ApiService.getCachedHomeDashboard()?'cached':'loading');
  const [homeError,setHomeError]=useState('');
  const [homeRetrievedAt,setHomeRetrievedAt]=useState<number|null>(null);
  const [retry,setRetry]=useState(0);
  const homeValid=useRef<{session:string;day:string;data:HomeDashboardData}|null>(null);
  const lastRetry=useRef(0);
  const [galleryStale,setGalleryStale]=useState(false);
  const cnoMessage = {
    ...INITIAL_CHAIRPERSON_MESSAGE,
    photoUrl: chairpersonPhotoUrl
  };
  
  const [classesLoading, setClassesLoading] = useState(() => !ApiService.getCachedHomeDashboard());
  const homeRequestRef = useRef(0);
  const sessionKey = `${user?.employeeId || ''}:${user?.role || ''}:${user?.token || ''}`;
  const { error: showErrorToast } = useToast();

  // Modals state
  const [selectedNews, setSelectedNews] = useState<NewsEventItem | null>(null);
  const [selectedQuickLink, setSelectedQuickLink] = useState<QuickLinkItem | null>(null);
  const [selectedClass, setSelectedClass] = useState<CNERecord | null>(null);

  useEffect(() => {
    const requestId = ++homeRequestRef.current;
    let active = true;
    const isCurrent = () => active && requestId === homeRequestRef.current;

    // Clear modal state immediately so an account switch cannot retain details
    // opened under the previous session.
    setSelectedNews(null);
    setSelectedQuickLink(null);
    setSelectedClass(null);

    const day=getIndiaTodayIsoDate();
    const forceFresh=lastRetry.current!==retry;lastRetry.current=retry;
    const cachedHome = ApiService.getCachedHomeDashboard() || (homeValid.current?.session===sessionKey&&homeValid.current.day===day?homeValid.current.data:null);
    setHomeStatus(cachedHome?'cached':'loading');
    setHomeError('');
    const cachedImpact = cachedHome?.impactStats;
    // Never keep the previous employee's impact or CNE preview after a session change.
    setUpcomingClasses(cachedHome?.upcomingClasses || []);
    setImpactStats(cachedImpact || null);
    if (cachedHome) {
      setNewsEvents(cachedHome.newsEvents || INITIAL_NEWS_EVENTS);
      setQuickLinks(cachedHome.quickLinks || INITIAL_QUICK_LINKS);
      setCoordinatorDesk(cachedHome.coordinatorDesk || INITIAL_COORDINATOR_DESK);
    }
    setImpactLoading(!cachedImpact);
    setImpactError(null);
    setChairpersonPhotoUrl('');
    setClassesLoading(!cachedHome);

    // Load the Chairperson photo independently because Drive/remote image access can
    // occasionally be slow. A photo delay must never block Schedule/Impact/CMS data.
    // The public gallery is loaded independently; a slow Drive request must
    // never delay today's CNE, news or other homepage content.
    setGalleryLoading(true);
    setGalleryLoadFailed(false);
    setGalleryStale(false);
    ApiService.getGallery()
      .then((res) => {
        if (!isCurrent()) return;
        if (res.success && Array.isArray(res.data)) {
          setGalleryItems(res.data);
          setGalleryStale(res.message==='Loaded from local cache');
        } else {
          setGalleryLoadFailed(true);
        }
      })
      .catch((err) => {
        if (!isCurrent()) return;
        console.warn('[Home Data] Gallery preview error:', err);
        setGalleryLoadFailed(true);
      })
      .finally(() => {
        if (isCurrent()) setGalleryLoading(false);
      });

    ApiService.getChairpersonPhoto()
      .then((res) => {
        if (!isCurrent()) return;
        setChairpersonPhotoUrl(res.success && res.data?.photoUrl ? res.data.photoUrl : '');
      })
      .catch((err) => {
        if (!isCurrent()) return;
        console.warn('[Home Data] Chairperson photo error:', err);
        setChairpersonPhotoUrl('');
      });

    // One optimized bootstrap request supplies the lightweight homepage datasets.
    // The backend applies session-aware impact scoping and reuses one CNE Schedule
    // snapshot for both upcoming classes and Program Impact.
    const requestHome=ApiService.getHomeDashboard(forceFresh);
    requestHome
      .then((res) => {
        if (!isCurrent()) return;
        if (res.success && res.data) {
          homeValid.current={session:sessionKey,day,data:res.data};
          setHomeStatus('ready');setHomeRetrievedAt(responseRetrievedAt(res));
          setUpcomingClasses(res.data.upcomingClasses || []);
          setNewsEvents(res.data.newsEvents || INITIAL_NEWS_EVENTS);
          setQuickLinks(res.data.quickLinks || INITIAL_QUICK_LINKS);
          setCoordinatorDesk(res.data.coordinatorDesk || INITIAL_COORDINATOR_DESK);
          setImpactStats(res.data.impactStats || cachedImpact || null);
          setImpactError(res.data.impactStats?null:'Impact metrics unavailable.');
        } else {
          setHomeStatus(cachedHome?'cached':'error');setHomeError(res.message || 'Unable to retrieve Home data.');
          if (!cachedImpact) setImpactError(res.message || 'Unable to load impact metrics');
        }
      })
      .catch((err) => {
        if (!isCurrent()) return;
        console.warn('[Home Data] Dashboard bootstrap error:', err);
        setHomeStatus(cachedHome?'cached':'error');setHomeError('Unable to retrieve Home data.');
        if (!cachedImpact) setImpactError('Unable to load impact metrics');
      })
      .finally(() => {
        if (!isCurrent()) return;
        setClassesLoading(false);
        setImpactLoading(false);
      });

    return () => {
      active = false;
      homeRequestRef.current += 1;
    };
  }, [sessionKey,retry]);

  const handleQuickLinkClick = (item: QuickLinkItem) => {
    if (!item) return;
    if (item.actionType === 'navigate' && item.target) {
      onNavigate(item.target as ViewMode);
    } else if (item.actionType === 'modal' || item.modalContent) {
      setSelectedQuickLink(item);
    } else {
      const rawTarget = item.target || (item as any).url;
      if (rawTarget) {
        const safeUrl = getSafeExternalUrl(rawTarget);
        if (safeUrl) {
          window.open(safeUrl, '_blank', 'noopener,noreferrer');
        } else {
          showErrorToast(
            'Unable to open link. Only secure web addresses (http:// or https://) are allowed.',
            'Invalid Link'
          );
        }
      }
    }
  };

  // Today means the canonical From Date in Asia/Kolkata, not device-local time.
  // Backend already filters; defensive client filtering guards against stale data.
  const today = getIndiaTodayIsoDate();
  const openClasses = upcomingClasses
    .filter(c => String(c?.status || '').trim().toLowerCase() === 'scheduled' &&
      parseToIsoDateString(c?.fromDate) === today)
    .sort((a,b) => String(a.fromDate || '').localeCompare(String(b.fromDate || '')) ||
      String(a.cneId || '').localeCompare(String(b.cneId || '')));
  const totalScheduledCount = openClasses.length;

  const demo=!ApiService.getAppsScriptUrl() && (import.meta as any).env?.DEV===true;
  if(homeStatus==='error'||homeStatus==='loading')return <div className="cne-page-screen p-4"><div className="rounded-xl border border-teal-200 bg-white p-4" role={homeStatus==='error'?'alert':'status'}>{homeStatus==='loading'?'Retrieving CNE dashboard…':<><h2 className="font-bold">CNE dashboard unavailable</h2><p className="mt-2 text-sm">{homeError}</p><button type="button" className="mt-3 min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white" onClick={()=>setRetry(n=>n+1)}>Retry</button></>}</div></div>;
  return (
    <div className="cne-page-screen space-y-4 pb-4 sm:space-y-5">
      {!demo&&homeStatus==='ready'&&homeRetrievedAt!==null&&<p className="text-xs text-slate-600">Dashboard data retrieved: {new Date(homeRetrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>}
      {demo&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Development demonstration — not live CNE records.</p>}
      {galleryStale&&<p role="status" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Class photos are from previously retrieved cached data.</p>}
      {homeStatus==='cached'&&<div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Showing previously retrieved dashboard data. {homeError||'Fresh retrieval in progress.'} {homeError&&<button type="button" className="ml-2 min-h-11 font-semibold underline" onClick={()=>setRetry(n=>n+1)}>Retry</button>}</div>}
      {/* Responsive homepage: leadership/guidance in main; impact/today's schedule in sidebar. */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main content (7 columns on desktop): Chairperson, Coordinator Desk, Certification. */}
        <section aria-label="CNE home information" className="lg:col-span-7 space-y-6">
          <CnoLeadershipCard
            cnoMessage={cnoMessage}
            accentColor="teal"
          />
          <Suspense fallback={<div className="h-64 rounded-2xl bg-slate-50 border border-slate-200/60" />}>
            <CoordinatorDeskCard coordinatorDesk={coordinatorDesk} accentColor="teal" />
            <CertificationWorkflowWidget accentColor="teal" />
          </Suspense>
        </section>

        {/* Right sidebar (5 columns on desktop): Program Impact, Today's CNE, News, Links, Photos. */}
        <aside className="lg:col-span-5 space-y-6">
          <InstitutionalImpactWidget
            totalCompletedClasses={impactStats?.totalCompletedClasses ?? 0}
            cneDuration={impactStats?.cneDuration || '0 Hrs'}
            uniqueStaffTrained={impactStats?.uniqueStaffTrained ?? 0}
            loading={impactLoading}
            error={impactError}
            scope={impactStats?.scope || (user ? 'user' : 'institutional')}
            accentColor="teal"
          />
          <UpcomingClassesWidget
            openClasses={openClasses}
            totalCount={totalScheduledCount}
            loading={classesLoading}
            onNavigate={onNavigate}
            onSelectClass={(c) => setSelectedClass(c)}
            accentColor="teal"
          />
          <NewsCircularsWidget
            newsEvents={newsEvents}
            onSelectNews={(news) => setSelectedNews(news)}
            accentColor="teal"
          />
          <QuickLinksWidget
            quickLinks={quickLinks}
            onQuickLinkClick={handleQuickLinkClick}
            accentColor="teal"
          />
          {/* Recent class photos follow Quick Links in the right-hand sidebar. */}
          <ClassMomentsWidget
            items={galleryItems}
            loading={galleryLoading}
            loadFailed={galleryLoadFailed}
            onViewAll={user?.employeeId ? () => onNavigate('gallery') : undefined}
          />
        </aside>
      </div>

      {/* ========================================================= */}
      {/* MODALS: News Detail, QuickLink Content, Photo Lightbox,   */}
      {/* and Class Apply Modal                                     */}
      {/* ========================================================= */}

      {/* 1. News / Circular Modal */}
      {selectedNews && (
        <LegacyPopup label="News or circular" onRequestClose={()=>setSelectedNews(null)} canClose={true} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-none sm:backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-2xl border border-slate-200 space-y-3 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold text-slate-800 uppercase bg-slate-100 px-2 py-0.5 rounded">
                  {selectedNews.category || 'Official Circular'}
                </span>
                <span className="text-xs text-slate-400 ml-2">{formatCneDateDisplay(selectedNews.date)}</span>
                <h3 className="text-base font-bold text-slate-900 mt-1.5">{selectedNews.title}</h3>
              </div>
              <button data-cne-popup-close aria-label="Close"
                type="button"
                onClick={() => setSelectedNews(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-700 leading-relaxed space-y-2 border-t border-slate-100 pt-3 overflow-y-auto min-h-0 flex-1 overscroll-contain">
              <p>{selectedNews.content || selectedNews.summary}</p>
              {selectedNews.venue && (
                <p className="text-[11px] text-slate-500">
                  <strong>Venue:</strong> {selectedNews.venue}
                </p>
              )}
              {selectedNews.speaker && (
                <p className="text-[11px] text-slate-500">
                  <strong>Resource Person / Speaker:</strong> {selectedNews.speaker}
                </p>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <CneButton data-cne-popup-close
                type="button"
                onClick={() => setSelectedNews(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Close
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}

      {/* 2. Quick Link Modal */}
      {selectedQuickLink && selectedQuickLink.modalContent && (
        <LegacyPopup label="Quick link details" onRequestClose={()=>setSelectedQuickLink(null)} canClose={true} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-none sm:backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-2xl border border-slate-200 space-y-3 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold text-slate-800 uppercase bg-slate-100 px-2 py-0.5 rounded">
                  {selectedQuickLink.badge || 'Document'}
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  {selectedQuickLink.modalContent.title}
                </h3>
              </div>
              <button data-cne-popup-close aria-label="Close"
                type="button"
                onClick={() => setSelectedQuickLink(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-700 leading-relaxed space-y-2.5 border-t border-slate-100 pt-3 overflow-y-auto min-h-0 flex-1 overscroll-contain">
              {selectedQuickLink.modalContent.body.map((para, i) => (
                <p key={i} className="leading-relaxed">
                  {para}
                </p>
              ))}
            </div>

            <div className="pt-2 flex justify-end shrink-0 border-t border-slate-100">
              <CneButton
                type="button"
                onClick={() => setSelectedQuickLink(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Done
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}

      {/* 3. Class Details & Apply Modal */}
      {selectedClass && (
        <LegacyPopup label="Class details" onRequestClose={()=>setSelectedClass(null)} canClose={true} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-none sm:backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-2xl border border-slate-200 space-y-3 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800">
                    {selectedClass.duration ? `${selectedClass.duration} CNE Duration` : 'Duration not recorded'}
                  </span>
                  <span className="text-xs text-slate-400">{selectedClass.area}</span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{selectedClass.topic}</h3>
              </div>
              <button data-cne-popup-close aria-label="Close"
                type="button"
                onClick={() => setSelectedClass(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3 sm:p-4 rounded-xl space-y-2 text-xs text-slate-700 border border-slate-200 overflow-y-auto min-h-0 flex-1 overscroll-contain">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Date &amp; Schedule:</span>
                <span className="font-bold text-slate-900">{formatCneDateTimeDisplay(selectedClass.fromDate || selectedClass.date, selectedClass.toDate)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Duration:</span>
                <span className="font-bold text-slate-900">{selectedClass.duration || '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Venue / Location:</span>
                <span className="font-bold text-slate-900">{selectedClass.area || 'Clinical Skills Lab'}</span>
              </div>
              <CompactHomeWards cne={selectedClass} />
              {(selectedClass.resourcePersonName || 'Resource Person') && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Resource Person:</span>
                  <span className="font-bold text-slate-900">
                    {selectedClass.resourcePersonName || 'Resource Person'}
                  </span>
                </div>
              )}
              {selectedClass.description && (
                <p className="text-xs text-slate-600 leading-relaxed break-words border-t border-slate-200 pt-2">{selectedClass.description}</p>
              )}
            </div>

            <div className="pt-3 flex items-center justify-end shrink-0 border-t border-slate-100">
              <CneButton data-cne-popup-close
                type="button"
                onClick={() => setSelectedClass(null)}
                className="px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-sm transition-all cursor-pointer"
              >
                Close
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}
    </div>
  );
};