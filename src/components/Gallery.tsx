import {LegacyPopup} from './common/LegacyPopup';
import { CneButton, CneEmptyState, CneInput, CneSpinner, CneToolbar } from './common/CneUi';
import { PageHeader } from './common/PageHeader';
import { Images as PageImagesIcon } from 'lucide-react';
import { getIndiaTodayIsoDate, formatCneDateDisplay } from '../utils';
import React, { useState, useEffect, useRef } from 'react';
import {
  Images,
  PlusCircle,
  X,
  Upload,
  Eye,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { GalleryItem, SessionUser } from '../types';
import { ApiService } from '../services/api';
import { useToast } from './Toast';

interface GalleryProps {
  user: SessionUser | null;
}

export const Gallery: React.FC<GalleryProps> = ({ user }) => {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadNotice,setLoadNotice]=useState('');
  const [activeLightbox, setActiveLightbox] = useState<GalleryItem | null>(null);

  // Upload modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDate, setNewDate] = useState(getIndiaTodayIsoDate());
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [readingImage,setReadingImage]=useState(false);const imageReadGate=useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);

  const { success, error } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    loadGallery();
  }, []);

  const loadGallery = async () => {
    setLoading(true);
    try {
      const res = await ApiService.getGallery();
      if (res.success && res.data) {
        setItems(res.data);setLoadNotice(res.message==='Loaded from local cache'?'Showing previously retrieved photos; live retrieval failed.':'');
      }else setLoadNotice(res.message||'Unable to retrieve class photos.');
    } catch (e: any) {
      setLoadNotice('Unable to retrieve class photos.');error('Failed to load gallery items.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePhoto = async (id: string) => {
    if (deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    try {
      const res = await ApiService.deleteGalleryItem(id);
      if (res.success) {
        success('Activity photo removed from gallery.', 'Photo Deleted');
        setItems((prev) => prev.filter((p) => p.id !== id));
        setDeletingPhotoId(null);
      } else {
        error(res.message || 'Failed to delete photo.');
      }
    } catch (e: any) {
      error('Error deleting photo.');
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if(imageReadGate.current||isSubmitting)return;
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

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || imageReadGate.current) return;

    if (!previewImage || !newTitle.trim()) {
      error('Please select an image and enter a title.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      // The upload receipt contains only id, imageUrl and fileId, not a full gallery item.
      const photo = { title: newTitle.trim(), description: newDescription.trim(), date: newDate || getIndiaTodayIsoDate() };
      const res = await ApiService.uploadImage(previewImage, photo.title, photo.description, photo.date);

      if (res.success && res.data) {
        const item: GalleryItem = { ...photo, id: res.data.id, imageUrl: res.data.imageUrl, driveFileId: res.data.fileId, isActive: true };
        success('CNE image uploaded successfully.', 'Upload Complete');
        setItems((prev) => [item, ...prev]);
        setIsUploadOpen(false);
        setPreviewImage(null);
        setNewTitle('');
        setNewDescription('');
      } else {
        error(res.message || 'Upload failed.');
      }
    } catch (err: any) {
      error(err?.message || 'Error uploading image.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="cne-page-screen space-y-6 pb-12">
      {/* Header */}
      <div className="space-y-2">
        <PageHeader title="Class Photos" icon={<PageImagesIcon className="h-3.5 w-3.5"/>} endIcon={<PageImagesIcon className="h-5 w-5"/>} subtitle="Photo gallery documenting simulation workshops, clinical skills stations, and academic forums."/>
        {isAdmin && (
          <CneButton
            id="btn-upload-gallery-image"
            onClick={() => setIsUploadOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-teal-700 text-white rounded-xl text-xs font-bold hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <PlusCircle className="w-4 h-4 text-emerald-400" />
            <span>Upload Activity Photo</span>
          </CneButton>
        )}
      </div>

      {loadNotice&&<div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{loadNotice} <button type="button" disabled={loading} onClick={()=>void loadGallery()} className="min-h-11 font-semibold underline">Retry</button></div>}
      {/* Grid */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
          <CneSpinner className="w-8 h-8 animate-spin text-teal-600" />
          <span className="text-xs font-medium">Loading data</span>
        </div>
      ) : items.length === 0 && loadNotice ? null : items.length === 0 ? (
        <CneEmptyState className="py-16 text-center bg-white rounded-2xl border border-slate-200 p-8 space-y-2">
          <Images className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No activity photos yet</h3>
          <p className="text-xs text-slate-500">
            {isAdmin ? 'Click "Upload Activity Photo" to publish workshop pictures.' : 'Photos will appear here once uploaded by the CNE In-charge.'}
          </p>
        </CneEmptyState>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {items.map((item) => (
            <div
              key={item.id}
              onClick={() => setActiveLightbox(item)}
              className="group bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col"
            >
              <div className="h-48 overflow-hidden bg-slate-100 relative">
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute top-2.5 right-2.5 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-md">
                  {formatCneDateDisplay(item.date)}
                </div>
                <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                  <div className="p-2 bg-slate-900/80 rounded-full">
                    <Eye className="w-5 h-5" />
                  </div>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 line-clamp-1 group-hover:text-emerald-700">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="text-xs text-slate-500 line-clamp-2 mt-1 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                  <span>AIIMS Rishikesh</span>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingPhotoId(item.id);
                      }}
                      className="text-rose-500 hover:text-rose-700 font-semibold p-1 hover:bg-rose-50 rounded"
                    >
                      Delete
                    </button>
                  ) : (
                    <span>Click to expand</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {activeLightbox && (
        <LegacyPopup label="Photo preview" onRequestClose={()=>setActiveLightbox(null)} canClose={true}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveLightbox(null)}
        >
          <div
            className="bg-slate-900 text-white rounded-2xl max-w-3xl w-full overflow-hidden border border-slate-800 relative shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button data-cne-popup-close aria-label="Close" type="button"
              onClick={() => setActiveLightbox(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg z-10 bg-slate-900/60"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="max-h-[65vh] overflow-hidden bg-black flex items-center justify-center">
              <img
                src={activeLightbox.imageUrl}
                alt={activeLightbox.title}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>

            <div className="p-6 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">{activeLightbox.title}</h3>
                <span className="text-xs text-emerald-400 font-semibold">{formatCneDateDisplay(activeLightbox.date)}</span>
              </div>
              {activeLightbox.description && (
                <p className="text-sm text-slate-300 leading-relaxed">
                  {activeLightbox.description}
                </p>
              )}
            </div>
          </div>
        </LegacyPopup>
      )}

      {/* Admin Upload Modal */}
      {isUploadOpen && (
        <LegacyPopup label="Upload photo" onRequestClose={()=>setIsUploadOpen(false)} canClose={!isSubmitting&&!readingImage} className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] min-h-0 flex flex-col p-3 sm:p-6 shadow-xl border border-slate-200 relative">
            <button data-cne-popup-close aria-label="Close" type="button"
              onClick={() => setIsUploadOpen(false)}
              disabled={isSubmitting||readingImage}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 disabled:opacity-40 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Upload Activity Photo</h3>
                <p className="text-xs text-slate-500">Add to CNE Highlights & Google Drive</p>
              </div>
            </div>

            <form onSubmit={handleUploadSubmit} className="flex flex-col min-h-0 flex-1 text-xs">
              <div className="space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3">
              {/* File Input */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Select Photo *
                </label>
                <input
                  type="file"
                  accept="image/*"
                  required
                  disabled={readingImage||isSubmitting} onChange={handleFileSelect}
                  className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-900 file:text-white hover:file:bg-slate-800 cursor-pointer"
                />
              </div>

              {readingImage&&<p role="status" className="text-xs text-slate-500">Reading image…</p>}{previewImage && (
                <div className="h-36 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <img
                    src={previewImage}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Photo Title / Activity Name *
                </label>
                <CneInput
                  type="text"
                  required
                  placeholder="e.g. PICU Resuscitation Skills Station"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Activity Date *
                </label>
                <CneInput
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Description / Session Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Briefly describe participants or training outcomes..."
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              </div>
              <CneToolbar className="shrink-0 bg-white flex flex-wrap items-center justify-end gap-2 pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
                <CneButton
                  type="submit"
                  disabled={isSubmitting || readingImage || !previewImage}
                  className="flex items-center gap-1.5 px-5 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <CneSpinner className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      <span>Uploading to Drive...</span>
                    </>
                  ) : (
                    <span>Save & Publish</span>
                  )}
                </CneButton>
              </CneToolbar>
            </form>
          </div>
        </LegacyPopup>
      )}

      {/* Delete Confirmation Modal */}
      {deletingPhotoId && (
        <LegacyPopup label="Delete photo" onRequestClose={()=>setDeletingPhotoId(null)} canClose={!isDeleting} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-none sm:backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete Photo?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to remove this photograph from the highlights gallery?
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <CneButton
                type="button"
                onClick={() => setDeletingPhotoId(null)}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </CneButton>
              <CneButton
                type="button"
                onClick={() => handleDeletePhoto(deletingPhotoId)}
                disabled={isDeleting}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
              >
                {isDeleting ? (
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
