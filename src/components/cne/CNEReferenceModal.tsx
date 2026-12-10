import { WorkspacePage, requestWorkspaceBack } from '../common/WorkspacePage';
import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  X,
  FileText,
  CheckCircle2,
  Loader2,
  Save,
  Upload,
  ArrowRight,
  AlertCircle,
  Trash2,
  Lock,
  ChevronDown,
  Eye,
  RefreshCw,
  PencilLine,
  Layers3,
  CloudUpload
} from 'lucide-react';
import { CNERecord, CNELearningResourceMetadata } from '../../types';
import { ApiService } from '../../services/api';
import { useToast } from '../Toast';
import { formatEventTimestampIST } from '../../utils';

interface CNEReferenceModalProps {
  cne: CNERecord;
  isAuthorized: boolean;
  onClose: () => void;
  onUpdated?: () => void;
  onNavigateToQuestions?: () => void;
}

export const CNEReferenceModal: React.FC<CNEReferenceModalProps> = ({
  cne,
  isAuthorized,
  onClose,
  onUpdated,
  onNavigateToQuestions
}) => {
  const cneId = cne.cneId || '';
  const normalizedStatus = String(cne.status || '').trim().toLowerCase();
  const isClosed = normalizedStatus === 'completed' || normalizedStatus === 'finalized' || normalizedStatus === 'finalised' || normalizedStatus === 'canceled' || normalizedStatus === 'cancelled';
  const canModifyRecord = isAuthorized && !isClosed;

  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const canModify = canModifyRecord && !loadError;
  const [uploadStep, setUploadStep] = useState<'idle'|'uploading'|'done'|'failed'>('idle');
  const [uploadStepError, setUploadStepError] = useState('');
  const savingRef = useRef(false);

  // Learning material content
  const [unifiedContent, setUnifiedContent] = useState('');
  const savedNotes = useRef('');
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(undefined);
  const loadRequestRef = useRef(0);
  // Existing Uploaded File Metadata
  const [existingResource, setExistingResource] = useState<CNELearningResourceMetadata | null>(null);

  // Newly Selected File for Upload
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Secure Delete State
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const { success, error, warning } = useToast();

  useEffect(() => {
    setUnifiedContent('');
    savedNotes.current='';
    setUpdatedAt(undefined);
    setExistingResource(null);
    setSelectedFile(null);
    setNotesExpanded(false);
    setShowDeleteConfirm(false);
    setLoadError(null);
    setUploadStep('idle');
    setUploadStepError('');
    loadAllReferenceData();
    return () => {
      loadRequestRef.current += 1;
    };
  }, [cneId]);

  const loadAllReferenceData = async () => {
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      // One cached response contains both notes and file metadata.
      const refRes = await ApiService.getReferenceMaterial(cneId);
      if (requestId !== loadRequestRef.current) return;
      if (!refRes.success || !refRes.data) {
        setLoadError(refRes.message || 'Unable to retrieve CNE learning material.');
        return;
      }
      const data=refRes.data;
      const content = data.unifiedContent || data.referenceText || '';
      setUnifiedContent(content);
      savedNotes.current=content;
      setUpdatedAt(data.updatedAt);
      setExistingResource(data.hasFile || data.driveFileId ? {
        ...data, driveFileId:data.driveFileId || '', fileName:data.fileName || '',
        fileType:data.fileType || '',fileSize:data.fileSize || 0,hasFile:Boolean(data.driveFileId)
      } : null);
    } catch (e: any) {
      if (requestId !== loadRequestRef.current) return;
      console.warn('Failed to load reference material or learning resource:', e);
      setLoadError(e?.message || 'Unable to load existing CNE material metadata.');
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  };

  const handleDeleteResource = async () => {
    if (isDeleting || isSaving || !canModify) return;
    setIsDeleting(true);
    try {
      const res = await ApiService.deleteLearningResource(cneId);
      if (res.success) {
        success('Learning resource deleted successfully.');
        setShowDeleteConfirm(false);
        setExistingResource(null);
        setSelectedFile(null);
            if (onUpdated) onUpdated();
        await loadAllReferenceData();
      } else {
        error(res.message || 'Failed to delete learning resource.');
      }
    } catch (e: any) {
      error(e?.message || 'Error occurred while deleting learning resource.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleFileSelect = (file: File) => {
    if (!canModify || isSaving) {
      warning('Learning materials are locked after CNE completion/finalization or cancellation.');
      return;
    }

    const validExtensions = ['.pdf', '.doc', '.docx', '.ppt', '.pptx'];
    const lowerName = file.name.toLowerCase();
    const isValidExt = validExtensions.some((ext) => lowerName.endsWith(ext));

    if (!isValidExt) {
      error('Invalid file format. Only PDF, DOC, DOCX, PPT and PPTX are supported.');
      return;
    }

    const MAX_CNE_LEARNING_MATERIAL_BYTES = 5 * 1024 * 1024; // 5MB authoritative limit
    if (file.size > MAX_CNE_LEARNING_MATERIAL_BYTES) {
      error(`File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the maximum allowed limit of 5 MB.`);
      return;
    }

    setSelectedFile(file);
    // Keep a deliberate opt-out until the user changes the checkbox again.
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canModify) return;
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (!canModify) return;

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  /**
   * Core persistence handler
   * returns true on success, false on failure
   */
  const performSave = async (): Promise<boolean> => {
    if (savingRef.current || isSaving || loading || !canModify) return false;

    const hasAnyFile = selectedFile !== null || (existingResource && existingResource.hasFile);
    const hasAnyText = unifiedContent.trim().length > 0;

    if (!hasAnyFile && !hasAnyText) {
      error('Please upload a supported CNE learning material or enter educational notes.');
      return false;
    }

    savingRef.current = true;
    setIsSaving(true);
    setUploadStepError('');
    setUploadStep(selectedFile ? 'uploading' : 'idle');

    try {
      let uploadedNotes: string|undefined;
      // 1. Upload newly selected file if provided
      if (selectedFile) {
        const base64Data = await fileToBase64(selectedFile);
        const uploadRes = await ApiService.uploadLearningResource({
          cneId: cneId,
          base64Data: base64Data,
          fileName: selectedFile.name,
          fileType: selectedFile.type || 'application/octet-stream',
          unifiedContent: unifiedContent.trim() || undefined,
        });

        if (!uploadRes.success) {
          setUploadStep('failed');
          setUploadStepError(uploadRes.message || 'Learning material upload failed.');
          error(uploadRes.message || 'Failed to upload learning resource file to Drive.');
          return false;
        }

        uploadedNotes=uploadRes.data?.material?.referenceText;
        if(uploadedNotes===unifiedContent.trim())savedNotes.current=unifiedContent;
        setExistingResource(uploadRes.data || null);
        setSelectedFile(null);
        setUploadStep('done');
        success('Learning material uploaded successfully.');
      }

      // 2. Save unified textual content if entered
      if (hasAnyText && uploadedNotes!==unifiedContent.trim()) {
        const textRes = await ApiService.saveReferenceMaterial({
          cneId: cneId,
          unifiedContent: unifiedContent.trim(),
          referenceText: unifiedContent.trim()
        });

        if (!textRes.success) {
          error(textRes.message || 'Failed to save reference material notes.');
          return false;
        }
        savedNotes.current=unifiedContent;
      }

      if (onUpdated) onUpdated();
      return true;
    } catch (e: any) {
      if(selectedFile){setUploadStep('failed');setUploadStepError(e?.message||'Material upload failed.');}
      error(e?.message || 'Error occurred while saving learning resource.');
      return false;
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  /**
   * Bottom button: Save
   * Stays on Material page. Does NOT move forward.
   */
  const handleSaveOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    const onlyNotes = !selectedFile;
    const successResult = await performSave();
    if (successResult && onlyNotes) {
      success('Learning resource saved successfully.');
    }
  };

  /**
   * Bottom button: Save & Next
   * Moves forward to Questions only after successful backend persistence.
   */
  const handleSaveAndNext = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !existingResource?.hasFile && !unifiedContent.trim() && canModify && !isSaving && !loading) {
      onNavigateToQuestions?.();
      return;
    }
    const successResult = await performSave();
    if (successResult) {
      success('Learning resource saved. Advancing to Questions stage.');
      if (onNavigateToQuestions) {
        onNavigateToQuestions();
      }
    }
  };

  const charCount = unifiedContent.length;
  const wordCount = unifiedContent.trim() ? unifiedContent.trim().split(/\s+/).length : 0;


  const openCurrentFile = async () => {
    if (!existingResource?.hasFile || isDownloading) return;
    // Open a blank preview tab synchronously, before the async download, to
    // avoid pop-up blockers on mobile browsers. Office files download normally.
    const isPdf = String(existingResource.fileName || '').toLowerCase().endsWith('.pdf');
    const preview = isPdf ? window.open('', '_blank') : null;
    setIsDownloading(true);
    try {
      const result = await ApiService.downloadLearningResource(cneId);
      if (!result.success || !result.data?.fileBase64) {
        preview?.close();
        error(result.message || 'Unable to retrieve the learning-material file.');
        return;
      }
      const mime = result.data.mimeType || (isPdf ? 'application/pdf' : 'application/octet-stream');
      const raw = atob(result.data.fileBase64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const objectUrl = URL.createObjectURL(blob);
      if (isPdf && preview) {
        preview.location.href = objectUrl;
      } else {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = result.data.fileName || existingResource.fileName || 'CNE_learning_material';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (e: any) {
      preview?.close();
      error(e?.message || 'Could not download the selected material.');
    } finally {
      setIsDownloading(false);
    }
  };

  const uploadInProgress = isSaving && uploadStep === 'uploading';

  return (
    <WorkspacePage title={'Learning Material'} onBack={onClose} busy={isSaving || isDeleting} dirty={Boolean(selectedFile) || unifiedContent !== savedNotes.current}>
    <div id="cne-material-modal" className="cne-workspace-surface fixed inset-0 z-[60] flex items-stretch justify-center bg-slate-950/65 p-0 sm:items-center sm:p-4 lg:p-6">
      <div
        role="region"
        
        aria-labelledby="cne-material-title"
        className="cne-workspace-frame flex h-[100dvh] min-h-0 w-full max-w-[1140px] flex-col overflow-hidden rounded-none border border-slate-200 bg-white shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:rounded-2xl"
      >
        <header className="shrink-0 border-b border-teal-100 bg-gradient-to-r from-white via-teal-50 to-teal-100 px-3 pb-2 pt-[max(0.65rem,env(safe-area-inset-top))] sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-800">
                <BookOpen className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 id="cne-material-title" className="text-base font-semibold leading-tight tracking-tight text-slate-900 sm:text-[17px]">Learning Material</h2>
                <p className="mt-0.5 break-words text-xs font-medium text-slate-600 sm:text-[13px]">{cne.topic}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close learning material"
              onClick={requestWorkspaceBack}
              disabled={isSaving || isDeleting}
              className="shrink-0 rounded-xl p-2 text-slate-500 hover:bg-white/80 disabled:opacity-40"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </header>

        {loading && (
          <div role="status" className="flex items-center gap-2 border-b border-teal-100 bg-teal-50 px-4 py-2 text-[13px] font-medium text-teal-900 sm:px-6">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading learning material…
          </div>
        )}
        {loadError && (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-[13px] text-rose-800 sm:px-6">
            {loadError} <button type="button" className="ml-2 font-semibold underline" onClick={() => void loadAllReferenceData()}>Retry</button>
          </div>
        )}
        {isClosed && (
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-4 py-2 text-[13px] text-slate-700 sm:px-6">
            <Lock className="h-4 w-4" /> CNE is closed; material remains view-only.
          </div>
        )}

        {/* One scroll container. On mobile, cards stack; on desktop, 40 / 60 split. */}
        <div className="cne-workspace-body min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50/50 px-3 py-3 sm:px-4 sm:py-3 lg:px-5">
          <div className="grid min-w-0 grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-3">
            {/* LEFT: upload + consent + optional notes */}
            <section aria-labelledby="cne-material-upload-title" className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm sm:p-3">
              <h3 id="cne-material-upload-title" className="flex items-center gap-2 rounded-lg bg-teal-50 px-2.5 py-2 text-[13px] font-semibold text-slate-900">
                <CloudUpload className="h-4 w-4 shrink-0 text-teal-700" />
                {existingResource?.hasFile ? 'Upload / Replace Material' : 'Upload Learning Material'}
              </h3>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx"
                disabled={!canModify || isSaving || loading}
                className="sr-only"
                aria-label="Select learning material file"
                onChange={e => {
                  if (e.target.files?.[0]) handleFileSelect(e.target.files[0]);
                  e.currentTarget.value = '';
                }}
              />
              <div
                role="button"
                tabIndex={canModify && !isSaving && !loading ? 0 : -1}
                aria-disabled={!canModify || isSaving || loading}
                aria-label="Choose or drop a learning material file"
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => { if (canModify && !isSaving && !loading) fileInputRef.current?.click(); }}
                onKeyDown={e => {
                  if ((e.key === 'Enter' || e.key === ' ') && canModify && !isSaving && !loading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex min-h-[128px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-3 py-3 text-center transition-colors ${dragActive ? 'border-teal-500 bg-teal-50' : 'border-teal-300 bg-teal-50/40 hover:border-teal-500 hover:bg-teal-50'} ${!canModify || isSaving || loading ? 'pointer-events-none opacity-50' : ''}`}
              >
                <Upload className="h-6 w-6 text-teal-700" />
                <p className="break-all text-[13px] font-semibold leading-snug text-slate-900">
                  {selectedFile ? selectedFile.name : 'Drag & drop a file here'}
                </p>
                <p className="text-[13px] text-slate-600">
                  {selectedFile ? formatFileSize(selectedFile.size) : 'or choose a file from your device'}
                </p>
                <p className="text-xs text-slate-500">PDF, DOC, DOCX, PPT, PPTX · Maximum 5 MB</p>
                <span className="mt-1 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white shadow-sm">
                  Choose File
                </span>
              </div>
              {selectedFile && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 text-[13px]">
                  <p className="break-all font-semibold text-teal-950">
                    {existingResource?.hasFile ? 'Selected replacement file: ' : 'Selected file: '}{selectedFile.name}
                  </p>
                  {existingResource?.hasFile && <p className="mt-1 text-xs text-amber-900">The current material will be replaced only after you confirm Upload.</p>}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <button type="button" onClick={() => setSelectedFile(null)} disabled={isSaving} className="text-[13px] font-semibold text-slate-600 underline">Cancel selection</button>
                    <button
                      type="button"
                      onClick={() => void performSave()}
                      disabled={!canModify || isSaving || loading}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
                    >
                      <Upload className="h-4 w-4" /> {isSaving ? 'Processing…' : 'Upload'}
                    </button>
                  </div>
                </div>
              )}

              {/* Live stage indicator: disappears after the save finishes. */}
              {uploadInProgress && <div role="status" className="flex items-center gap-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-800"><Loader2 className="h-4 w-4 animate-spin"/> Uploading material…</div>}
              {uploadStep === 'done' && !isSaving && (
                <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0" /> Material uploaded successfully.
                </div>
              )}
              {uploadStep === 'failed' && !isSaving && uploadStepError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">{uploadStepError}</div>
              )}

              <div className="rounded-lg border border-slate-200 bg-white">
                <button
                  type="button"
                  aria-expanded={notesExpanded}
                  aria-controls="cne-material-notes-panel"
                  onClick={() => setNotesExpanded(v => !v)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-slate-900">
                    <PencilLine className="h-4 w-4 shrink-0 text-teal-700" /> Supplementary Notes <span className="text-xs font-normal text-slate-500">(Optional)</span>
                  </span>
                  <ChevronDown className={`h-5 w-5 shrink-0 text-slate-600 transition-transform ${notesExpanded ? 'rotate-180' : ''}`} />
                </button>
                {notesExpanded && (
                  <div id="cne-material-notes-panel" className="space-y-2 border-t border-slate-200 px-3 pb-3 pt-2">
                    <p className="text-[13px] leading-relaxed text-slate-600">Additional learning objectives, teaching points or clinical references. Notes are not sent to AI.</p>
                    <textarea
                      value={unifiedContent}
                      onChange={e => setUnifiedContent(e.target.value)}
                      disabled={!canModify || isSaving || loading}
                      rows={4}
                      placeholder="Add supplementary educational notes or clinical guidelines…"
                      className="w-full resize-y rounded-xl border border-slate-300 bg-slate-50 px-3 py-3 text-[13px] leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100 disabled:opacity-50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>{updatedAt ? `Last saved: ${formatEventTimestampIST(updatedAt)}` : 'Optional learning material'}</span>
                      <span>{wordCount} words · {charCount} characters</span>
                    </div>
                    {canModify && (
                      <button
                        type="button"
                        onClick={handleSaveOnly}
                        disabled={isSaving || loading || !!selectedFile}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
                        title={selectedFile ? 'Upload the selected file first' : 'Save supplementary notes'}
                      >
                        <Save className="h-4 w-4" /> Save Notes
                      </button>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT: current file and educator clarification */}
            <section aria-labelledby="cne-material-status-title" className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm sm:p-3">
              <h3 id="cne-material-status-title" className="flex items-center gap-2 rounded-lg bg-teal-50 px-2.5 py-2 text-[13px] font-semibold text-slate-900">
                <FileText className="h-4 w-4 shrink-0 text-teal-700" /> Uploaded File &amp; Status
              </h3>
              {existingResource?.hasFile ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:p-3">
                  <div className="flex min-w-0 flex-wrap items-start gap-2">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[11px] font-semibold text-teal-800">{String(existingResource.fileName || '').split('.').pop()?.toUpperCase() || 'FILE'}</div>
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-[13px] font-semibold leading-snug text-slate-900">{existingResource.fileName}</p>
                      <p className="mt-1 text-xs text-slate-600 sm:text-[13px]">
                        {formatFileSize(existingResource.fileSize)}
                        {existingResource.updatedAt && <> · {formatEventTimestampIST(existingResource.updatedAt)}</>}
                      </p>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold border-teal-200 bg-teal-50 text-teal-800`}>Uploaded</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:pl-[2.75rem]">
                    <button
                      type="button"
                      onClick={() => void openCurrentFile()}
                      disabled={isDownloading}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                    >
                      <Eye className="h-4 w-4" /> {isDownloading ? 'Opening…' : 'View / Download'}
                    </button>
                    {canModify && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isSaving || loading}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-800 disabled:opacity-40"
                      >
                        <RefreshCw className="h-4 w-4" /> Replace
                      </button>
                    )}
                    {canModify && (
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(true)}
                        disabled={isDeleting || isSaving}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" /> Delete
                      </button>
                    )}
                  </div>
                  {showDeleteConfirm && (
                    <div role="alertdialog" aria-label="Confirm learning-material deletion" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-900">
                      <p className="font-semibold">Delete the current file from Drive? This can affect AI-generated Post-Test evidence.</p>
                      <div className="mt-3 flex justify-end gap-2">
                        <button type="button" onClick={() => setShowDeleteConfirm(false)} disabled={isDeleting} className="rounded-lg border border-slate-300 bg-white px-3 py-2">Cancel</button>
                        <button type="button" onClick={() => void handleDeleteResource()} disabled={isDeleting} className="rounded-lg bg-rose-700 px-3 py-2 font-semibold text-white">{isDeleting ? 'Deleting…' : 'Confirm Delete'}</button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-center">
                  <FileText className="mx-auto mb-2 h-9 w-9 text-slate-400" />
                  <p className="text-[13px] font-semibold text-slate-700">No learning material uploaded</p>
                  <p className="mt-1 text-[13px] text-slate-500">Choose a file on the left to upload.</p>
                </div>
              )}

              {existingResource?.hasFile && !uploadInProgress && <p className="rounded-lg bg-slate-50 p-3 text-[13px] text-slate-600">Available for learning. AI questions use the CNE topic only.</p>}
            </section>
          </div>
        </div>

        <footer className="cne-workspace-actions flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5">
          <button type="button" onClick={requestWorkspaceBack} disabled={isSaving || isDeleting} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">Close</button>
          {canModify && (
            <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveOnly}
                disabled={isSaving || loading || !!selectedFile}
                title={selectedFile ? 'Upload the selected file first' : 'Save supplementary notes'}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Save className="h-4 w-4" /> Save
              </button>
              <button
                type="button"
                onClick={handleSaveAndNext}
                disabled={isSaving || loading || !!selectedFile}
                title={selectedFile ? 'Upload the selected file first' : 'Save notes and proceed to Post-Test Questions'}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
              >
                <span>Next: Post-Test Questions</span> <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
    </WorkspacePage>
  );
};
