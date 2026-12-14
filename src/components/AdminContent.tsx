import {LegacyPopup} from './common/LegacyPopup';
import { FeedbackAdminEntry } from './learning/SuggestionEntry';
import { WorkspacePage } from './common/WorkspacePage';
import { CneButton, CneCard, CneInput, CneSelect, CneSpinner, CneTableShell, CneToolbar } from './common/CneUi';
import { PageHeader } from './common/PageHeader';
import { FileText as PageContentIcon } from 'lucide-react';
import { getIndiaTodayIsoDate, newestNewsFirst, formatCneDateDisplay } from '../utils';
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Bell,
  BookOpen,
  HeartHandshake,
  Images,
  PlusCircle,
  Search,
  Edit2,
  Trash2,
  Check,
  X,
  Loader2,
  AlertCircle,

  Mail,
  Link2
} from 'lucide-react';
import {
  GalleryItem,
  NewsEventItem,
  QuickLinkItem,
  SessionUser,
  DeskPerson
} from '../types';
import { ApiService } from '../services/api';
import { INITIAL_COORDINATOR_DESK } from '../services/initialData';
import { useToast } from './Toast';
import { VerifySheetsButton } from './VerifySheetsButton';
// Render heavy administration editors only when their tab is selected.
// All existing editor APIs, saves, role checks, and sheet verification remain intact.
const ClinicalInsightsAdmin = lazy(() => import('./ClinicalInsightsAdmin').then(m => ({ default: m.ClinicalInsightsAdmin })));
const AdminAreas = lazy(() => import('./AdminAreas').then(m => ({ default: m.AdminAreas })));
const AdminTeachingModes = lazy(() => import('./AdminTeachingModes').then(m => ({ default: m.AdminTeachingModes })));
const AdminKayakalpModules = lazy(() => import('./AdminKayakalpModules').then(m => ({ default: m.AdminKayakalpModules })));


interface AdminContentProps {
  user: SessionUser;
  defaultTab?: 'news' | 'desk' | 'links' | 'moments' | 'insights' | 'wards' | 'teaching' | 'kayakalp';
}

export const AdminContent: React.FC<AdminContentProps> = ({
  user,
  defaultTab = 'news'
}) => {
  const [activeTab, setActiveTab] = useState<'news' | 'desk' | 'links' | 'moments' | 'insights' | 'wards' | 'teaching' | 'kayakalp' | 'feedback'>(defaultTab);

  // -------------------------------------------------------------
  // Tab 1: News & Circulars State
  // -------------------------------------------------------------
  const [newsList, setNewsList] = useState<NewsEventItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsSearch, setNewsSearch] = useState('');
  const [isAddNewsOpen, setIsAddNewsOpen] = useState(false);
  const [editingNews, setEditingNews] = useState<NewsEventItem | null>(null);
  const [deletingNewsId, setDeletingNewsId] = useState<string | null>(null);
  const [newsSubmitting, setNewsSubmitting] = useState(false);
  const newsSubmittingRef = useRef(false);
  const [newsForm, setNewsForm] = useState<{
    title: string;
    date: string;
    category: 'Circular' | 'Workshop' | 'Conference' | 'Training' | 'Update' | 'Notice';
    summary: string;
    content: string;
    venue: string;
    speaker: string;
    blinkAttention: boolean;
  }>({
    title: '',
    date: getIndiaTodayIsoDate(),
    category: 'Circular',
    summary: '',
    content: '',
    venue: '',
    speaker: '',
    blinkAttention: false
  });

  // -------------------------------------------------------------
  // Tab 2: Coordinator Desk State
  // -------------------------------------------------------------
  const [deskLoading, setDeskLoading] = useState(false);
  const [deskSaving, setDeskSaving] = useState(false);
  const deskSavingRef = useRef(false);
  const [deskForm, setDeskForm] = useState<{
    coordinatorPeople: DeskPerson[];
    members: DeskPerson[];
    email: string;
  }>({
    coordinatorPeople: INITIAL_COORDINATOR_DESK.coordinatorPeople,
    members: INITIAL_COORDINATOR_DESK.members,
    email: INITIAL_COORDINATOR_DESK.email
  });

  // -------------------------------------------------------------
  // Tab 3: Quick Links State
  // -------------------------------------------------------------
  const [linksList, setLinksList] = useState<QuickLinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [isAddLinkOpen, setIsAddLinkOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<QuickLinkItem | null>(null);
  const [deletingLinkId, setDeletingLinkId] = useState<string | null>(null);
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const linkSubmittingRef = useRef(false);
  const [linkForm, setLinkForm] = useState<{
    title: string;
    description: string;
    iconName: string;
    target: string;
    badge: string;
    actionType: 'navigate' | 'modal' | 'external';
  }>({
    title: '',
    description: '',
    iconName: 'BookOpen',
    target: '',
    badge: '',
    actionType: 'external'
  });

  // -------------------------------------------------------------
  // Tab 4: Moments / Gallery State
  // -------------------------------------------------------------
  const [galleryList, setGalleryList] = useState<GalleryItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState<GalleryItem | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [photoSubmitting, setPhotoSubmitting] = useState(false);
  const photoSubmittingRef = useRef(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [readingImage,setReadingImage]=useState(false);const imageReadGate=useRef(false);
  const [photoForm, setPhotoForm] = useState<{
    title: string;
    description: string;
    date: string;
  }>({
    title: '',
    description: '',
    date: getIndiaTodayIsoDate()
  });

  const { success, error } = useToast();

  // Load only the CMS data required by the selected tab. Editors are still
  // permitted to refresh their own datasets immediately after a save.
  useEffect(() => {
    if (activeTab === 'news') void loadNews();
    else if (activeTab === 'desk') void loadDesk();
    else if (activeTab === 'links') void loadLinks();
    else if (activeTab === 'moments') void loadGallery();
  }, [activeTab]);

  // -------------------------------------------------------------
  // Data Loaders
  // -------------------------------------------------------------
  const loadNews = async () => {
    setNewsLoading(true);
    try {
      const res = await ApiService.getNewsEvents();
      if (res.success && res.data) {
        setNewsList(res.data);
      }
    } catch {
      error('Failed to load news & circulars.');
    } finally {
      setNewsLoading(false);
    }
  };

  const loadDesk = async () => {
    setDeskLoading(true);
    try {
      const res = await ApiService.getCoordinatorDesk();
      if (res.success && res.data) {
        setDeskForm({
          coordinatorPeople: res.data.coordinatorPeople || INITIAL_COORDINATOR_DESK.coordinatorPeople,
          members: res.data.members || INITIAL_COORDINATOR_DESK.members,
          email: res.data.email || INITIAL_COORDINATOR_DESK.email
        });
      }
    } catch {
      error('Failed to load CNE Desk information.');
    } finally {
      setDeskLoading(false);
    }
  };

  const loadLinks = async () => {
    setLinksLoading(true);
    try {
      const res = await ApiService.getQuickLinks();
      if (res.success && res.data) {
        setLinksList(res.data);
      }
    } catch {
      error('Failed to load quick links.');
    } finally {
      setLinksLoading(false);
    }
  };

  const loadGallery = async () => {
    setGalleryLoading(true);
    try {
      const res = await ApiService.getGallery();
      if (res.success && res.data) {
        setGalleryList(res.data);
      }
    } catch {
      error('Failed to load gallery moments.');
    } finally {
      setGalleryLoading(false);
    }
  };

  // -------------------------------------------------------------
  // Tab 1: News Handlers
  // -------------------------------------------------------------
  const openAddNews = () => {
    setNewsForm({
      title: '',
      date: getIndiaTodayIsoDate(),
      category: 'Circular',
      summary: '',
      content: '',
      venue: '',
      speaker: '',
      blinkAttention: false
    });
    setEditingNews(null);
    setIsAddNewsOpen(true);
  };

  const newsValue=JSON.stringify(newsForm);
  const newsBaseline=useRef<string|null>(null);
  if(!isAddNewsOpen)newsBaseline.current=null;else if(newsBaseline.current===null)newsBaseline.current=newsValue;
  const openEditNews = (news: NewsEventItem) => {
    setEditingNews(news);
    setNewsForm({
      title: news.title || '',
      date: news.date || getIndiaTodayIsoDate(),
      category: (news.category as any) || 'Circular',
      summary: news.summary || '',
      content: news.content || '',
      venue: news.venue || '',
      speaker: news.speaker || '',
      blinkAttention: !!news.blinkAttention
    });
    setIsAddNewsOpen(true);
  };

  const handleSaveNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsForm.title.trim() || !newsForm.date.trim() || newsSubmittingRef.current || newsSubmitting) return;

    newsSubmittingRef.current = true;
    setNewsSubmitting(true);
    try {
      if (editingNews) {
        const res = await ApiService.updateNewsEvent(editingNews.id, newsForm);
        if (res.success) {
          success(`Circular "${newsForm.title}" updated.`, 'News Updated');
          setIsAddNewsOpen(false);
          setEditingNews(null);
          await loadNews();
        } else {
          error(res.message || 'Failed to update news.');
        }
      } else {
        const res = await ApiService.addNewsEvent(newsForm);
        if (res.success) {
          success(`Circular "${newsForm.title}" published.`, 'News Published');
          setIsAddNewsOpen(false);
          await loadNews();
        } else {
          error(res.message || 'Failed to publish news.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error saving news item.');
    } finally {
      newsSubmittingRef.current = false;
      setNewsSubmitting(false);
    }
  };

  const handleDeleteNews = async (id: string) => {
    if (newsSubmittingRef.current || newsSubmitting) return;
    newsSubmittingRef.current = true;
    setNewsSubmitting(true);
    try {
      const res = await ApiService.deleteNewsEvent(id);
      if (res.success) {
        success('Circular deleted successfully.', 'News Deleted');
        setDeletingNewsId(null);
        await loadNews();
      } else {
        error(res.message || 'Failed to delete news.');
      }
    } catch (err: any) {
      error(err?.message || 'Error deleting news.');
    } finally {
      newsSubmittingRef.current = false;
      setNewsSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // Tab 2: Coordinator Desk Handlers
  // -------------------------------------------------------------
  const handleSaveDesk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deskSavingRef.current || deskSaving) return;

    deskSavingRef.current = true;
    setDeskSaving(true);
    try {
      const res = await ApiService.updateCoordinatorDesk({
        coordinatorPeople: deskForm.coordinatorPeople.map(p => ({ name: p.name.trim(), designation: p.designation.trim() })),
        members: deskForm.members.map(p => ({ name: p.name.trim(), designation: p.designation.trim() })),
        email: deskForm.email.trim()
      });
      if (res.success) {
        success('CNE Desk information updated.', 'Desk Updated');
        await loadDesk();
      } else {
        error(res.message || 'Failed to update CNE Desk.');
      }
    } catch (err: any) {
      error(err?.message || 'Error updating CNE Desk.');
    } finally {
      deskSavingRef.current = false;
      setDeskSaving(false);
    }
  };

  // -------------------------------------------------------------
  // Tab 3: Quick Links Handlers
  // -------------------------------------------------------------
  const openAddLink = () => {
    setLinkForm({
      title: '',
      description: '',
      iconName: 'BookOpen',
      target: '',
      badge: '',
      actionType: 'external'
    });
    setEditingLink(null);
    setIsAddLinkOpen(true);
  };

  const openEditLink = (link: QuickLinkItem) => {
    setEditingLink(link);
    setLinkForm({
      title: link.title || '',
      description: link.description || '',
      iconName: link.iconName || 'BookOpen',
      target: link.target || (link as any).url || '',
      badge: link.badge || '',
      actionType: link.actionType || 'external'
    });
    setIsAddLinkOpen(true);
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkForm.title.trim() || linkSubmittingRef.current || linkSubmitting) return;

    linkSubmittingRef.current = true;
    setLinkSubmitting(true);
    try {
      if (editingLink) {
        const res = await ApiService.updateQuickLink(editingLink.id, linkForm);
        if (res.success) {
          success(`Quick Link "${linkForm.title}" updated.`, 'Link Updated');
          setIsAddLinkOpen(false);
          setEditingLink(null);
          await loadLinks();
        } else {
          error(res.message || 'Failed to update link.');
        }
      } else {
        const res = await ApiService.addQuickLink(linkForm);
        if (res.success) {
          success(`Quick Link "${linkForm.title}" added.`, 'Link Added');
          setIsAddLinkOpen(false);
          await loadLinks();
        } else {
          error(res.message || 'Failed to add link.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error saving quick link.');
    } finally {
      linkSubmittingRef.current = false;
      setLinkSubmitting(false);
    }
  };

  const handleDeleteLink = async (id: string) => {
    if (linkSubmittingRef.current || linkSubmitting) return;
    linkSubmittingRef.current = true;
    setLinkSubmitting(true);
    try {
      const res = await ApiService.deleteQuickLink(id);
      if (res.success) {
        success('Quick Link deleted.', 'Link Deleted');
        setDeletingLinkId(null);
        await loadLinks();
      } else {
        error(res.message || 'Failed to delete link.');
      }
    } catch (err: any) {
      error(err?.message || 'Error deleting link.');
    } finally {
      linkSubmittingRef.current = false;
      setLinkSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // Tab 4: Moments / Gallery Handlers
  // -------------------------------------------------------------
  const handlePhotoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if(imageReadGate.current||photoSubmitting)return;
    const input=e.currentTarget;
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      input.value='';setPreviewImage(null);error('Image size must be less than 5MB.');
      return;
    }
    imageReadGate.current=true;setReadingImage(true);setPreviewImage(null);
    const reader = new FileReader();
    const finish=()=>{imageReadGate.current=false;setReadingImage(false);};
    const fail=()=>{input.value='';setPreviewImage(null);error('Unable to read the selected image. Please select it again.');finish();};
    reader.onload=()=>{if(typeof reader.result!=='string'){fail();return;}setPreviewImage(reader.result);finish();};
    reader.onerror=reader.onabort=fail;
    try{reader.readAsDataURL(file);}catch{fail();}
  };

  const openUploadPhoto = () => {
    setPhotoForm({
      title: '',
      description: '',
      date: getIndiaTodayIsoDate()
    });
    setPreviewImage(null);
    setEditingPhoto(null);
    setIsUploadOpen(true);
  };

  const openEditPhoto = (photo: GalleryItem) => {
    setEditingPhoto(photo);
    setPhotoForm({
      title: photo.title || '',
      description: photo.description || '',
      date: photo.date || getIndiaTodayIsoDate()
    });
    setPreviewImage(photo.imageUrl || null);
    setIsUploadOpen(true);
  };

  const handleSavePhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoForm.title.trim() || photoSubmittingRef.current || photoSubmitting || imageReadGate.current) return;

    photoSubmittingRef.current = true;
    setPhotoSubmitting(true);
    try {
      if (editingPhoto) {
        const res = await ApiService.updateGalleryItem(editingPhoto.id, {
          title: photoForm.title.trim(),
          description: photoForm.description.trim(),
          date: photoForm.date
        });
        if (res.success) {
          success('Activity photo details updated.', 'Photo Updated');
          setIsUploadOpen(false);
          setEditingPhoto(null);
          await loadGallery();
        } else {
          error(res.message || 'Failed to update photo.');
        }
      } else {
        if (!previewImage) {
          error('Please select an image to upload.');
          photoSubmittingRef.current = false;
          setPhotoSubmitting(false);
          return;
        }
        const res = await ApiService.uploadImage(
          previewImage,
          photoForm.title.trim(),
          photoForm.description.trim(),
          photoForm.date
        );
        if (res.success) {
          success('Activity photo uploaded and published.', 'Photo Published');
          setIsUploadOpen(false);
          setPreviewImage(null);
          await loadGallery();
        } else {
          error(res.message || 'Failed to upload photo.');
        }
      }
    } catch (err: any) {
      error(err?.message || 'Error saving photo.');
    } finally {
      photoSubmittingRef.current = false;
      setPhotoSubmitting(false);
    }
  };

  const handleDeletePhoto = async (id: string) => {
    if (photoSubmittingRef.current || photoSubmitting) return;
    photoSubmittingRef.current = true;
    setPhotoSubmitting(true);
    try {
      const res = await ApiService.deleteGalleryItem(id);
      if (res.success) {
        success('Photo removed from highlights gallery.', 'Photo Deleted');
        setDeletingPhotoId(null);
        await loadGallery();
      } else {
        error(res.message || 'Failed to delete photo.');
      }
    } catch (err: any) {
      error(err?.message || 'Error deleting photo.');
    } finally {
      photoSubmittingRef.current = false;
      setPhotoSubmitting(false);
    }
  };

  const filteredNews = newestNewsFirst(newsList).filter((n) => {
    if (!newsSearch.trim()) return true;
    const q = newsSearch.toLowerCase();
    return (
      (n.title || '').toLowerCase().includes(q) ||
      (n.summary || '').toLowerCase().includes(q) ||
      (n.category || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="cne-page-screen space-y-4 pb-4 sm:space-y-5">
      {/* Header */}
      <div className="space-y-2">
        <PageHeader title="Admin Content" icon={<PageContentIcon className="h-3.5 w-3.5"/>} endIcon={<PageContentIcon className="h-5 w-5"/>} subtitle="Institutional Portal CMS · Manage homepage content, circulars, links and workshop photos."/>
        <CneToolbar className="flex flex-wrap items-center gap-3">
          {/* Verify / Initialize CNE Sheets (Admin Only) */}
          <VerifySheetsButton user={user} />


          {/* Tab Switcher */}
          <div role="tablist" aria-label="Admin content sections"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              const tabs = Array.from((event.currentTarget as HTMLDivElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'));
              const position = tabs.indexOf(document.activeElement as HTMLButtonElement);
              if (position === -1) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                (position + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
              tabs[next]?.focus();
              tabs[next]?.click();
            }}
            className="flex max-w-full items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto no-scrollbar text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('news')}
            role="tab" aria-selected={activeTab === 'news'} aria-controls="admin-section-news"
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors cursor-pointer ${
              activeTab === 'news'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell className="w-3.5 h-3.5 text-amber-500" />
            <span>News & Circulars</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('desk')}
            role="tab" aria-selected={activeTab === 'desk'} aria-controls="admin-section-desk"
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors cursor-pointer ${
              activeTab === 'desk'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HeartHandshake className="w-3.5 h-3.5 text-teal-600" />
            <span>CNE Desk</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('links')}
            role="tab" aria-selected={activeTab === 'links'} aria-controls="admin-section-links"
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors cursor-pointer ${
              activeTab === 'links'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-blue-500" />
            <span>Quick Links</span>
          </button>

          <button type="button" onClick={()=>setActiveTab('insights')} role="tab" aria-selected={activeTab === 'insights'} aria-controls="admin-section-insights"
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors cursor-pointer ${activeTab === 'insights' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}>
            <BookOpen className="w-3.5 h-3.5 text-teal-600"/><span>Clinical Insights</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('moments')}
            role="tab" aria-selected={activeTab === 'moments'} aria-controls="admin-section-moments"
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors cursor-pointer ${
              activeTab === 'moments'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Images className="w-3.5 h-3.5 text-purple-500" />
            <span>Class Photos & Moments</span>
          </button>
          <button type="button" onClick={() => setActiveTab('wards')} role="tab" aria-selected={activeTab === 'wards'} aria-controls="admin-section-wards"
            className={`px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors ${activeTab === 'wards' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}>Ward List</button>
          <button type="button" onClick={() => setActiveTab('teaching')} role="tab" aria-selected={activeTab === 'teaching'} aria-controls="admin-section-teaching"
            className={`px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors ${activeTab === 'teaching' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}>Teaching Modes</button>
          <button type="button" onClick={() => setActiveTab('kayakalp')} role="tab" aria-selected={activeTab === 'kayakalp'} aria-controls="admin-section-kayakalp"
            className={`px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors ${activeTab === 'kayakalp' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}>Kayakalp Modules</button>
          <button type="button" onClick={()=>setActiveTab('feedback')} role="tab" aria-selected={activeTab==='feedback'} aria-controls="admin-section-feedback" className={`px-3 py-1.5 min-h-10 shrink-0 whitespace-nowrap rounded-lg transition-colors ${activeTab==='feedback'?'bg-white text-slate-900 shadow-xs font-bold':'text-slate-600 hover:text-slate-900'}`}>Feedback</button>
        </div>
      </CneToolbar>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: News & Circulars                                    */}
      {/* ========================================================= */}
      {activeTab === 'feedback' && <section id="admin-section-feedback" role="tabpanel"><FeedbackAdminEntry/></section>}
      {activeTab === 'insights' && <section id="admin-section-insights" role="tabpanel"><Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Loading clinical insights editor…</p>}><ClinicalInsightsAdmin /></Suspense></section>}
      {activeTab === 'wards' && <section id="admin-section-wards" role="tabpanel"><Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Loading ward editor…</p>}><AdminAreas user={user} /></Suspense></section>}
      {activeTab === 'teaching' && <section id="admin-section-teaching" role="tabpanel"><Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Loading teaching modes editor…</p>}><AdminTeachingModes user={user} /></Suspense></section>}
      {activeTab === 'kayakalp' && <section id="admin-section-kayakalp" role="tabpanel"><Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Loading Kayakalp module editor…</p>}><AdminKayakalpModules user={user} /></Suspense></section>}
      {activeTab === 'news' && (
        <div id="admin-section-news" role="tabpanel" className="space-y-4">
          <CneCard className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <CneInput
                type="text"
                placeholder="Search circulars by title or category..."
                value={newsSearch}
                onChange={(e) => setNewsSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              
              <CneButton
                type="button"
                onClick={openAddNews}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs"
              >
                <PlusCircle className="w-4 h-4 text-emerald-400" />
                <span>Publish New Circular</span>
              </CneButton>
            </div>
          </CneCard>

          {/* News Table */}
          <CneCard className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {newsLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
                <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
                <span className="text-xs font-medium">Loading data</span>
              </div>
            ) : filteredNews.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">No circulars posted yet.</div>
            ) : (
              <CneTableShell className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain" role="region" tabIndex={0} aria-label="Admin content records">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                      <th className="py-3 px-4 w-28">Date</th>
                      <th className="py-3 px-4 w-24">Category</th>
                      <th className="py-3 px-4">Title & Summary</th>
                      <th className="py-3 px-4 w-24">Highlight</th>
                      <th className="py-3 px-4 text-right w-24">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredNews.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                          {formatCneDateDisplay(item.date)}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-800">
                            {item.category}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{item.title}</div>
                          {item.summary && (
                            <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                              {item.summary}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-1 items-start">
                            {item.blinkAttention && <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800">NEW highlight</span>}
                            {!item.blinkAttention && <span className="text-[10px] text-slate-400 font-medium">Standard</span>}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditNews(item)}
                              disabled={newsSubmitting}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-40"
                              title="Edit Circular"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingNewsId(item.id)}
                              disabled={newsSubmitting}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-md disabled:opacity-40"
                              title="Delete Circular"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CneTableShell>
            )}
          </CneCard>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: CNE Desk (Admin-editable committee membership)      */}
      {/* ========================================================= */}
      {activeTab === 'desk' && (
        <div id="admin-section-desk" role="tabpanel" className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs max-w-4xl space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">CNE Desk Configuration</h2>
              <p className="text-xs text-slate-500 mt-0.5">Manage the coordinators and committee members shown in the homepage main section.</p>
            </div>
            
          </div>
          <form onSubmit={handleSaveDesk} className="space-y-5 text-xs">
            {(['coordinatorPeople', 'members'] as const).map((section) => (
              <div key={section} className="space-y-3">
                <CneToolbar className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                      {section === 'coordinatorPeople' ? 'CNE Coordinators' : 'CNE Members'}
                    </h3>
                    <p className="text-[11px] text-slate-500">Each person has an editable name and designation.</p>
                  </div>
                  <CneButton type="button" disabled={deskSaving || deskForm[section].length >= (section === 'coordinatorPeople' ? 20 : 100)}
                    onClick={() => setDeskForm(prev => ({ ...prev, [section]: [...prev[section], { name: '', designation: '' }] }))}
                    className="inline-flex items-center gap-1 px-3 py-2 bg-teal-50 text-teal-800 border border-teal-200 rounded-lg font-semibold disabled:opacity-50">
                    <PlusCircle className="w-3.5 h-3.5" /> Add {section === 'coordinatorPeople' ? 'Coordinator' : 'Member'}
                  </CneButton>
                </CneToolbar>
                <div className="space-y-2">
                  {deskForm[section].map((person, index) => (
                    <div key={`${section}-${index}`} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-end rounded-xl border border-slate-200 p-2.5 bg-slate-50">
                      <label className="min-w-0 font-semibold text-slate-700">
                        Name
                        <CneInput required maxLength={120} type="text" value={person.name} placeholder="Full name"
                          onChange={e => setDeskForm(prev => ({ ...prev,
                            [section]: prev[section].map((p, i) => i === index ? { ...p, name: e.target.value } : p)
                          }))}
                          className="mt-1 w-full p-2.5 rounded-lg border border-slate-300 bg-white font-normal text-xs" />
                      </label>
                      <label className="min-w-0 font-semibold text-slate-700">
                        Designation
                        <CneInput required maxLength={150} type="text" value={person.designation} placeholder="Designation"
                          onChange={e => setDeskForm(prev => ({ ...prev,
                            [section]: prev[section].map((p, i) => i === index ? { ...p, designation: e.target.value } : p)
                          }))}
                          className="mt-1 w-full p-2.5 rounded-lg border border-slate-300 bg-white font-normal text-xs" />
                      </label>
                      <button type="button" title="Remove person" aria-label={`Remove ${person.name || 'entry'}`}
                        disabled={deskSaving || (section === 'coordinatorPeople' && deskForm.coordinatorPeople.length <= 1)}
                        onClick={() => setDeskForm(prev => ({ ...prev, [section]: prev[section].filter((_, i) => i !== index) }))}
                        className="p-2.5 text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-40">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">Coordinator Email *</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <CneInput type="email" required maxLength={200} value={deskForm.email}
                  onChange={e => setDeskForm(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="training.nur@aiimsrishikesh.edu.in"
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs" />
              </div>
            </div>
            <div className="pt-2 flex justify-end border-t border-slate-100">
              <CneButton type="submit" disabled={deskSaving || deskLoading || deskForm.coordinatorPeople.length === 0}
                className="flex items-center gap-1.5 px-5 py-2.5 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer shadow-xs">
                {deskSaving ? <><CneSpinner className="w-3.5 h-3.5 animate-spin" /> Saving CNE Desk...</> : <><Check className="w-4 h-4 text-emerald-400" /> Save CNE Desk</>}
              </CneButton>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: Quick Links                                        */}
      {/* ========================================================= */}
      {activeTab === 'links' && (
        <div id="admin-section-links" role="tabpanel" className="space-y-4">
          <CneCard className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Institutional Quick Links</h2>
              <p className="text-xs text-slate-500">Configure portal links and external guidelines</p>
            </div>

            <div className="flex items-center gap-2">
              
              <CneButton
                type="button"
                onClick={openAddLink}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs"
              >
                <PlusCircle className="w-4 h-4 text-emerald-400" />
                <span>Add Quick Link</span>
              </CneButton>
            </div>
          </CneCard>

          <CneCard className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {linksLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
                <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
                <span className="text-xs font-medium">Loading data</span>
              </div>
            ) : linksList.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">No quick links configured.</div>
            ) : (
              <CneTableShell className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain" role="region" tabIndex={0} aria-label="Admin content records">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                      <th className="py-3 px-4">Title</th>
                      <th className="py-3 px-4">Description</th>
                      <th className="py-3 px-4">Target / Action</th>
                      <th className="py-3 px-4 w-24">Badge</th>
                      <th className="py-3 px-4 text-right w-24">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {linksList.map((link) => (
                      <tr key={link.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {link.title}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {link.description || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-500 font-mono text-[11px] max-w-xs truncate">
                          {link.target || (link as any).url || '—'}
                        </td>
                        <td className="py-3 px-4">
                          {link.badge ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                              {link.badge}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditLink(link)}
                              disabled={linkSubmitting}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-40"
                              title="Edit link"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingLinkId(link.id)}
                              disabled={linkSubmitting}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-md disabled:opacity-40"
                              title="Delete link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CneTableShell>
            )}
          </CneCard>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: Previous Class Photos & Moments                    */}
      {/* ========================================================= */}
      {activeTab === 'moments' && (
        <div id="admin-section-moments" role="tabpanel" className="space-y-4">
          <CneCard className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Training Moments & Class Photos</h2>
              <p className="text-xs text-slate-500">Document clinical simulation drills and workshops</p>
            </div>

            <div className="flex items-center gap-2">
              
              <CneButton
                type="button"
                onClick={openUploadPhoto}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs"
              >
                <PlusCircle className="w-4 h-4 text-emerald-400" />
                <span>Upload Activity Photo</span>
              </CneButton>
            </div>
          </CneCard>

          <CneCard className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden p-4">
            {galleryLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
                <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
                <span className="text-xs font-medium">Loading data</span>
              </div>
            ) : galleryList.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">No activity photos published yet.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {galleryList.map((photo) => (
                  <div
                    key={photo.id}
                    className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <div className="h-40 bg-slate-900 relative overflow-hidden">
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-2 right-2 bg-slate-900/80 text-white text-[10px] font-semibold px-2 py-0.5 rounded">
                        {formatCneDateDisplay(photo.date)}
                      </div>
                    </div>

                    <div className="p-3 flex-1 flex flex-col justify-between space-y-2">
                      <div>
                        <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{photo.title}</h4>
                        {photo.description && (
                          <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">
                            {photo.description}
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditPhoto(photo)}
                          disabled={photoSubmitting}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-md disabled:opacity-40"
                          title="Edit Photo Details"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingPhotoId(photo.id)}
                          disabled={photoSubmitting}
                          className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-100 rounded-md disabled:opacity-40"
                          title="Delete Photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CneCard>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODALS                                                    */}
      {/* ========================================================= */}

      {/* 1. Add / Edit News Modal */}
      {isAddNewsOpen && (
        <WorkspacePage title={editingNews ? 'Edit News & Circular' : 'Publish News & Circular'} onBack={() => setIsAddNewsOpen(false)} busy={newsSubmitting} dirty={newsValue!==newsBaseline.current}>
    <div className="cne-workspace-surface fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="cne-workspace-frame bg-white rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-xl border border-slate-200 relative">
            

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingNews ? 'Edit News & Circular' : 'Publish News & Circular'}
                </h3>
                <p className="text-xs text-slate-500">Posted on public portal homepage</p>
              </div>
            </div>

            <form onSubmit={handleSaveNews} className="flex flex-col min-h-0 flex-1 text-xs">
              <div className="space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Circular Title *
                </label>
                <CneInput
                  type="text"
                  required
                  placeholder="e.g. Schedule for Basic Life Support Simulation Workshop"
                  value={newsForm.title}
                  onChange={(e) => setNewsForm({ ...newsForm, title: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Date *
                  </label>
                  <CneInput
                    type="date"
                    required
                    value={newsForm.date}
                    onChange={(e) => setNewsForm({ ...newsForm, date: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Category *
                  </label>
                  <CneSelect
                    value={newsForm.category}
                    onChange={(e) => setNewsForm({ ...newsForm, category: e.target.value as any })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Circular">Circular</option>
                    <option value="Notice">Notice</option>
                    <option value="Workshop">Workshop</option>
                    <option value="Training">Training</option>
                    <option value="Conference">Conference</option>
                    <option value="Update">Update</option>
                  </CneSelect>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Summary (Short snippet)
                </label>
                <textarea
                  rows={2}
                  value={newsForm.summary}
                  onChange={(e) => setNewsForm({ ...newsForm, summary: e.target.value })}
                  placeholder="Brief 1-2 sentence overview for the home card..."
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Full Circular Details / Notice Content
                </label>
                <textarea
                  rows={4}
                  value={newsForm.content}
                  onChange={(e) => setNewsForm({ ...newsForm, content: e.target.value })}
                  placeholder="Complete text displayed when staff click the circular..."
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Venue (Optional)
                  </label>
                  <CneInput
                    type="text"
                    placeholder="e.g. Auditorium Hall / Skills Lab"
                    value={newsForm.venue}
                    onChange={(e) => setNewsForm({ ...newsForm, venue: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Speaker / Faculty (Optional)
                  </label>
                  <CneInput
                    type="text"
                    placeholder="e.g. Dr. A. Sharma"
                    value={newsForm.speaker}
                    onChange={(e) => setNewsForm({ ...newsForm, speaker: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 pt-1">
                <input type="checkbox" id="chk-blink-attention"
                  checked={newsForm.blinkAttention}
                  onChange={(e) => setNewsForm(prev => ({ ...prev, blinkAttention: e.target.checked }))}
                  className="mt-0.5 rounded text-rose-600 focus:ring-rose-500" />
                <label htmlFor="chk-blink-attention" className="text-xs font-semibold text-slate-800 cursor-pointer">
                  Highlight this circular as NEW on the homepage
                  <span className="block text-[11px] font-normal text-slate-500 mt-0.5">
                    Display a prominent red NEW badge with a quick, readable pulse. Reduced-motion settings show a steady red badge.
                  </span>
                </label>
              </div>

              </div>
              <CneToolbar className="shrink-0 flex flex-wrap items-center justify-end py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white">
                <CneButton
                  type="submit"
                  disabled={newsSubmitting}
                  className="flex items-center gap-1.5 px-5 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {newsSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      <span>{editingNews ? 'Updating...' : 'Publishing...'}</span>
                    </>
                  ) : (
                    <span>{editingNews ? 'Save Changes' : 'Publish Circular'}</span>
                  )}
                </CneButton>
              </CneToolbar>
            </form>
          </div>
        </div>
    </WorkspacePage>
      )}

      {/* Delete News Confirmation */}
      {deletingNewsId && (
        <LegacyPopup label="Delete news" onRequestClose={()=>setDeletingNewsId(null)} canClose={!newsSubmitting} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete Circular?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to remove this circular from the portal?
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <CneButton
                type="button"
                onClick={() => setDeletingNewsId(null)}
                disabled={newsSubmitting}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={() => handleDeleteNews(deletingNewsId)}
                disabled={newsSubmitting}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
              >
                {newsSubmitting ? (
                  <>
                    <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Circular</span>
                )}
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}

      {/* 2. Add / Edit Quick Link Modal */}
      {isAddLinkOpen && (
        <LegacyPopup label="Add or edit quick link" onRequestClose={()=>setIsAddLinkOpen(false)} canClose={!linkSubmitting} className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-xl border border-slate-200 relative">
            <button data-cne-popup-close aria-label="Close"
              type="button"
              onClick={() => setIsAddLinkOpen(false)}
              disabled={linkSubmitting}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 disabled:opacity-40 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <Link2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingLink ? 'Edit Quick Link' : 'Add Quick Link'}
                </h3>
                <p className="text-xs text-slate-500">Resource link for portal homepage</p>
              </div>
            </div>

            <form onSubmit={handleSaveLink} className="flex flex-col min-h-0 flex-1 text-xs">
              <div className="space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Link Title *
                </label>
                <CneInput
                  type="text"
                  required
                  placeholder="e.g. AIIMS Rishikesh Nursing Manual"
                  value={linkForm.title}
                  onChange={(e) => setLinkForm({ ...linkForm, title: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Short Description
                </label>
                <CneInput
                  type="text"
                  placeholder="e.g. Official clinical guidelines & standard protocols"
                  value={linkForm.description}
                  onChange={(e) => setLinkForm({ ...linkForm, description: e.target.value })}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Icon
                  </label>
                  <CneSelect
                    value={linkForm.iconName}
                    onChange={(e) => setLinkForm({ ...linkForm, iconName: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="BookOpen">BookOpen</option>
                    <option value="Calendar">Calendar</option>
                    <option value="Sparkles">Sparkles</option>
                    <option value="Award">Award</option>
                    <option value="ShieldCheck">ShieldCheck</option>
                    <option value="Building2">Building2</option>
                    <option value="FileDown">FileDown</option>
                    <option value="Info">Info</option>
                    <option value="GraduationCap">GraduationCap</option>
                  </CneSelect>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Badge Tag (Optional)
                  </label>
                  <CneInput
                    type="text"
                    placeholder="e.g. PDF / Portal / External"
                    value={linkForm.badge}
                    onChange={(e) => setLinkForm({ ...linkForm, badge: e.target.value })}
                    className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Target Destination URL or Navigation View *
                </label>
                <CneInput
                  type="text"
                  required
                  placeholder="e.g. https://aiimsrishikesh.edu.in or calendar"
                  value={linkForm.target}
                  onChange={(e) => setLinkForm({ ...linkForm, target: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              </div>
              <CneToolbar className="shrink-0 flex flex-wrap items-center justify-end py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white">
                <CneButton
                  type="submit"
                  disabled={linkSubmitting}
                  className="flex items-center gap-1.5 px-5 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {linkSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingLink ? 'Save Changes' : 'Add Link'}</span>
                  )}
                </CneButton>
              </CneToolbar>
            </form>
          </div>
        </LegacyPopup>
      )}

      {/* Delete Quick Link Confirmation */}
      {deletingLinkId && (
        <LegacyPopup label="Delete quick link" onRequestClose={()=>setDeletingLinkId(null)} canClose={!linkSubmitting} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete Quick Link?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to remove this link from the homepage?
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <CneButton
                type="button"
                onClick={() => setDeletingLinkId(null)}
                disabled={linkSubmitting}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={() => handleDeleteLink(deletingLinkId)}
                disabled={linkSubmitting}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
              >
                {linkSubmitting ? (
                  <>
                    <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Link</span>
                )}
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}

      {/* 3. Upload / Edit Photo Modal */}
      {isUploadOpen && (
        <LegacyPopup label="Upload or edit photo" onRequestClose={()=>{if(!imageReadGate.current)setIsUploadOpen(false);}} canClose={!photoSubmitting&&!readingImage} className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-xl border border-slate-200 relative">
            <button data-cne-popup-close aria-label="Close"
              type="button"
              onClick={() => {if(!imageReadGate.current)setIsUploadOpen(false);}}
              disabled={photoSubmitting||readingImage}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 disabled:opacity-40 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
                <Images className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingPhoto ? 'Edit Activity Photo Details' : 'Upload Activity Photo'}
                </h3>
                <p className="text-xs text-slate-500">Adds to CNE Highlights & Google Drive</p>
              </div>
            </div>

            <form onSubmit={handleSavePhoto} className="flex flex-col min-h-0 flex-1 text-xs">
              <div className="space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3">
              {!editingPhoto && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Select Photograph (Max 5MB) *
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    required
                    disabled={readingImage||photoSubmitting} onChange={handlePhotoFileSelect}
                    className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-900 file:text-white hover:file:bg-slate-800 cursor-pointer"
                  />
                </div>
              )}

              {readingImage&&<p role="status" className="text-xs text-slate-500">Reading image…</p>}{previewImage && (
                <div className="h-36 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <img
                    src={previewImage}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Activity Title / Workshop Station *
                </label>
                <CneInput
                  type="text"
                  required
                  placeholder="e.g. ICU Mechanical Ventilation Skills Station"
                  value={photoForm.title}
                  onChange={(e) => setPhotoForm({ ...photoForm, title: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Activity Date *
                </label>
                <CneInput
                  type="date"
                  required
                  value={photoForm.date}
                  onChange={(e) => setPhotoForm({ ...photoForm, date: e.target.value })}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Description / Session Notes
                </label>
                <textarea
                  rows={2}
                  value={photoForm.description}
                  onChange={(e) => setPhotoForm({ ...photoForm, description: e.target.value })}
                  placeholder="Brief summary of clinical objectives or attendees..."
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              </div>
              <CneToolbar className="shrink-0 flex flex-wrap items-center justify-end py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white">
                <CneButton
                  type="submit"
                  disabled={photoSubmitting || readingImage || (!editingPhoto && !previewImage)}
                  className="flex items-center gap-1.5 px-5 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {photoSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      <span>{editingPhoto ? 'Saving...' : 'Uploading...'}</span>
                    </>
                  ) : (
                    <span>{editingPhoto ? 'Save Changes' : 'Save & Publish'}</span>
                  )}
                </CneButton>
              </CneToolbar>
            </form>
          </div>
        </LegacyPopup>
      )}

      {/* Delete Photo Confirmation */}
      {deletingPhotoId && (
        <LegacyPopup label="Delete photo" onRequestClose={()=>setDeletingPhotoId(null)} canClose={!photoSubmitting} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete Photograph?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to remove this photo from the highlights gallery?
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <CneButton
                type="button"
                onClick={() => setDeletingPhotoId(null)}
                disabled={photoSubmitting}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={() => handleDeletePhoto(deletingPhotoId)}
                disabled={photoSubmitting}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
              >
                {photoSubmitting ? (
                  <>
                    <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Photo</span>
                )}
              </CneButton>
            </div>
          </div>
        </LegacyPopup>
      )}
    </div>
  );
};
