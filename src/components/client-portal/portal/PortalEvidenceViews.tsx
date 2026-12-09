import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  Inbox,
  Loader2,
  Lock,
  MapPin,
  MessageSquareWarning,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { formatDateTime } from '../../../services/clientPortalService';
import { supabase } from '../../../lib/supabase';
import { sanitizeClientPortalError } from '../../../lib/portalSecurity';
import {
  CLIENT_SUBMISSION_CATEGORY_LABELS,
  CLIENT_SUBMISSION_STATUS_META,
  CONSTRUCTION_STAGE_OPTIONS,
  ClientSubmissionCategory,
  ClientSubmittedEvidenceRecord,
  EvidenceClientReleaseRecord,
  EvidenceWorkflowService,
  RELEASE_STATUS_META,
  StoredMediaAsset,
} from '../../../services/evidenceWorkflowService';
import { StatusText } from '../ClientPortalShared';
import { EvidenceMediaViewer } from '../../evidence/EvidenceMediaViewer';
import { PortalCommonContext } from './portalTypes';

type MediaTypeFilter = 'all' | 'image' | 'video' | 'pdf';

function matchesMediaType(items: StoredMediaAsset[], filter: MediaTypeFilter): boolean {
  if (filter === 'all') return true;
  return (items || []).some((m) => {
    const mime = (m.mime_type || '').toLowerCase();
    const name = (m.file_name || '').toLowerCase();
    if (filter === 'image') return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/i.test(name);
    if (filter === 'video') return mime.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(name);
    if (filter === 'pdf') return mime === 'application/pdf' || /\.pdf$/i.test(name);
    return true;
  });
}

// ==============================================================================
// 1. PROJECT PROGRESS & SITE UPDATES (CLIENT RELEASED EVIDENCE JOURNAL)
// ==============================================================================
export const PortalVerifiedEvidenceView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, onNavigate, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;

  const [loading, setLoading] = useState(true);
  const [releases, setReleases] = useState<EvidenceClientReleaseRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [floorFilter, setFloorFilter] = useState('all');
  const [packageFilter, setPackageFilter] = useState('all');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [ackNotes, setAckNotes] = useState<Record<string, string>>({});
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  const loadReleased = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const rows = await EvidenceWorkflowService.fetchReleasedEvidenceForClient(
          bundle.project.id
        );
        setReleases(rows);
      } catch (err) {
        if (!silent) {
          onError(sanitizeClientPortalError(err, 'Unable to load project progress updates.'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [bundle.project.id, onError]
  );

  useEffect(() => {
    void loadReleased(false);
  }, [loadReleased]);

  // Live sync when Management releases, corrects, or revokes a release for this project
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const channel = supabase
      .channel(`portal-progress-releases-${bundle.project.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'evidence_client_releases',
          filter: `project_id=eq.${bundle.project.id}`,
        },
        () => {
          if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
          realtimeTimerRef.current = setTimeout(() => {
            void loadReleased(true);
          }, 300);
        }
      )
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [bundle.project.id, loadReleased]);

  const stageOptions = useMemo(() => {
    const present = new Set(
      releases
        .map((r) => (r.construction_stage || r.milestone_label || '').trim())
        .filter(Boolean)
    );
    const ordered = CONSTRUCTION_STAGE_OPTIONS.filter((s) => present.has(s));
    const extras = Array.from(present)
      .filter((s) => !CONSTRUCTION_STAGE_OPTIONS.includes(s as (typeof CONSTRUCTION_STAGE_OPTIONS)[number]))
      .sort();
    return [...ordered, ...extras];
  }, [releases]);

  const areaOptions = useMemo(
    () => Array.from(new Set(releases.map((r) => r.area_label).filter(Boolean))).sort(),
    [releases]
  );
  const floorOptions = useMemo(
    () =>
      Array.from(
        new Set(releases.map((r) => r.floor_level).filter((v): v is string => Boolean(v)))
      ).sort(),
    [releases]
  );
  const packageOptions = useMemo(
    () =>
      Array.from(
        new Set(releases.map((r) => r.work_package_label).filter((v): v is string => Boolean(v)))
      ).sort(),
    [releases]
  );

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return releases
      .filter((r) => {
        const effectiveStage = (r.construction_stage || r.milestone_label || '').trim();
        if (stageFilter !== 'all' && effectiveStage !== stageFilter) return false;
        if (areaFilter !== 'all' && r.area_label !== areaFilter) return false;
        if (floorFilter !== 'all' && (r.floor_level || '') !== floorFilter) return false;
        if (packageFilter !== 'all' && (r.work_package_label || '') !== packageFilter) return false;
        if (!matchesMediaType(r.client_media_items || [], mediaTypeFilter)) return false;

        const effectiveDate = r.work_date || new Date(r.released_at).toISOString().slice(0, 10);
        if (dateFrom && effectiveDate < dateFrom) return false;
        if (dateTo && effectiveDate > dateTo) return false;

        if (q) {
          const text = [
            r.release_ref,
            r.client_facing_title,
            r.client_facing_description,
            effectiveStage,
            r.area_label,
            r.floor_level,
            r.milestone_label,
            r.work_package_label,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.released_at).getTime() - new Date(a.released_at).getTime());
  }, [
    releases,
    searchQuery,
    stageFilter,
    areaFilter,
    floorFilter,
    packageFilter,
    mediaTypeFilter,
    dateFrom,
    dateTo,
  ]);

  const handleAcknowledge = async (releaseId: string) => {
    setAcknowledgingId(releaseId);
    try {
      await EvidenceWorkflowService.acknowledgeReleasedEvidence(releaseId, ackNotes[releaseId]);
      onSuccess('Thank you. Your optional acknowledgement of this update has been recorded.');
      await loadReleased(false);
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record acknowledgement.'));
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65] tabular-nums">
            {bundle.project.project_code} · {bundle.project.name}
          </p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Project Progress &amp; Site Updates
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Visual progress journal of site work that has passed Davejoe quality verification and formal client release.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadReleased(false)}
            className="h-9 px-3 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#18b892]' : ''}`} />
            Refresh
          </button>
          {cap.canSubmitRequestsComplaints && (
            <button
              type="button"
              onClick={() => onNavigate('report_concern')}
              className="h-9 px-3.5 rounded-[9px] bg-[#22372a] hover:bg-[#19291f] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquareWarning className="w-3.5 h-3.5 text-[#18b892]" />
              Report a Concern
            </button>
          )}
        </div>
      </div>

      {/* Explicit Separation-of-Concerns Governance Banner */}
      <div className="rounded-[14px] border border-[#d9e5dc] bg-[#f4f9f5] px-4 py-3 text-xs text-[#22372a] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#18b892] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong>Quality &amp; Commercial Separation:</strong> Every visual record shown here has passed internal quality inspection and formal client release approval. Viewing or acknowledging an update records receipt of site progress and does not automatically approve commercial variations or payments.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#646b65] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search progress updates by title, stage, area, or reference..."
              className="w-full h-9 pl-8 pr-3 rounded-[9px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
            />
          </div>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Filter by construction stage"
            className="h-9 px-2.5 rounded-[9px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
          >
            <option value="all">All Construction Stages</option>
            {stageOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            aria-label="Filter by area"
            className="h-9 px-2.5 rounded-[9px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
          >
            <option value="all">All Areas / Rooms</option>
            {areaOptions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          {packageOptions.length > 0 && (
            <select
              value={packageFilter}
              onChange={(e) => setPackageFilter(e.target.value)}
              aria-label="Filter by work package"
              className="h-9 px-2.5 rounded-[9px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
            >
              <option value="all">All Work Packages</option>
              {packageOptions.map((wp) => (
                <option key={wp} value={wp}>
                  {wp}
                </option>
              ))}
            </select>
          )}

          {floorOptions.length > 0 && (
            <select
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value)}
              aria-label="Filter by floor"
              className="h-9 px-2.5 rounded-[9px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
            >
              <option value="all">All Floors</option>
              {floorOptions.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#646b65]">
            <Filter className="w-3 h-3" /> Media &amp; Date:
          </span>
          <select
            value={mediaTypeFilter}
            onChange={(e) => setMediaTypeFilter(e.target.value as MediaTypeFilter)}
            aria-label="Filter by media type"
            className="h-8 px-2.5 rounded-[8px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
          >
            <option value="all">All Media Types</option>
            <option value="image">Photos Only</option>
            <option value="video">Videos Only</option>
            <option value="pdf">PDF Documents Only</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="h-8 px-2.5 rounded-[8px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
          />
          <span className="text-[#646b65]">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="h-8 px-2.5 rounded-[8px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
          />

          {(searchQuery ||
            stageFilter !== 'all' ||
            areaFilter !== 'all' ||
            floorFilter !== 'all' ||
            packageFilter !== 'all' ||
            mediaTypeFilter !== 'all' ||
            dateFrom ||
            dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStageFilter('all');
                setAreaFilter('all');
                setFloorFilter('all');
                setPackageFilter('all');
                setMediaTypeFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="text-xs font-semibold text-[#18b892] hover:underline cursor-pointer ml-auto"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Released Progress Journal Cards (Latest First) */}
      {loading ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-12 flex items-center justify-center gap-2 text-xs text-[#646b65]">
          <Loader2 className="w-5 h-5 animate-spin text-[#18b892]" />
          Loading project progress updates...
        </div>
      ) : filteredReleases.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-10 text-center space-y-2">
          <Camera className="w-9 h-9 text-[#a0a79d] mx-auto" />
          <p className="text-sm font-semibold text-[#1d231e]">
            {releases.length === 0
              ? 'No Project Progress Updates Published Yet'
              : 'No Progress Updates Match Your Filters'}
          </p>
          <p className="text-xs text-[#646b65] max-w-md mx-auto">
            {releases.length === 0
              ? 'Site progress photographs and videos are published here once they pass Davejoe Technical QC inspection and formal client release approval.'
              : 'Adjust or reset your stage, area, work package, or date filters to view available updates.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredReleases.map((rel) => {
            const statusMeta = RELEASE_STATUS_META[rel.release_status] || {
              label: 'Released to Client',
              tone: 'emerald' as const,
            };
            const effectiveStage = rel.construction_stage || rel.milestone_label || 'Site Progress';
            const isBusy = acknowledgingId === rel.id;

            return (
              <article
                key={rel.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0f1ea] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-bold uppercase tracking-wider text-[#18b892]">
                        {effectiveStage}
                      </span>
                      <span className="text-[#c5cbc0]">&middot;</span>
                      <span className="font-mono text-[#646b65] tabular-nums">
                        {rel.release_ref} · v{rel.release_version}
                      </span>
                      <span className="text-[#c5cbc0]">&middot;</span>
                      <span className="text-[#646b65] tabular-nums">
                        Published {formatDateTime(rel.released_at)}
                      </span>
                    </div>

                    <h2 className="font-['Playfair_Display',Georgia,serif] text-lg sm:text-xl font-medium text-[#1d231e]">
                      {rel.client_facing_title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4c564f] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#18b892]" />
                        <span>
                          <strong className="text-[#1d231e]">{rel.area_label}</strong>
                          {rel.floor_level ? ` · ${rel.floor_level}` : ''}
                        </span>
                      </span>
                      {rel.work_package_label && (
                        <span>
                          &middot; Work Package:{' '}
                          <strong className="text-[#1d231e]">{rel.work_package_label}</strong>
                        </span>
                      )}
                      {rel.work_date && (
                        <span className="inline-flex items-center gap-1">
                          &middot; <Calendar className="w-3.5 h-3.5 text-[#646b65]" /> Work Date:{' '}
                          <strong className="text-[#1d231e]">{rel.work_date}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <StatusText label={statusMeta.label} tone={statusMeta.tone} />
                </div>

                {rel.release_status === 'corrected' && rel.release_reason_note && (
                  <div className="rounded-[10px] border border-[#d6e4ee] bg-[#f4f8fb] px-3.5 py-2.5 text-xs text-[#23435a]">
                    <strong>Update Note:</strong> {rel.release_reason_note}
                  </div>
                )}

                <p className="text-xs sm:text-sm text-[#323a34] leading-relaxed whitespace-pre-line">
                  {rel.client_facing_description}
                </p>

                {/* Grouped Verified Photos & Videos (released-client-evidence bucket only) */}
                <EvidenceMediaViewer
                  items={rel.client_media_items || []}
                  variant="gallery"
                  showVaultBadges={false}
                  emptyText="No media attachments included in this release."
                />

                {/* Optional Client Acknowledgement */}
                <div className="pt-3 border-t border-[#f0f1ea] flex flex-wrap items-center justify-between gap-3">
                  {rel.client_acknowledged ? (
                    <div className="flex items-center gap-2 text-xs text-[#22372a]">
                      <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0" />
                      <span>
                        Acknowledged by{' '}
                        <strong>{rel.client_acknowledged_by_name || 'Authorized Contact'}</strong>
                        {rel.client_acknowledged_at
                          ? ` on ${formatDateTime(rel.client_acknowledged_at)}`
                          : ''}
                        {rel.client_acknowledgement_note
                          ? ` — "${rel.client_acknowledgement_note}"`
                          : ''}
                      </span>
                    </div>
                  ) : cap.isReadOnly ? (
                    <span className="text-[11px] text-[#646b65]">
                      Read-only observer view (optional acknowledgement reserved for project representatives).
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto flex-1 justify-between">
                      <div className="flex-1 min-w-[200px]">
                        <input
                          type="text"
                          value={ackNotes[rel.id] || ''}
                          onChange={(e) =>
                            setAckNotes((prev) => ({ ...prev, [rel.id]: e.target.value }))
                          }
                          placeholder="Optional note (acknowledgement does not equate to variation approval)"
                          className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAcknowledge(rel.id)}
                        className="h-9 px-3.5 rounded-[9px] border border-[#22372a] bg-white hover:bg-[#22372a] hover:text-white text-[#22372a] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Acknowledge Project Update
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 2. REPORT A CONCERN (CLIENT EVIDENCE & CONFIDENTIAL MANAGEMENT COMPLAINT)
// ==============================================================================
export const PortalReportConcernView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, userId, actorName, onNavigate, onRefresh, onSuccess, onError } =
    ctx;
  const cap = dashboardProfile.capabilities;

  const [category, setCategory] = useState<ClientSubmissionCategory>('site_concern');
  const [urgency, setUrgency] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [areaLabel, setAreaLabel] = useState('');
  const [floorLevel, setFloorLevel] = useState('');
  const [workPackageId, setWorkPackageId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isConfidential, setIsConfidential] = useState(false);
  const [subjectUserId, setSubjectUserId] = useState('');
  const [subjectDescription, setSubjectDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [staffOptions, setStaffOptions] = useState<
    { id: string; display_name: string; role_label: string }[]
  >([]);
  const [submitting, setSubmitting] = useState(false);

  const effectiveConfidential = isConfidential || category === 'confidential_complaint';

  useEffect(() => {
    let active = true;
    async function loadStaff() {
      if (!effectiveConfidential) return;
      const list = await EvidenceWorkflowService.fetchInternalStaffForSubjectSelection(
        bundle.project.id
      );
      if (active) setStaffOptions(list);
    }
    void loadStaff();
    return () => {
      active = false;
    };
  }, [effectiveConfidential, bundle.project.id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length > 0) {
      setFiles((prev) => [...prev, ...picked]);
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cap.canSubmitRequestsComplaints) {
      onError('Your current project access is read-only and cannot submit concerns.');
      return;
    }
    if (!areaLabel.trim() || !title.trim() || !description.trim()) {
      onError('Please provide the affected area, subject title, and detailed description.');
      return;
    }

    setSubmitting(true);
    try {
      let attachments: StoredMediaAsset[] = [];
      if (files.length > 0) {
        attachments = await EvidenceWorkflowService.uploadClientSubmissionFiles(
          bundle.project.id,
          userId,
          files,
          effectiveConfidential,
          actorName
        );
      }

      const created = await EvidenceWorkflowService.submitClientConcernEvidence({
        projectId: bundle.project.id,
        areaLabel: areaLabel.trim(),
        category,
        title: title.trim(),
        description: description.trim(),
        urgency,
        attachments,
        workPackageId: workPackageId || null,
        floorLevel: floorLevel.trim() || null,
        isConfidential: effectiveConfidential,
        subjectUserId: effectiveConfidential && subjectUserId ? subjectUserId : null,
        subjectDescription:
          effectiveConfidential && subjectDescription.trim()
            ? subjectDescription.trim()
            : null,
      });

      setAreaLabel('');
      setFloorLevel('');
      setWorkPackageId('');
      setTitle('');
      setDescription('');
      setIsConfidential(false);
      setSubjectUserId('');
      setSubjectDescription('');
      setFiles([]);

      await onRefresh();
      onSuccess(
        `Submission ${created.submission_ref} recorded${
          effectiveConfidential ? ' confidentially for Davejoe Management Leadership review' : ''
        }.`
      );
      onNavigate('my_submissions');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit your concern.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Report a Concern or Submit Evidence
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Upload site photos, videos, or documents to flag an observation, defect, or confidential management complaint.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('my_submissions')}
          className="h-9 px-3.5 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Inbox className="w-3.5 h-3.5 text-[#18b892]" />
          Track My Submissions
        </button>
      </div>

      {!cap.canSubmitRequestsComplaints ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center space-y-2">
          <Lock className="w-8 h-8 text-[#a0a79d] mx-auto" />
          <p className="text-sm font-semibold text-[#1d231e]">Read-Only Observer Access</p>
          <p className="text-xs text-[#646b65] max-w-md mx-auto">
            Your project contact designation permits monitoring released updates and tracking submissions, but concern submissions are reserved for authorized client representatives.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-5 shadow-2xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
                Concern Category *
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as ClientSubmissionCategory;
                  setCategory(val);
                  if (val === 'confidential_complaint') setIsConfidential(true);
                }}
                className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-white text-xs font-medium text-[#1d231e]"
              >
                {(Object.keys(CLIENT_SUBMISSION_CATEGORY_LABELS) as ClientSubmissionCategory[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {CLIENT_SUBMISSION_CATEGORY_LABELS[key]}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
                Urgency Level *
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as 'low' | 'normal' | 'high' | 'urgent')}
                className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-white text-xs font-medium text-[#1d231e]"
              >
                <option value="low">Low — General Observation</option>
                <option value="normal">Normal — Standard Review</option>
                <option value="high">High — Needs Prompt Attention</option>
                <option value="urgent">Urgent — Immediate Escalation</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
                Affected Area / Room *
              </label>
              <input
                type="text"
                required
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                placeholder="e.g. Master Suite, Kitchen Ceiling"
                className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
                Floor / Zone
              </label>
              <input
                type="text"
                value={floorLevel}
                onChange={(e) => setFloorLevel(e.target.value)}
                placeholder="e.g. First Floor, Wing B"
                className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
                Work Package (Optional)
              </label>
              <select
                value={workPackageId}
                onChange={(e) => setWorkPackageId(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-white text-xs text-[#1d231e]"
              >
                <option value="">Not tied to a specific package</option>
                {bundle.workPackages.map((wp) => (
                  <option key={wp.id} value={wp.id}>
                    {wp.package_code} — {wp.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
              Subject Summary *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Brief summary of the observation, concern, or evidence"
              className="w-full h-10 px-3 rounded-[10px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1d231e] mb-1.5">
              Detailed Explanation *
            </label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what was observed, when it occurred, and what outcome or clarification you expect."
              className="w-full p-3 rounded-[10px] border border-[#d6d9ce] bg-[#fcfcf9] text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
            />
          </div>

          {/* Confidential Management Routing */}
          <div
            className={`rounded-[12px] border p-4 space-y-3 transition-colors ${
              effectiveConfidential
                ? 'border-rose-200 bg-rose-50/50'
                : 'border-[#e5e7dd] bg-[#f8f8f4]'
            }`}
          >
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveConfidential}
                disabled={category === 'confidential_complaint'}
                onChange={(e) => setIsConfidential(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#18b892]"
              />
              <div className="space-y-1">
                <span className="text-xs font-bold text-[#1d231e] flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                  Route Confidentially to Davejoe Management Leadership Only
                </span>
                <p className="text-[11px] text-[#4c564f] leading-relaxed">
                  Confidential submissions and all attached files are stored in isolated confidential storage, visible only to Management Leadership and strictly hidden from site personnel and any named staff member.
                </p>
              </div>
            </label>

            {effectiveConfidential && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-rose-200/70">
                <div>
                  <label className="block text-[11px] font-semibold text-[#1d231e] mb-1">
                    Named Staff Member Involved (Optional)
                  </label>
                  <select
                    value={subjectUserId}
                    onChange={(e) => setSubjectUserId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-[9px] border border-rose-200 bg-white text-xs text-[#1d231e]"
                  >
                    <option value="">Not specified / Describe below</option>
                    {staffOptions.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.display_name} ({st.role_label})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#1d231e] mb-1">
                    Subject Role / Name Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={subjectDescription}
                    onChange={(e) => setSubjectDescription(e.target.value)}
                    placeholder="e.g. Site personnel name or trade role"
                    className="w-full h-9 px-2.5 rounded-[9px] border border-rose-200 bg-white text-xs text-[#1d231e]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Supporting Files */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#1d231e]">
              Supporting Photos, Videos, or Documents (Optional)
            </label>
            <label className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#cdd4c4] bg-[#fcfcf9] hover:bg-[#f2f3ed] p-5 cursor-pointer transition-colors">
              <Upload className="w-5 h-5 text-[#18b892] mb-1.5" />
              <span className="text-xs font-semibold text-[#1d231e]">
                Click to attach photos, videos, or PDFs
              </span>
              <span className="text-[11px] text-[#646b65] mt-0.5">
                {effectiveConfidential
                  ? 'Encrypted upload to Confidential Case Evidence vault'
                  : 'Secure upload to Client Portal Evidence storage'}
              </span>
              <input
                type="file"
                multiple
                accept="image/*,video/*,audio/*,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {files.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {files.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#edf2e8] text-xs text-[#22372a] font-medium"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#18b892]" />
                    <span className="max-w-[200px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#4c564f] hover:text-rose-700 cursor-pointer"
                      aria-label={`Remove ${f.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-[10px] bg-[#18b892] hover:bg-[#149e7e] text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {effectiveConfidential ? 'Submit Confidential Report' : 'Submit Concern & Evidence'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

// ==============================================================================
// 3. MY SUBMISSIONS (LIFECYCLE TRACKING & CLARIFICATION REPLY FLOW)
// ==============================================================================
export const PortalMySubmissionsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, userId, actorName, onNavigate, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;

  const [loading, setLoading] = useState(true);
  const [submissions, setSubmissions] = useState<ClientSubmittedEvidenceRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'clarification' | 'resolved'>('all');
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [replyFiles, setReplyFiles] = useState<Record<string, File[]>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await EvidenceWorkflowService.fetchClientSubmissionsForPortal(bundle.project.id);
      setSubmissions(rows);
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to load your submitted concerns.'));
    } finally {
      setLoading(false);
    }
  }, [bundle.project.id, onError]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const filtered = useMemo(() => {
    return submissions.filter((s) => {
      if (statusFilter === 'clarification') return s.workflow_status === 'clarification_requested';
      if (statusFilter === 'resolved') {
        return s.workflow_status === 'resolved' || s.workflow_status === 'closed';
      }
      if (statusFilter === 'open') {
        return s.workflow_status !== 'resolved' && s.workflow_status !== 'closed';
      }
      return true;
    });
  }, [submissions, statusFilter]);

  const handleReplySubmit = async (sub: ClientSubmittedEvidenceRecord) => {
    const reply = (replyTexts[sub.id] || '').trim();
    const extraFiles = replyFiles[sub.id] || [];
    if (!reply && extraFiles.length === 0) {
      onError('Please enter your clarification response or attach supporting evidence.');
      return;
    }

    setReplyingId(sub.id);
    try {
      let uploaded: StoredMediaAsset[] = [];
      if (extraFiles.length > 0) {
        uploaded = await EvidenceWorkflowService.uploadClientSubmissionFiles(
          sub.project_id,
          userId,
          extraFiles,
          sub.is_confidential,
          actorName
        );
      }

      await EvidenceWorkflowService.replyClientSubmission({
        submissionId: sub.id,
        replyText: reply || 'Attached supporting clarification evidence.',
        additionalAttachments: uploaded,
      });

      setReplyTexts((prev) => ({ ...prev, [sub.id]: '' }));
      setReplyFiles((prev) => ({ ...prev, [sub.id]: [] }));
      onSuccess(`Clarification response submitted for ${sub.submission_ref}.`);
      await loadSubmissions();
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit clarification reply.'));
    } finally {
      setReplyingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            My Submissions &amp; Case Status
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Live tracking for client concerns, attached evidence, Davejoe review responses, and clarification requests.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSubmissions()}
            className="h-9 px-3 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#18b892]' : ''}`} />
            Refresh
          </button>
          {cap.canSubmitRequestsComplaints && (
            <button
              type="button"
              onClick={() => onNavigate('report_concern')}
              className="h-9 px-3.5 rounded-[9px] bg-[#18b892] hover:bg-[#149e7e] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquareWarning className="w-3.5 h-3.5" />
              New Concern / Evidence
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { key: 'all', label: `All (${submissions.length})` },
          {
            key: 'open',
            label: `Active (${
              submissions.filter(
                (s) => s.workflow_status !== 'resolved' && s.workflow_status !== 'closed'
              ).length
            })`,
          },
          {
            key: 'clarification',
            label: `Clarification Requested (${
              submissions.filter((s) => s.workflow_status === 'clarification_requested').length
            })`,
          },
          {
            key: 'resolved',
            label: `Resolved / Closed (${
              submissions.filter(
                (s) => s.workflow_status === 'resolved' || s.workflow_status === 'closed'
              ).length
            })`,
          },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setStatusFilter(t.key as typeof statusFilter)}
            className={`px-3 py-1.5 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
              statusFilter === t.key
                ? 'bg-[#22372a] text-white'
                : 'bg-white border border-[#e5e7dd] text-[#4c564f] hover:bg-[#f2f3ed]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-12 flex items-center justify-center gap-2 text-xs text-[#646b65]">
          <Loader2 className="w-5 h-5 animate-spin text-[#18b892]" />
          Loading your submissions...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-10 text-center space-y-2">
          <Inbox className="w-9 h-9 text-[#a0a79d] mx-auto" />
          <p className="text-sm font-semibold text-[#1d231e]">No Submissions Found</p>
          <p className="text-xs text-[#646b65] max-w-md mx-auto">
            Concerns, defect reports, and supporting evidence you submit on this project will appear here with live review status updates.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((sub) => {
            const meta = CLIENT_SUBMISSION_STATUS_META[sub.workflow_status] || {
              label: sub.workflow_status,
              tone: 'slate' as const,
            };
            const isReplying = replyingId === sub.id;

            return (
              <div
                key={sub.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0f1ea] pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#646b65]">
                      <span>{sub.submission_ref}</span>
                      <span>&middot;</span>
                      <span>
                        {CLIENT_SUBMISSION_CATEGORY_LABELS[sub.category] || sub.category}
                      </span>
                      <span>&middot;</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatDateTime(sub.created_at)}
                      </span>
                      {sub.is_confidential && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-sans font-semibold border border-rose-200">
                          <Lock className="w-3 h-3" /> Confidential Management Case
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-[#1d231e]">{sub.title}</h2>
                    <p className="text-xs text-[#646b65]">
                      Area: <strong className="text-[#1d231e]">{sub.area_label}</strong>
                      {sub.floor_level ? ` · ${sub.floor_level}` : ''}
                      {` · Urgency: ${sub.urgency.toUpperCase()}`}
                    </p>
                  </div>

                  <StatusText label={meta.label} tone={meta.tone} />
                </div>

                <p className="text-xs sm:text-sm text-[#323a34] leading-relaxed whitespace-pre-line">
                  {sub.description}
                </p>

                {sub.attachments && sub.attachments.length > 0 && (
                  <EvidenceMediaViewer items={sub.attachments} />
                )}

                {sub.client_response_note && (
                  <div className="rounded-[10px] border border-[#d9e5dc] bg-[#f4f9f5] p-3.5 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#22372a]">
                      Davejoe Review Response
                    </p>
                    <p className="text-xs text-[#1d231e] whitespace-pre-line">
                      {sub.client_response_note}
                    </p>
                  </div>
                )}

                {sub.resolution_summary && (
                  <div className="rounded-[10px] border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                      Resolution Summary
                    </p>
                    <p className="text-xs text-emerald-950 whitespace-pre-line">
                      {sub.resolution_summary}
                    </p>
                  </div>
                )}

                {sub.workflow_status === 'clarification_requested' &&
                  cap.canSubmitRequestsComplaints && (
                    <div className="rounded-[12px] border border-amber-200 bg-amber-50/50 p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        Clarification Requested — Reply or Attach Supporting Media
                      </div>
                      <textarea
                        rows={3}
                        value={replyTexts[sub.id] || ''}
                        onChange={(e) =>
                          setReplyTexts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                        }
                        placeholder="Provide additional context or answer Davejoe's clarification question..."
                        className="w-full p-2.5 rounded-[9px] border border-amber-200 bg-white text-xs text-[#1d231e] focus:outline-none focus:border-[#18b892]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-amber-300 bg-white hover:bg-amber-50 text-xs font-semibold text-amber-900 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          Attach Files ({(replyFiles[sub.id] || []).length})
                          <input
                            type="file"
                            multiple
                            accept="image/*,video/*,audio/*,.pdf"
                            onChange={(e) => {
                              const picked = Array.from(e.target.files || []);
                              if (picked.length > 0) {
                                setReplyFiles((prev) => ({
                                  ...prev,
                                  [sub.id]: [...(prev[sub.id] || []), ...picked],
                                }));
                              }
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>

                        <button
                          type="button"
                          disabled={isReplying}
                          onClick={() => void handleReplySubmit(sub)}
                          className="h-9 px-4 rounded-[9px] bg-[#22372a] hover:bg-[#19291f] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {isReplying ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5 text-[#18b892]" />
                          )}
                          Send Clarification Reply
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
