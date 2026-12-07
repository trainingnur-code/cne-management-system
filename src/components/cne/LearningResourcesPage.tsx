import { responseRetrievedAt } from '../../services/memoryCache';
import { CneButton, CneCard, CneInput, CneSpinner, CneStatusBadge, CneTableShell, CneToolbar } from '../common/CneUi';
import { CacheRefresh } from '../common/CacheRefresh';
import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  Library,
  Search,
  Download,
  Loader2,
  Calendar,
  Building2,
  X,
  Plus,
  Trash2,
  Layers,
} from 'lucide-react';
import {
  SessionUser,
  CNELearningResourceMetadata,
  CNENursingReferenceResource,
  CNENursingReferenceDriveFile
} from '../../types';
import { ApiService } from '../../services/api';
import { useToast } from '../Toast';
import { AddResourceModal } from './AddResourceModal';
import { MaterialIndexWarnings } from './MaterialIndexWarnings';
import { FilterBarShell } from '../common/FilterBarShell';
import { formatCneDateDisplay } from '../../utils';

interface LearningResourcesPageProps {
  user: SessionUser | null;
}

export type CategoryFilter = 'ALL' | 'CNE_LEARNING_MATERIAL' | 'NURSING_REFERENCE_LIB';

export interface UnifiedResourceItem {
  id: string; // Unique row ID
  sourceType: 'CNE_LEARNING_MATERIAL' | 'NURSING_REFERENCE_LIB';
  title: string;
  subtitle?: string;
  authorOrSpeaker?: string;
  fileName: string;
  fileType: string;
  fileSize?: number;
  uploadedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  // Specific IDs
  cneId?: string;
  driveFileId?: string;
  resourceId?: string;
  // Metadata
  license?: string;
  version?: string;
  active?: boolean;
  chunksCount?: number;
  indexingStatus?: 'SUCCESS' | 'FAILED' | 'PENDING' | 'NEEDS_REVIEW';
  indexingErrorCode?: string;
  indexingMessage?: string;
}

export const LearningResourcesPage: React.FC<LearningResourcesPageProps> = ({
  user
}) => {
  const isAdmin = user?.role === 'ADMIN';

  const [cneRetrieved,setCneRetrieved]=useState<number|null>(null);
  const [libraryRetrieved,setLibraryRetrieved]=useState<number|null>(null);
  const [cneResources, setCneResources] = useState<CNELearningResourceMetadata[]>([]);
  const [nursingResources, setNursingResources] = useState<CNENursingReferenceResource[]>([]);
  const [driveFiles, setDriveFiles] = useState<CNENursingReferenceDriveFile[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Operation states
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<UnifiedResourceItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const { success, error } = useToast();
  const resourceRequestRef = useRef(0);
  const sessionKey = `${user?.employeeId || ''}:${user?.role || ''}:${user?.token || ''}`;
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;

  useEffect(() => {
    setCneResources([]);setCneRetrieved(null);
    setNursingResources([]);setLibraryRetrieved(null);
    setDriveFiles([]);
    if (user?.employeeId) loadAllResources();
    else setLoading(false);

    return () => {
      resourceRequestRef.current += 1;
    };
  }, [sessionKey]);

  const loadAllResources = async () => {
    const requestId = ++resourceRequestRef.current;
    const requestSession = sessionKeyRef.current;
    const isCurrent = () => requestId === resourceRequestRef.current && requestSession === sessionKeyRef.current;
    setLoading(true);
    try {
      const [cneRes, nursingRes] = await Promise.all([
        ApiService.listLearningResources(),
        ApiService.listNursingReferenceResources()
      ]);

      if (!isCurrent()) return;

      if (cneRes.success && Array.isArray(cneRes.data)) {
        setCneResources(cneRes.data);setCneRetrieved(responseRetrievedAt(cneRes));
      } else if (cneRes.message) {
        console.warn('CNE resources load notice:', cneRes.message);
      }

      if (nursingRes.success && nursingRes.data) {
        setNursingResources(nursingRes.data.resources || []);setLibraryRetrieved(responseRetrievedAt(nursingRes));
        setDriveFiles(nursingRes.data.driveFiles || []);
      } else if (nursingRes.message) {
        console.warn('Nursing reference library load notice:', nursingRes.message);
      }
    } catch (e: any) {
      if (isCurrent()) error(e?.message || 'Error occurred while loading resources.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  // Convert raw records into a unified list
  const unifiedResources: UnifiedResourceItem[] = [
    // 1. CNE Learning Materials
    ...cneResources.map((item) => ({
      id: `cne_${item.cneId}`,
      sourceType: 'CNE_LEARNING_MATERIAL' as const,
      title: item.topic || 'CNE Session Material',
      subtitle: `CNE ID: ${item.cneId}`,
      // Do not surface Resource Person names on CNE material cards/rows.
      // The original filename is intentionally preserved and may contain the RP name.
      authorOrSpeaker: undefined,
      fileName: item.fileName || `CNE_${item.cneId}_Material`,
      fileType: item.fileType || 'application/pdf',
      fileSize: item.fileSize,
      uploadedAt: item.uploadedAt || item.updatedAt,
      updatedAt: item.updatedAt,
      updatedBy: item.updatedBy,
      cneId: item.cneId,
      driveFileId: item.driveFileId,
      chunksCount: item.chunksCount,
      indexingStatus: item.indexingStatus,
      indexingErrorCode: item.indexingErrorCode,
      indexingMessage: item.indexingMessage
    })),

    // 2. Nursing Reference Library
    ...nursingResources.map((item) => {
      const matchedDrive = driveFiles.find((df) => df.driveFileId === item.driveFileId);
      const fileName = matchedDrive?.fileName || `${item.resourceTitle}.${(item.fileType || 'pdf').toLowerCase()}`;
      return {
        id: `ref_${item.resourceId || item.driveFileId}`,
        sourceType: 'NURSING_REFERENCE_LIB' as const,
        title: item.resourceTitle || 'Clinical Reference Textbook',
        subtitle: `${item.license || 'Open Access'} • ${item.version || '1st Ed.'}`,
        authorOrSpeaker: item.authorOrganization || 'Open RN Project',
        fileName: fileName,
        fileType: item.fileType || 'application/pdf',
        fileSize: matchedDrive?.fileSize,
        uploadedAt: item.indexedAt || item.updatedAt,
        updatedAt: item.updatedAt,
        driveFileId: item.driveFileId,
        resourceId: item.resourceId,
        license: item.license,
        version: item.version,
        active: item.active
      };
    })
  ];

  // Helper formatting
  const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const getFileTypeBadge = (fileType?: string, fileName?: string) => {
    const name = (fileName || '').toLowerCase();
    const known = ['pdf', 'doc', 'docx', 'ppt', 'pptx'];
    const fromName = name.split('.').pop() || '';
    const raw = (fileType || '').toLowerCase();
    const ext = known.includes(fromName) ? fromName : known.includes(raw) ? raw :
      raw.includes('presentation') || raw.includes('powerpoint') ? 'pptx' :
      raw.includes('wordprocessingml') ? 'docx' : raw.includes('msword') ? 'doc' : 'pdf';
    const presentation = ext === 'ppt' || ext === 'pptx';
    const word = ext === 'doc' || ext === 'docx';
    return {
      label: ext.toUpperCase(),
      bg: presentation ? 'bg-orange-50 text-orange-700 border-orange-200' :
        word ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-rose-50 text-rose-700 border-rose-200',
      iconColor: presentation ? 'text-orange-600' : word ? 'text-blue-600' : 'text-rose-600'
    };
  };

  const getIndexingDisplay = (item: UnifiedResourceItem) => {
    if (item.sourceType !== 'CNE_LEARNING_MATERIAL') return null;

    const status = String(item.indexingStatus || '').trim().toUpperCase();
    if (status === 'SUCCESS') {
      return {
        label: item.chunksCount !== undefined ? `Indexed • ${item.chunksCount} chunks` : 'Indexed',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        title: 'Document text indexing completed. Expand the warnings below to inspect excluded material chunks.'
      };
    }
    if (status === 'NEEDS_REVIEW') {
      return {label:'Uploader reindex required',className:'bg-amber-50 text-amber-700 border-amber-200',
        title:'An authorized uploader must confirm responsibility and reindex this older learning material; no administrator source review is required.'};
    }
    if (status === 'FAILED') {
      return {
        label: 'Indexing failed',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
        title: [item.indexingErrorCode, item.indexingMessage].filter(Boolean).join(' • ') || 'Document text indexing failed.'
      };
    }
    if (status === 'PENDING') {
      return {
        label: 'Indexing pending',
        className: 'bg-amber-50 text-amber-700 border-amber-200',
        title: item.indexingMessage || 'Document indexing is pending.'
      };
    }
    return {
      label: 'Index status not reported',
      className: 'bg-slate-50 text-slate-600 border-slate-200',
      title: 'The resource exists, but the list API has not reported its indexing status.'
    };
  };

  const base64ToBlob = (base64: string, mimeType: string): Blob => {
    const byteCharacters = atob(base64);
    const byteArrays: Uint8Array[] = [];

    for (let offset = 0; offset < byteCharacters.length; offset += 512) {
      const slice = byteCharacters.slice(offset, offset + 512);
      const byteNumbers = new Array(slice.length);
      for (let i = 0; i < slice.length; i++) {
        byteNumbers[i] = slice.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      byteArrays.push(byteArray);
    }

    return new Blob(byteArrays, { type: mimeType });
  };

  // Download Handler (works for both CNE and Nursing Reference)
  const handleDownload = async (item: UnifiedResourceItem) => {
    if (downloadingId) return;
    setDownloadingId(item.id);

    try {
      if (item.sourceType === 'CNE_LEARNING_MATERIAL' && item.cneId) {
        const res = await ApiService.downloadLearningResource(item.cneId);
        if (res.success && res.data?.fileBase64) {
          const mimeType = res.data.mimeType || 'application/octet-stream';
          const blob = base64ToBlob(res.data.fileBase64, mimeType);
          const url = URL.createObjectURL(blob);

          const a = document.createElement('a');
          a.href = url;
          a.download = res.data.fileName || item.fileName || `CNE_${item.cneId}_Resource`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);

          setTimeout(() => URL.revokeObjectURL(url), 60000);
          success(`Downloaded: ${res.data.fileName || item.fileName}`);
        } else {
          error(res.message || 'Failed to download learning resource.');
        }
      } else if (item.sourceType === 'NURSING_REFERENCE_LIB') {
        const res = await ApiService.downloadNursingReferenceResource({
          driveFileId: item.driveFileId,
          resourceId: item.resourceId
        });
        if (res.success && res.data?.fileBase64) {
          const mimeType = res.data.mimeType || 'application/octet-stream';
          const blob = base64ToBlob(res.data.fileBase64, mimeType);
          const url = URL.createObjectURL(blob);

          const a = document.createElement('a');
          a.href = url;
          a.download = res.data.fileName || item.fileName || `Reference_${item.resourceId || 'Resource'}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);

          setTimeout(() => URL.revokeObjectURL(url), 60000);
          success(`Downloaded: ${res.data.fileName || item.fileName}`);
        } else {
          error(res.message || 'Failed to download reference textbook.');
        }
      }
    } catch (e: any) {
      error(e?.message || 'Error downloading file.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Admin: Delete confirmation and execution
  const handleDeleteConfirm = async () => {
    if (!isAdmin || !itemToDelete) return;
    setIsDeleting(true);

    try {
      if (itemToDelete.sourceType === 'CNE_LEARNING_MATERIAL' && itemToDelete.cneId) {
        const res = await ApiService.deleteLearningResource(itemToDelete.cneId);
        if (res.success) {
          success(`CNE Material "${itemToDelete.fileName}" removed.`);
          setCneResources((prev) => prev.filter((c) => c.cneId !== itemToDelete.cneId));
          setItemToDelete(null);
        } else {
          error(res.message || 'Failed to delete CNE learning resource.');
        }
      } else if (itemToDelete.sourceType === 'NURSING_REFERENCE_LIB' && itemToDelete.driveFileId) {
        const res = await ApiService.deleteNursingReferenceResource({
          driveFileId: itemToDelete.driveFileId
        });
        if (res.success) {
          success('Reference library resource deactivated.');
          setNursingResources((prev) => prev.filter((r) => r.driveFileId !== itemToDelete.driveFileId));
          setItemToDelete(null);
        } else {
          error(res.message || 'Failed to delete reference resource.');
        }
      }
    } catch (e: any) {
      error(e?.message || 'Error deleting resource.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Filtering Logic
  const filteredResources = unifiedResources.filter((item) => {
    // 1. Category Filter
    if (activeCategory !== 'ALL' && item.sourceType !== activeCategory) {
      return false;
    }

    // 2. Search Filter
    const q = searchQuery.toLowerCase().trim();
    if (q) {
      const matchSearch =
        (item.title || '').toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        (item.sourceType === 'NURSING_REFERENCE_LIB' && (item.authorOrSpeaker || '').toLowerCase().includes(q)) ||
        (item.fileName || '').toLowerCase().includes(q) ||
        (item.cneId || '').toLowerCase().includes(q);
      if (!matchSearch) return false;
    }

    return true;
  });

  const cneCount = unifiedResources.filter((r) => r.sourceType === 'CNE_LEARNING_MATERIAL').length;
  const libraryCount = unifiedResources.filter((r) => r.sourceType === 'NURSING_REFERENCE_LIB').length;
  const totalCount = unifiedResources.length;

  return (
    <div id="cne-unified-learning-resources-page" className="cne-page-screen w-full min-w-0 py-2 sm:py-4 space-y-4 sm:space-y-5">
      {/* Filters, Search & Action Toolbar */}
      <FilterBarShell title="Learning Resources" subtitle="Browse CNE materials and references" icon={<BookOpen className="h-3.5 w-3.5"/>} actions={<CacheRefresh retrievedAt={cneRetrieved!==null&&libraryRetrieved!==null?Math.min(cneRetrieved,libraryRetrieved):null} timestampNote="Oldest retrieval of the two resource lists" busy={loading} onRefresh={()=>{ApiService.clearDataCache('listLearningResources');ApiService.clearDataCache('listNursingReferenceResources');void loadAllResources();}}/>} >


        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {/* Category Tabs */}
        <div className="grid min-w-0 grid-cols-3 gap-1 rounded-xl border border-teal-100 bg-white/70 p-1 lg:flex lg:flex-wrap lg:items-center lg:gap-2">
          <button
            type="button"
            onClick={() => setActiveCategory('ALL')} aria-label="All Resources" aria-pressed={activeCategory==='ALL'}
            className={`flex min-w-0 items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-[10px] font-bold transition-all cursor-pointer sm:gap-2 sm:px-3 sm:text-xs ${
              activeCategory === 'ALL'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Layers className="hidden sm:block w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">All Resources</span><span aria-hidden="true" className="sm:hidden">All</span>
            <CneStatusBadge
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                activeCategory === 'ALL' ? 'bg-teal-800 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {totalCount}
            </CneStatusBadge>
          </button>

          <button
            type="button"
            onClick={() => setActiveCategory('CNE_LEARNING_MATERIAL')} aria-label="Learning Materials" aria-pressed={activeCategory==='CNE_LEARNING_MATERIAL'}
            className={`flex min-w-0 items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-[10px] font-bold transition-all cursor-pointer sm:gap-2 sm:px-3 sm:text-xs ${
              activeCategory === 'CNE_LEARNING_MATERIAL'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <BookOpen className="hidden sm:block w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Learning Materials</span><span aria-hidden="true" className="sm:hidden">Materials</span>
            <CneStatusBadge
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                activeCategory === 'CNE_LEARNING_MATERIAL'
                  ? 'bg-teal-800 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {cneCount}
            </CneStatusBadge>
          </button>

          <button
            type="button"
            onClick={() => setActiveCategory('NURSING_REFERENCE_LIB')} aria-label="Library" aria-pressed={activeCategory==='NURSING_REFERENCE_LIB'}
            className={`flex min-w-0 items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-[10px] font-bold transition-all cursor-pointer sm:gap-2 sm:px-3 sm:text-xs ${
              activeCategory === 'NURSING_REFERENCE_LIB'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Library className="hidden sm:block w-3.5 h-3.5 shrink-0" />
            <span>Library</span>
            <CneStatusBadge
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                activeCategory === 'NURSING_REFERENCE_LIB'
                  ? 'bg-teal-800 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {libraryCount}
            </CneStatusBadge>
          </button>
        </div>

        {/* Search Bar */}
        <div className="relative w-full min-w-0 flex-1 md:min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <CneInput
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, CNE ID, author, or file name..."
            className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-teal-500 focus:border-transparent transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Admin Controls */}
        <CneToolbar className="flex items-center gap-2 shrink-0 flex-wrap">
          {isAdmin && (
            <CneButton
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Upload CNE Material</span>
            </CneButton>
          )}
        </CneToolbar>
        </div>
      </FilterBarShell>

      {/* Table Content Section */}
      {loading ? (
        <CneCard className="bg-white rounded-2xl border border-slate-200/80 p-16 flex flex-col items-center justify-center gap-3">
          <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
          <p className="text-xs font-medium text-slate-500">Loading resources from centralized repository...</p>
        </CneCard>
      ) : filteredResources.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-16 flex flex-col items-center justify-center text-center max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center mb-3">
            <BookOpen className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-slate-800">No Learning Resources Found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm">
            {searchQuery || activeCategory !== 'ALL'
              ? 'No resources match your active search or filter criteria. Try resetting the filters.'
              : 'No learning resources currently registered. Upload CNE topic learning material to begin material-only indexing.'}
          </p>
          {(searchQuery || activeCategory !== 'ALL') && (
            <CneButton
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('ALL');
              }}
              className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
            >
              Clear All Filters
            </CneButton>
          )}
        </div>
      ) : (
        <CneCard className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden xl:overflow-visible">
          <CneTableShell className="cne-table-scroll max-h-[70dvh] overflow-auto overscroll-contain cne-page-scroll-table" role="region" aria-label="Learning resources" tabIndex={0}>
            <table className="w-full min-w-[900px] text-left border-collapse">
              <caption className="sr-only">Learning resources and available actions</caption>
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 sm:px-6">Resource Title & Category</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4">Indexing / Author</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4">File Format & Size</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4">Uploaded / Updated</th>
                  <th scope="col" className="sticky top-0 z-20 bg-teal-50 py-3.5 px-4 sm:px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredResources.map((item) => {
                  const badge = getFileTypeBadge(item.fileType, item.fileName);
                  const isBusyDownload = downloadingId === item.id;
                  const indexingDisplay = getIndexingDisplay(item);

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* Title & Category */}
                      <td className="py-4 px-4 sm:px-6">
                        <div className="flex items-center gap-2 mb-1">
                          {item.sourceType === 'CNE_LEARNING_MATERIAL' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                              <BookOpen className="w-3 h-3" />
                              <span>Learning Materials</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Library className="w-3 h-3" />
                              <span>Library</span>
                            </span>
                          )}
                          {item.subtitle && (
                            <span className="text-[11px] text-slate-400 max-w-[200px] whitespace-normal break-words [overflow-wrap:anywhere]">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-900 max-w-md whitespace-normal break-words [overflow-wrap:anywhere]">
                          {item.title}
                        </div>
                      </td>

                      {/* CNE indexing status / Library author */}
                      <td className="py-4 px-4">
                        {item.sourceType === 'CNE_LEARNING_MATERIAL' ? (
                          indexingDisplay && (
                            <div className="space-y-1">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${indexingDisplay.className}`}
                                title={indexingDisplay.title}
                              >
                                {indexingDisplay.label}
                              </span>
                              {item.indexingStatus === 'SUCCESS' && /FIDELITY_WARNINGS=\d+/.test(item.indexingMessage || '') && (
                                <details className="max-w-[320px] rounded-lg border border-amber-200 bg-amber-50 p-2">
                                  <summary className="cursor-pointer text-[11px] font-semibold text-amber-900">View indexing warnings ({Number((/FIDELITY_WARNINGS=(\d+)/.exec(item.indexingMessage || '')||[])[1]||0)})</summary>
                                  <div className="mt-2"><MaterialIndexWarnings warningText={item.indexingMessage} warningCount={Number((/FIDELITY_WARNINGS=(\d+)/.exec(item.indexingMessage || '')||[])[1]||0)} excludedCount={Number((/EXCLUDED_CHUNKS=(\d+)/.exec(item.indexingMessage || '')||[])[1]||0)}/></div>
                                </details>
                              )}
                              {item.indexingStatus === 'FAILED' && item.indexingMessage && (
                                <p className="text-[10px] text-rose-600 max-w-[220px] line-clamp-2 break-words [overflow-wrap:anywhere]" title={item.indexingMessage}>
                                  {item.indexingMessage}
                                </p>
                              )}
                            </div>
                          )
                        ) : (
                          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                            <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="max-w-[180px] whitespace-normal break-words [overflow-wrap:anywhere]" title={item.authorOrSpeaker}>
                              {item.authorOrSpeaker || '—'}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* File Format & Size */}
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border shrink-0 ${badge.bg}`}
                          >
                            {badge.label}
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 max-w-[180px] whitespace-normal break-words [overflow-wrap:anywhere]" title={item.fileName}>
                              {item.fileName}
                            </p>
                            <p className="text-[10px] text-slate-400 font-mono">
                              {formatFileSize(item.fileSize)}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Uploaded / Updated */}
                      <td className="py-4 px-4 text-slate-500">
                        <div className="flex items-center gap-1 text-[11px]">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatCneDateDisplay(item.uploadedAt)}</span>
                        </div>
                        {item.updatedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            by {item.updatedBy}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-4 sm:px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <CneButton
                            type="button"
                            onClick={() => handleDownload(item)}
                            disabled={isBusyDownload}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                            title="Download resource file"
                          >
                            {isBusyDownload ? (
                              <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Download</span>
                          </CneButton>

                          {/* Admin resource deletion; indexing maintenance lives in Control Center */}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => setItemToDelete(item)}
                                className="inline-flex items-center gap-1 p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs cursor-pointer transition-colors"
                                title="Delete this resource"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CneTableShell>

          {/* Table Footer Summary */}
          <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-2">
            <span>
              Showing <strong>{filteredResources.length}</strong> of <strong>{unifiedResources.length}</strong> total resources
              ({cneCount} learning materials, {libraryCount} reference textbooks)
            </span>
            <span className="text-[11px] text-slate-400">
              Authenticated AIIMS CNE Resource Repository & Library
            </span>
          </div>
        </CneCard>
      )}

      {/* Admin CNE learning material upload */}
      {isAdmin && (
        <AddResourceModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          onSuccess={loadAllResources}
          initialType="CNE_LEARNING_MATERIAL"
        />
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-[80] bg-slate-900/80 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Delete Learning Resource
                </h3>
                <p className="text-xs text-slate-500">
                  {itemToDelete.sourceType === 'NURSING_REFERENCE_LIB'
                    ? 'Remove from the library listing (Drive file remains unchanged)'
                    : 'Confirm removal of this CNE learning resource'}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete{' '}
              <strong>"{itemToDelete.title}"</strong> (
              <span className="font-mono">{itemToDelete.fileName}</span>)?
              {itemToDelete.sourceType === 'NURSING_REFERENCE_LIB' && (
                <span className="block mt-1 text-slate-600 font-medium">
                  This deactivates the Library catalog entry only. CNE Material_Index and uploaded learning material are not changed.
                </span>
              )}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <CneButton
                type="button"
                onClick={() => setItemToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
                className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <CneSpinner className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </CneButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
