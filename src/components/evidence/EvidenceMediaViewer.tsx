import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Lock,
  Play,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
  EvidenceWorkflowService,
  INTERNAL_EVIDENCE_BUCKET,
  RELEASED_EVIDENCE_BUCKET,
  StoredMediaAsset,
} from '../../services/evidenceWorkflowService';

interface EvidenceMediaViewerProps {
  items: StoredMediaAsset[];
  emptyText?: string;
  selectable?: boolean;
  selectedPaths?: string[];
  onToggleSelect?: (asset: StoredMediaAsset) => void;
  variant?: 'grid' | 'thumbnails' | 'gallery';
  showVaultBadges?: boolean;
  maxThumbnails?: number;
}

export const EvidenceMediaViewer: React.FC<EvidenceMediaViewerProps> = ({
  items,
  emptyText,
  selectable = false,
  selectedPaths = [],
  onToggleSelect,
  variant = 'grid',
  showVaultBadges = true,
  maxThumbnails,
}) => {
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const next: Record<string, string> = {};
      await Promise.all(
        (items || []).map(async (item) => {
          if (!item?.storage_path) return;
          const url = await EvidenceWorkflowService.getSignedMediaUrl(
            item.bucket_id,
            item.storage_path,
            3600
          );
          if (url) next[item.storage_path] = url;
        })
      );
      if (active) setSignedUrls(next);
    }
    if (items && items.length > 0) {
      void load();
    } else {
      setSignedUrls({});
    }
    return () => {
      active = false;
    };
  }, [items]);

  useEffect(() => {
    if (previewIndex === null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewIndex(null);
      } else if (e.key === 'ArrowRight' && items.length > 1) {
        setPreviewIndex((prev) => (prev === null ? null : (prev + 1) % items.length));
      } else if (e.key === 'ArrowLeft' && items.length > 1) {
        setPreviewIndex((prev) =>
          prev === null ? null : (prev - 1 + items.length) % items.length
        );
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [previewIndex, items.length]);

  if (!items || items.length === 0) {
    return emptyText ? <p className="text-xs text-slate-500">{emptyText}</p> : null;
  }

  const previewItem =
    previewIndex !== null && items[previewIndex]
      ? {
          item: items[previewIndex],
          url: signedUrls[items[previewIndex].storage_path] || '',
        }
      : null;

  const visibleItems =
    typeof maxThumbnails === 'number' && maxThumbnails > 0
      ? items.slice(0, maxThumbnails)
      : items;
  const overflowCount =
    typeof maxThumbnails === 'number' && items.length > maxThumbnails
      ? items.length - maxThumbnails
      : 0;

  return (
    <>
      {variant === 'thumbnails' ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {visibleItems.map((item, idx) => {
            const url = signedUrls[item.storage_path];
            const isImage = item.mime_type?.startsWith('image/');
            const isVideo = item.mime_type?.startsWith('video/');
            const isLastOverflow = overflowCount > 0 && idx === visibleItems.length - 1;

            return (
              <button
                key={`${item.storage_path}-${idx}`}
                type="button"
                onClick={() => url && setPreviewIndex(idx)}
                className="group relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-100 border border-slate-200 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#18b892]"
              >
                {isImage && url ? (
                  <img
                    src={url}
                    alt={item.file_name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : isVideo && url ? (
                  <div className="relative w-full h-full bg-slate-900 flex items-center justify-center">
                    <video
                      src={url}
                      preload="metadata"
                      muted
                      playsInline
                      className="w-full h-full object-cover opacity-80"
                    />
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="w-8 h-8 rounded-full bg-slate-950/70 text-white flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 text-slate-500">
                    {isVideo ? (
                      <Film className="w-5 h-5" />
                    ) : isImage ? (
                      <ImageIcon className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                    <span className="text-[10px] mt-1 truncate max-w-full px-1">
                      {item.file_name}
                    </span>
                  </div>
                )}

                {isLastOverflow && (
                  <div className="absolute inset-0 bg-slate-950/65 text-white flex items-center justify-center text-xs font-bold tabular-nums">
                    +{overflowCount} more
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : variant === 'gallery' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">
          {items.map((item, idx) => {
            const url = signedUrls[item.storage_path];
            const isImage = item.mime_type?.startsWith('image/');
            const isVideo = item.mime_type?.startsWith('video/');

            return (
              <div
                key={`${item.storage_path}-${idx}`}
                className="group rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                  {isImage && url ? (
                    <button
                      type="button"
                      onClick={() => setPreviewIndex(idx)}
                      className="w-full h-full cursor-pointer block"
                    >
                      <img
                        src={url}
                        alt={item.caption || item.file_name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    </button>
                  ) : isVideo && url ? (
                    <video
                      src={url}
                      controls
                      preload="metadata"
                      playsInline
                      className="w-full h-full object-cover bg-slate-950"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-500 p-4">
                      {isVideo ? (
                        <Film className="w-6 h-6" />
                      ) : isImage ? (
                        <ImageIcon className="w-6 h-6" />
                      ) : (
                        <FileText className="w-6 h-6" />
                      )}
                      <span className="text-xs font-medium truncate max-w-full">
                        {item.file_name}
                      </span>
                    </div>
                  )}
                </div>
                <div className="px-3 py-2 flex items-center justify-between gap-2 border-t border-slate-100 bg-white">
                  <p className="text-xs font-medium text-slate-700 truncate">
                    {item.caption || item.file_name}
                  </p>
                  {url && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewIndex(idx)}
                        className="text-[11px] font-semibold text-[#18b892] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" /> View
                      </button>
                      <a
                        href={url}
                        download={item.file_name}
                        className="text-[11px] text-slate-500 hover:text-slate-800 inline-flex items-center"
                        aria-label={`Download ${item.file_name}`}
                      >
                        <Download className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-2">
          {items.map((item, idx) => {
            const url = signedUrls[item.storage_path];
            const isImage = item.mime_type?.startsWith('image/');
            const isVideo = item.mime_type?.startsWith('video/');
            const isAudio = item.mime_type?.startsWith('audio/');
            const isInternal = item.bucket_id === INTERNAL_EVIDENCE_BUCKET;
            const isReleased = item.bucket_id === RELEASED_EVIDENCE_BUCKET;
            const isConfidential = item.bucket_id === CONFIDENTIAL_CASE_EVIDENCE_BUCKET;
            const selected = selectedPaths.includes(item.storage_path);

            return (
              <div
                key={`${item.storage_path}-${idx}`}
                className={`group rounded-xl border bg-white overflow-hidden flex items-center gap-2.5 p-2 transition-colors ${
                  selected
                    ? 'border-[#18b892] bg-[#18b892]/5'
                    : isConfidential
                      ? 'border-rose-200'
                      : 'border-slate-200'
                }`}
              >
                {selectable && onToggleSelect && (
                  <button
                    type="button"
                    onClick={() => onToggleSelect(item)}
                    aria-label={`Select ${item.file_name}`}
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                      selected
                        ? 'bg-[#18b892] border-[#18b892] text-white'
                        : 'bg-white border-slate-300 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                  </button>
                )}

                {isImage && url ? (
                  <button
                    type="button"
                    onClick={() => setPreviewIndex(idx)}
                    className="w-12 h-12 rounded-lg shrink-0 bg-slate-100 overflow-hidden cursor-pointer border border-slate-100"
                  >
                    <img
                      src={url}
                      alt={item.file_name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => url && setPreviewIndex(idx)}
                    className={`w-11 h-11 rounded-lg shrink-0 flex items-center justify-center ${
                      url ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isConfidential
                        ? 'bg-rose-50 text-rose-600'
                        : isReleased
                          ? 'bg-emerald-50 text-[#18b892]'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {isVideo ? (
                      <Film className="w-4 h-4" />
                    ) : isAudio ? (
                      <Volume2 className="w-4 h-4" />
                    ) : isImage ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 truncate">{item.file_name}</p>
                  {showVaultBadges && (
                    <div className="flex items-center gap-2 mt-0.5 text-[10px]">
                      {isInternal && (
                        <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                          <Lock className="w-2.5 h-2.5" /> Internal Vault
                        </span>
                      )}
                      {isReleased && (
                        <span className="inline-flex items-center gap-0.5 text-[#18b892] font-medium">
                          <ShieldCheck className="w-2.5 h-2.5" /> Released Copy
                        </span>
                      )}
                      {isConfidential && (
                        <span className="inline-flex items-center gap-0.5 text-rose-700 font-medium">
                          <Lock className="w-2.5 h-2.5" /> Confidential Vault
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex items-center gap-2.5 mt-1">
                    {url ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewIndex(idx)}
                          className="text-[11px] font-semibold text-[#18b892] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> Preview
                        </button>
                        <a
                          href={url}
                          download={item.file_name}
                          className="text-[11px] text-slate-500 hover:text-slate-800 inline-flex items-center gap-0.5"
                        >
                          <Download className="w-3 h-3" /> Save
                        </a>
                      </>
                    ) : (
                      <span className="text-[10px] text-slate-400">Private storage link</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewItem && previewItem.url && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewIndex(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                  {previewItem.item.bucket_id === CONFIDENTIAL_CASE_EVIDENCE_BUCKET && (
                    <Lock className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  )}
                  <span className="truncate">{previewItem.item.file_name}</span>
                  {items.length > 1 && previewIndex !== null && (
                    <span className="text-xs font-normal text-slate-400 tabular-nums shrink-0">
                      ({previewIndex + 1} / {items.length})
                    </span>
                  )}
                </p>
                {previewItem.item.caption && (
                  <p className="text-xs text-slate-500 truncate">{previewItem.item.caption}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {items.length > 1 && previewIndex !== null && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewIndex((previewIndex - 1 + items.length) % items.length)
                      }
                      aria-label="Previous asset"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewIndex((previewIndex + 1) % items.length)}
                      aria-label="Next asset"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <a
                  href={previewItem.url}
                  download={previewItem.item.file_name}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewIndex(null)}
                  aria-label="Close preview"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-50 overflow-auto flex-1 flex items-center justify-center">
              {previewItem.item.mime_type?.startsWith('image/') ? (
                <img
                  src={previewItem.url}
                  alt={previewItem.item.file_name}
                  className="max-h-[72vh] max-w-full rounded-lg object-contain"
                />
              ) : previewItem.item.mime_type?.startsWith('video/') ? (
                <video
                  src={previewItem.url}
                  controls
                  preload="metadata"
                  playsInline
                  className="max-h-[72vh] max-w-full rounded-lg"
                />
              ) : previewItem.item.mime_type?.startsWith('audio/') ? (
                <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 p-6 space-y-3 text-center">
                  <Volume2 className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs font-medium text-slate-700">{previewItem.item.file_name}</p>
                  <audio src={previewItem.url} controls className="w-full" />
                </div>
              ) : (
                <iframe
                  src={previewItem.url}
                  title={previewItem.item.file_name}
                  className="w-full h-[72vh] rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
