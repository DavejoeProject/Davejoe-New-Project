import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileUp,
  History,
  LayoutGrid,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Table2,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import {
  ClientPortalService,
  PortalProjectSummary,
  formatDateTime,
} from '../../services/clientPortalService';
import {
  AUDIENCE_SCOPE_LABELS,
  CONSTRUCTION_STAGE_OPTIONS,
  EVIDENCE_CATEGORY_LABELS,
  EvidenceCategory,
  EvidenceClientReleaseRecord,
  EvidenceVerificationRecord,
  EvidenceWorkflowService,
  ProjectEvidenceRecord,
  QC_DECISION_META,
  RELEASE_STATUS_META,
  StoredMediaAsset,
  canActorReleaseEvidence,
  canActorVerifyEvidence,
  inferConstructionStage,
  resolveProjectClientName,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { HelpTip } from '../help/HelpTip';
import { EvidenceInspectVerifyModal } from './EvidenceInspectVerifyModal';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';
import { EvidenceReleaseModal } from './EvidenceReleaseModal';

interface EvidenceRegisterModuleProps {
  fixedProjectId?: string;
}

type QcDerivedStatus =
  | 'pending_qc'
  | 'qc_verified'
  | 'qc_rejected'
  | 'additional_evidence_requested'
  | 'corrective_work_requested';

type ClientReleaseDerivedStatus =
  | 'ready_for_release'
  | 'released_to_client'
  | 'release_revoked'
  | 'not_eligible';

function deriveQcStatus(item: ProjectEvidenceRecord): {
  key: QcDerivedStatus;
  label: string;
  tone: 'amber' | 'emerald' | 'rose' | 'sky';
} {
  switch (item.workflow_status) {
    case 'qc_verified':
    case 'released_to_client':
    case 'withdrawn_from_client':
      return { key: 'qc_verified', label: 'QC Verified', tone: 'emerald' };
    case 'qc_rejected':
      return { key: 'qc_rejected', label: 'QC Rejected', tone: 'rose' };
    case 'additional_evidence_requested':
      return { key: 'additional_evidence_requested', label: 'More Evidence', tone: 'amber' };
    case 'corrective_work_requested':
      return { key: 'corrective_work_requested', label: 'Corrective Work', tone: 'rose' };
    case 'internal_pending_verification':
    default:
      return { key: 'pending_qc', label: 'Pending QC', tone: 'amber' };
  }
}

function deriveClientReleaseStatus(
  item: ProjectEvidenceRecord,
  activeRelease?: EvidenceClientReleaseRecord | null,
  latestRelease?: EvidenceClientReleaseRecord | null
): {
  key: ClientReleaseDerivedStatus;
  label: string;
  tone: 'emerald' | 'sky' | 'slate' | 'amber';
} {
  if (
    item.workflow_status === 'released_to_client' ||
    (activeRelease && activeRelease.is_active_release)
  ) {
    return { key: 'released_to_client', label: 'Released to Client', tone: 'emerald' };
  }
  if (
    item.workflow_status === 'withdrawn_from_client' ||
    latestRelease?.release_status === 'withdrawn'
  ) {
    return { key: 'release_revoked', label: 'Release Revoked', tone: 'slate' };
  }
  if (item.workflow_status === 'qc_verified') {
    return { key: 'ready_for_release', label: 'Ready for Client Release', tone: 'sky' };
  }
  return { key: 'not_eligible', label: 'Not Eligible (Internal)', tone: 'amber' };
}

export const EvidenceRegisterModule: React.FC<EvidenceRegisterModuleProps> = ({
  fixedProjectId,
}) => {
  const { user, profile, currentRoleKey, hasPermission } = useAuth();
  const canUploadEvidence = hasPermission('evidence.upload');
  const canVerifyEvidence = hasPermission('evidence.qc_verify');
  const canReleaseEvidence = hasPermission('evidence.release');

  const actorName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email ||
    'Site Staff';

  const [activeTab, setActiveTab] = useState<'register' | 'releases'>('register');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [loading, setLoading] = useState(true);

  const [projects, setProjects] = useState<PortalProjectSummary[]>([]);
  const [workPackagesDir, setWorkPackagesDir] = useState<
    { id: string; project_id: string; package_code: string; title: string; floor_level?: string | null }[]
  >([]);
  const [formWorkPackages, setFormWorkPackages] = useState<
    { id: string; package_code: string; title: string; floor_level?: string | null }[]
  >([]);

  const [evidenceList, setEvidenceList] = useState<ProjectEvidenceRecord[]>([]);
  const [verifications, setVerifications] = useState<EvidenceVerificationRecord[]>([]);
  const [releases, setReleases] = useState<EvidenceClientReleaseRecord[]>([]);

  // Comprehensive Filters
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(fixedProjectId || '');
  const [clientFilter, setClientFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [workPackageFilter, setWorkPackageFilter] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<string>('');
  const [qcStatusFilter, setQcStatusFilter] = useState<string>('all');
  const [releaseStatusFilter, setReleaseStatusFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Preserved Internal Evidence Upload Form State
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [formProjectId, setFormProjectId] = useState(fixedProjectId || '');
  const [workPackageId, setWorkPackageId] = useState('');
  const [areaLabel, setAreaLabel] = useState('');
  const [floorLevel, setFloorLevel] = useState('');
  const [milestoneLabel, setMilestoneLabel] = useState('');
  const [workActivity, setWorkActivity] = useState('');
  const [evidenceCategory, setEvidenceCategory] = useState<EvidenceCategory>('site_progress');
  const [constructionStage, setConstructionStage] = useState<string>(() =>
    inferConstructionStage('site_progress', '')
  );
  const [stageManuallyEdited, setStageManuallyEdited] = useState(false);
  const [title, setTitle] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [capturedDateTime, setCapturedDateTime] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Interactive Modals
  const [inspectTarget, setInspectTarget] = useState<ProjectEvidenceRecord | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<ProjectEvidenceRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<EvidenceClientReleaseRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  // Resubmission Modal State
  const [resubmitTarget, setResubmitTarget] = useState<ProjectEvidenceRecord | null>(null);
  const [resubmitFiles, setResubmitFiles] = useState<File[]>([]);
  const [resubmitNotes, setResubmitNotes] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError(null);
      try {
        const pid = fixedProjectId || selectedProjectFilter || undefined;
        const [projList, evList, verList, relList, wpDir] = await Promise.all([
          ClientPortalService.getAllProjectsSummary(),
          EvidenceWorkflowService.fetchProjectEvidenceRegister(pid),
          EvidenceWorkflowService.fetchProjectVerificationRecords(pid),
          EvidenceWorkflowService.fetchClientReleasesInternal(pid),
          EvidenceWorkflowService.fetchWorkPackagesDirectory(pid),
        ]);
        setProjects(projList);
        setEvidenceList(evList);
        setVerifications(verList);
        setReleases(relList);
        setWorkPackagesDir(wpDir);

        if (!fixedProjectId && !formProjectId && projList.length > 0) {
          setFormProjectId(projList[0].id);
        }
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || 'Unable to load internal evidence register.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fixedProjectId, selectedProjectFilter, formProjectId]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Single deduplicated realtime subscription across evidence, QC, and releases
  const silentReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const channelName = `evidence-register-live-${fixedProjectId || 'all'}`;
    const triggerSilentReload = () => {
      if (silentReloadTimerRef.current) clearTimeout(silentReloadTimerRef.current);
      silentReloadTimerRef.current = setTimeout(() => {
        void loadData(true);
      }, 300);
    };

    const filterOpt = fixedProjectId ? `project_id=eq.${fixedProjectId}` : undefined;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'project_evidence', filter: filterOpt },
        triggerSilentReload
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'evidence_verification_records',
          filter: filterOpt,
        },
        triggerSilentReload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'evidence_client_releases', filter: filterOpt },
        triggerSilentReload
      )
      .subscribe();

    return () => {
      if (silentReloadTimerRef.current) clearTimeout(silentReloadTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [fixedProjectId, loadData]);

  useEffect(() => {
    const pid = fixedProjectId || formProjectId;
    if (!pid) {
      setFormWorkPackages([]);
      return;
    }
    EvidenceWorkflowService.fetchProjectWorkPackagesLight(pid).then(setFormWorkPackages);
  }, [fixedProjectId, formProjectId]);

  useEffect(() => {
    if (!stageManuallyEdited) {
      setConstructionStage(inferConstructionStage(evidenceCategory, milestoneLabel));
    }
  }, [evidenceCategory, milestoneLabel, stageManuallyEdited]);

  const workPackageMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const wp of workPackagesDir) {
      map.set(wp.id, `${wp.package_code} — ${wp.title}`);
    }
    return map;
  }, [workPackagesDir]);

  const activeReleaseByEvidenceId = useMemo(() => {
    const map = new Map<string, EvidenceClientReleaseRecord>();
    for (const rel of releases) {
      if (rel.is_active_release && (rel.release_status === 'released' || rel.release_status === 'corrected')) {
        map.set(rel.evidence_id, rel);
        for (const extraId of rel.additional_evidence_ids || []) {
          map.set(extraId, rel);
        }
      }
    }
    return map;
  }, [releases]);

  const latestReleaseByEvidenceId = useMemo(() => {
    const map = new Map<string, EvidenceClientReleaseRecord>();
    for (const rel of releases) {
      if (!map.has(rel.evidence_id)) map.set(rel.evidence_id, rel);
      for (const extraId of rel.additional_evidence_ids || []) {
        if (!map.has(extraId)) map.set(extraId, rel);
      }
    }
    return map;
  }, [releases]);

  const clientOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of evidenceList) {
      const cname = resolveProjectClientName(item.project);
      if (item.project?.client_id && cname) {
        map.set(item.project.client_id, cname);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [evidenceList]);

  const assignedProjectIds = useMemo(() => projects.map((p) => p.id), [projects]);

  const filteredEvidence = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return evidenceList.filter((item) => {
      if (clientFilter && item.project?.client_id !== clientFilter) return false;
      if (categoryFilter !== 'all' && item.evidence_category !== categoryFilter) return false;
      if (workPackageFilter && item.work_package_id !== workPackageFilter) return false;

      const stage =
        item.construction_stage ||
        inferConstructionStage(item.evidence_category, item.milestone_label);
      if (stageFilter && stage !== stageFilter) return false;

      const qcState = deriveQcStatus(item);
      if (qcStatusFilter !== 'all' && qcState.key !== qcStatusFilter) return false;

      const activeRel = activeReleaseByEvidenceId.get(item.id);
      const latestRel = latestReleaseByEvidenceId.get(item.id);
      const relState = deriveClientReleaseStatus(item, activeRel, latestRel);
      if (releaseStatusFilter !== 'all' && relState.key !== releaseStatusFilter) return false;

      const captureDay = item.captured_at ? item.captured_at.slice(0, 10) : '';
      if (dateFrom && captureDay < dateFrom) return false;
      if (dateTo && captureDay > dateTo) return false;

      if (!term) return true;
      const clientName = (resolveProjectClientName(item.project) || '').toLowerCase();
      const wpLabel = (item.work_package_id ? workPackageMap.get(item.work_package_id) || '' : '').toLowerCase();
      return (
        item.evidence_ref.toLowerCase().includes(term) ||
        item.title.toLowerCase().includes(term) ||
        item.area_label.toLowerCase().includes(term) ||
        (item.submitted_by_name || '').toLowerCase().includes(term) ||
        (item.project?.name || '').toLowerCase().includes(term) ||
        (item.project?.project_code || '').toLowerCase().includes(term) ||
        clientName.includes(term) ||
        wpLabel.includes(term) ||
        stage.toLowerCase().includes(term)
      );
    });
  }, [
    evidenceList,
    clientFilter,
    categoryFilter,
    workPackageFilter,
    stageFilter,
    qcStatusFilter,
    releaseStatusFilter,
    dateFrom,
    dateTo,
    searchQuery,
    activeReleaseByEvidenceId,
    latestReleaseByEvidenceId,
    workPackageMap,
  ]);

  const filteredReleases = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return releases.filter((rel) => {
      if (clientFilter && rel.project?.client_id !== clientFilter) return false;
      if (workPackageFilter && rel.work_package_id !== workPackageFilter) return false;
      if (stageFilter && rel.construction_stage !== stageFilter) return false;
      if (!term) return true;
      const cname = (resolveProjectClientName(rel.project) || '').toLowerCase();
      return (
        rel.release_ref.toLowerCase().includes(term) ||
        rel.client_facing_title.toLowerCase().includes(term) ||
        rel.area_label.toLowerCase().includes(term) ||
        (rel.project?.name || '').toLowerCase().includes(term) ||
        (rel.project?.project_code || '').toLowerCase().includes(term) ||
        cname.includes(term)
      );
    });
  }, [releases, clientFilter, workPackageFilter, stageFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: evidenceList.length,
      pending: evidenceList.filter((e) => e.workflow_status === 'internal_pending_verification').length,
      needsAction: evidenceList.filter((e) =>
        ['qc_rejected', 'additional_evidence_requested', 'corrective_work_requested'].includes(
          e.workflow_status
        )
      ).length,
      verified: evidenceList.filter((e) => e.workflow_status === 'qc_verified').length,
      released: evidenceList.filter((e) => e.workflow_status === 'released_to_client').length,
    };
  }, [evidenceList]);

  const hasActiveFilters = Boolean(
    (!fixedProjectId && selectedProjectFilter) ||
      clientFilter ||
      categoryFilter !== 'all' ||
      workPackageFilter ||
      stageFilter ||
      qcStatusFilter !== 'all' ||
      releaseStatusFilter !== 'all' ||
      dateFrom ||
      dateTo ||
      searchQuery
  );

  const resetFilters = () => {
    if (!fixedProjectId) setSelectedProjectFilter('');
    setClientFilter('');
    setCategoryFilter('all');
    setWorkPackageFilter('');
    setStageFilter('');
    setQcStatusFilter('all');
    setReleaseStatusFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
  };

  const handleSubmitEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPid = fixedProjectId || formProjectId;
    if (!user?.id || !targetPid) {
      setError('Select a valid project before uploading evidence.');
      return;
    }
    if (!areaLabel.trim() || !title.trim()) {
      setError('Area / room and evidence title are required.');
      return;
    }
    if (pendingFiles.length === 0) {
      setError('Attach at least one photo, video, or PDF document.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const uploadedAssets: StoredMediaAsset[] =
        await EvidenceWorkflowService.uploadInternalEvidenceFiles(
          targetPid,
          user.id,
          pendingFiles,
          actorName
        );

      const created = await EvidenceWorkflowService.submitInternalEvidence({
        projectId: targetPid,
        areaLabel: areaLabel.trim(),
        title: title.trim(),
        mediaItems: uploadedAssets,
        evidenceCategory,
        constructionStage,
        workPackageId: workPackageId || null,
        floorLevel: floorLevel.trim() || null,
        milestoneLabel: milestoneLabel.trim() || null,
        workActivity: workActivity.trim() || null,
        internalNotes: internalNotes.trim() || null,
        capturedAt: capturedDateTime ? new Date(capturedDateTime).toISOString() : undefined,
      });

      setNotice(
        `Internal evidence ${created.evidence_ref} saved as "Internal · Pending QC Verification". It remains hidden from clients until independent QC verification and authorised release.`
      );
      setTitle('');
      setAreaLabel('');
      setFloorLevel('');
      setMilestoneLabel('');
      setWorkActivity('');
      setInternalNotes('');
      setPendingFiles([]);
      setStageManuallyEdited(false);
      setShowUploadForm(false);
      await loadData(false);
    } catch (err: any) {
      setError(err?.message || 'Unable to upload internal site evidence.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitTarget || !user?.id) return;
    if (resubmitFiles.length === 0) {
      setError('Attach updated corrective photos, videos, or inspection files.');
      return;
    }
    if (!resubmitNotes.trim()) {
      setError('Describe what was corrected or added for QC re-inspection.');
      return;
    }

    setResubmitting(true);
    setError(null);
    try {
      const assets = await EvidenceWorkflowService.uploadInternalEvidenceFiles(
        resubmitTarget.project_id,
        user.id,
        resubmitFiles,
        actorName
      );
      const updated = await EvidenceWorkflowService.resubmitInternalEvidence({
        evidenceId: resubmitTarget.id,
        newMediaItems: assets,
        resubmissionNotes: resubmitNotes.trim(),
      });
      setNotice(
        `${updated.evidence_ref} (v${updated.current_version}) resubmitted to Technical/QC Verification Queue.`
      );
      setResubmitTarget(null);
      setResubmitFiles([]);
      setResubmitNotes('');
      await loadData(false);
    } catch (err: any) {
      setError(err?.message || 'Unable to resubmit corrective evidence.');
    } finally {
      setResubmitting(false);
    }
  };

  const handleRevokeRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget || !revokeReason.trim()) {
      setError('Provide a clear audit reason to revoke a Client Portal release.');
      return;
    }
    setRevoking(true);
    setError(null);
    try {
      const res = await EvidenceWorkflowService.withdrawReleasedEvidence({
        priorReleaseId: revokeTarget.id,
        reasonNote: revokeReason.trim(),
      });
      setNotice(
        `${res.release_ref}: Client release ${revokeTarget.release_ref} revoked from Client Portal. Internal evidence and QC history remain intact.`
      );
      setRevokeTarget(null);
      setRevokeReason('');
      await loadData(false);
    } catch (err: any) {
      setError(err?.message || 'Unable to revoke client evidence release.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Governance Header & Primary Actions */}
      <div className="bg-amber-50/80 border border-amber-200/90 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-900">
              Internal Evidence Register · QC Verification &amp; Client Release Control
              <HelpTip label="About the evidence register" content="This is the internal record of site photos, videos and documents. New uploads remain private and pending until an independent QC decision is recorded; client visibility requires a separate release action." />
            </p>
            <p className="text-xs text-amber-800/90 mt-0.5 leading-relaxed">
              Uploaded does not mean verified. Verified does not mean released. Internal uploads remain private until independent QC verification and authorised Client Release.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('register')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              activeTab === 'register'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Internal Register ({evidenceList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('releases')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'releases'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Client Release History ({releases.length})</span>
          </button>

          {canUploadEvidence ? (
            <button
              type="button"
              onClick={() => setShowUploadForm((prev) => !prev)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showUploadForm ? 'Close Upload Form' : 'Upload Internal Evidence'}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100/80 border border-amber-300 text-[11px] font-semibold text-amber-900">
              <Lock className="w-3.5 h-3.5" />
              <span>Upload locked</span>
            </span>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Internal <HelpTip content="All evidence records in the private register, regardless of QC or client-release status." /></p>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1 tabular-nums">{counts.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-600">Pending QC <HelpTip content="Evidence awaiting an independent quality-control review. Uploading alone does not approve the work." /></p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1 tabular-nums">{counts.pending}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-600">QC Returned / Rejected <HelpTip content="Items that need additional evidence, corrections or rework before they can pass QC." /></p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1 tabular-nums">{counts.needsAction}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-600">Ready for Release <HelpTip content="Evidence that has passed internal QC but has not yet been published to the client portal." /></p>
          <p className="text-xl font-bold font-mono text-sky-700 mt-1 tabular-nums">{counts.verified}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#18b892]">Released to Client <HelpTip content="Evidence formally approved for client visibility through the separate Client Release workflow." /></p>
          <p className="text-xl font-bold font-mono text-[#18b892] mt-1 tabular-nums">{counts.released}</p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0" />
            <span>{notice}</span>
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Preserved Log Internal Site Evidence Form */}
      {showUploadForm && canUploadEvidence && (
        <form
          onSubmit={handleSubmitEvidence}
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#18b892]" />
                <span>Log Internal Site Evidence</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Files upload strictly into the private internal vault. Uploaders cannot verify or release their own uploads.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
              Default Status: Pending QC Verification
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {!fixedProjectId && (
              <div>
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Project * <HelpTip content="Choose the project where the work was performed. This connects the evidence to the correct project and its access controls." /></div>
                <select
                  value={formProjectId}
                  onChange={(e) => setFormProjectId(e.target.value)}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800"
                >
                  <option value="">Select project...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.project_code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Evidence Category * <HelpTip content="Select the type of work or record shown in the attachment, such as site progress, workmanship or a completed milestone." /></div>
              <select
                value={evidenceCategory}
                onChange={(e) => setEvidenceCategory(e.target.value as EvidenceCategory)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                {(Object.keys(EVIDENCE_CATEGORY_LABELS) as EvidenceCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {EVIDENCE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Construction Stage <HelpTip content="Choose the construction phase visible in the evidence. This helps reviewers compare the work with the right stage requirement." /></div>
              <select
                value={constructionStage}
                onChange={(e) => {
                  setConstructionStage(e.target.value);
                  setStageManuallyEdited(true);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                {CONSTRUCTION_STAGE_OPTIONS.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Work Package (Optional) <HelpTip content="Link evidence to a defined work package where relevant. Leave blank for general project evidence." /></div>
              <select
                value={workPackageId}
                onChange={(e) => setWorkPackageId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                <option value="">General / No specific package</option>
                {formWorkPackages.map((wp) => (
                  <option key={wp.id} value={wp.id}>
                    {wp.package_code} — {wp.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Area / Room / Zone * <HelpTip content="Give a precise location so the reviewer can identify the exact room, floor area or site zone shown." /></div>
              <input
                type="text"
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                placeholder="e.g., Master Bedroom West Wall"
                required
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Floor / Level <HelpTip content="Enter the floor, storey or level where the evidence was captured, for example Ground Floor or First Floor." /></div>
              <input
                type="text"
                value={floorLevel}
                onChange={(e) => setFloorLevel(e.target.value)}
                placeholder="e.g., First Floor / Mezzanine"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Milestone / Work Activity <HelpTip content="Describe the activity or milestone visible in the evidence, such as plastering completed or first coat applied." /></div>
              <input
                type="text"
                value={milestoneLabel}
                onChange={(e) => setMilestoneLabel(e.target.value)}
                placeholder="e.g., Skim Coat & Primer Applied"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div className="md:col-span-2">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Evidence Title * <HelpTip content="Use a short, descriptive title that explains what the photo or document proves. Avoid vague titles such as 'progress photo'." /></div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Clear internal description of work photographed or inspected"
                required
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Capture Timestamp <HelpTip content="Enter when the photo or video was captured, not when the evidence record is being uploaded, where those times differ." /></div>
              <input
                type="datetime-local"
                value={capturedDateTime}
                onChange={(e) => setCapturedDateTime(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">Work Activity / Trade Detail <HelpTip content="Add the relevant trade or technical detail, such as the product, finish, layer or method used on site." /></div>
              <input
                type="text"
                value={workActivity}
                onChange={(e) => setWorkActivity(e.target.value)}
                placeholder="e.g., Dulux Trade Vinyl Matt 2nd Coat"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
                Internal Site Notes (Never Shown to Client) <HelpTip content="Record private operational observations such as moisture readings, defects, snag points or supervisor notes. These notes are not displayed to clients." />
              </div>
              <input
                type="text"
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="Moisture readings, snag flags, crew notes..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 space-y-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-[#18b892] text-xs font-semibold text-slate-700 cursor-pointer">
              <FileUp className="w-4 h-4 text-[#18b892]" />
              <span>Select Site Photos / Videos / Documents</span>
              <input
                type="file"
                multiple
                accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length) setPendingFiles((prev) => [...prev, ...files]);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
            <p className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              Supports multiple JPG, PNG, WebP, MP4, MOV, WebM, PDF files (max 50MB each). Stored in private internal vault.
              <HelpTip content="Upload clear, original images that show the work area and relevant details. Images remain private until QC is independently verified and a separate Client Release action is completed." />
            </p>
            {pendingFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {pendingFiles.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-700"
                  >
                    <span className="max-w-[180px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowUploadForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{submitting ? 'Uploading to Internal Vault...' : 'Submit Internal Evidence'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Comprehensive Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, ref, project, client, work package, area..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs"
            />
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'register' && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 font-semibold cursor-pointer ${
                    viewMode === 'cards' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Cards
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 font-semibold cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" /> Table
                </button>
              </div>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Reset
              </button>
            )}

            <button
              type="button"
              onClick={() => loadData(false)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#18b892]' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-2 text-xs">
          {!fixedProjectId && (
            <select
              value={selectedProjectFilter}
              onChange={(e) => setSelectedProjectFilter(e.target.value)}
              aria-label="Filter by project"
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
            >
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_code} — {p.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            aria-label="Filter by client"
            className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Clients</option>
            {clientOptions.map(([cid, cname]) => (
              <option key={cid} value={cid}>
                {cname}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="all">All Categories</option>
            {(Object.keys(EVIDENCE_CATEGORY_LABELS) as EvidenceCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {EVIDENCE_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            value={workPackageFilter}
            onChange={(e) => setWorkPackageFilter(e.target.value)}
            aria-label="Filter by work package"
            className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Work Packages</option>
            {workPackagesDir.map((wp) => (
              <option key={wp.id} value={wp.id}>
                {wp.package_code} — {wp.title}
              </option>
            ))}
          </select>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Filter by construction stage"
            className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Stages</option>
            {CONSTRUCTION_STAGE_OPTIONS.map((stage) => (
              <option key={stage} value={stage}>
                {stage}
              </option>
            ))}
          </select>

          {activeTab === 'register' && (
            <>
              <select
                value={qcStatusFilter}
                onChange={(e) => setQcStatusFilter(e.target.value)}
                aria-label="Filter by QC status"
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
              >
                <option value="all">All QC Statuses</option>
                <option value="pending_qc">Pending QC</option>
                <option value="qc_verified">QC Verified</option>
                <option value="qc_rejected">QC Rejected</option>
                <option value="additional_evidence_requested">More Evidence</option>
                <option value="corrective_work_requested">Corrective Work</option>
              </select>

              <select
                value={releaseStatusFilter}
                onChange={(e) => setReleaseStatusFilter(e.target.value)}
                aria-label="Filter by client release status"
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
              >
                <option value="all">All Release Statuses</option>
                <option value="ready_for_release">Ready for Client Release</option>
                <option value="released_to_client">Released to Client</option>
                <option value="release_revoked">Release Revoked</option>
                <option value="not_eligible">Not Eligible</option>
              </select>

              <div className="flex items-center gap-1 col-span-2 sm:col-span-1">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  aria-label="From date"
                  title="Capture date from"
                  className="w-full h-9 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px]"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label="To date"
                  title="Capture date to"
                  className="w-full h-9 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px]"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        </div>
      ) : activeTab === 'register' ? (
        filteredEvidence.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
            <Camera className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">No internal site evidence records match your filter</p>
            <p className="text-xs text-slate-500">
              Adjust your filters or upload new internal site evidence above.
            </p>
          </div>
        ) : viewMode === 'table' ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Evidence / Title</th>
                  <th className="py-3 px-3">Project &amp; Client</th>
                  <th className="py-3 px-3">Stage &amp; Package</th>
                  <th className="py-3 px-3">Area / Capture</th>
                  <th className="py-3 px-3">QC Status</th>
                  <th className="py-3 px-3">Client Release</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEvidence.map((item) => {
                  const qcState = deriveQcStatus(item);
                  const activeRel = activeReleaseByEvidenceId.get(item.id);
                  const latestRel = latestReleaseByEvidenceId.get(item.id);
                  const relState = deriveClientReleaseStatus(item, activeRel, latestRel);
                  const clientName = resolveProjectClientName(item.project);
                  const stage =
                    item.construction_stage ||
                    inferConstructionStage(item.evidence_category, item.milestone_label);
                  const wpLabel = item.work_package_id ? workPackageMap.get(item.work_package_id) : null;

                  const verifyGuard = canActorVerifyEvidence({
                    roleKey: currentRoleKey,
                    hasVerifyPermission: canVerifyEvidence,
                    actorUserId: user?.id,
                    submittedByUserId: item.submitted_by,
                    targetProjectId: item.project_id,
                    assignedProjectIds,
                  });
                  const releaseGuard = canActorReleaseEvidence({
                    roleKey: currentRoleKey,
                    hasReleasePermission: canReleaseEvidence,
                    evidenceStatus: item.workflow_status,
                    actorUserId: user?.id,
                    submittedByUserId: item.submitted_by,
                    targetProjectId: item.project_id,
                    assignedProjectIds,
                  });
                  const canRevokeThis =
                    Boolean(activeRel?.is_active_release) &&
                    canReleaseEvidence &&
                    item.submitted_by !== user?.id;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/60 align-top">
                      <td className="py-3 px-4 max-w-[260px]">
                        <p className="font-mono font-bold text-slate-900 tabular-nums">
                          {item.evidence_ref} · v{item.current_version}
                        </p>
                        <p className="font-semibold text-slate-800 mt-0.5 line-clamp-2">{item.title}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {item.media_items.length} file(s) · By {item.submitted_by_name || 'Staff'}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-800">
                          {item.project?.project_code} · {item.project?.name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {clientName || 'No client linked'}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-[#18b892]">{stage}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {wpLabel || EVIDENCE_CATEGORY_LABELS[item.evidence_category]}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-slate-800">{item.area_label}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {formatDateTime(item.captured_at)}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusText label={qcState.label} tone={qcState.tone} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusText label={relState.label} tone={relState.tone} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectTarget(item)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            {verifyGuard.allowed ? (
                              <>
                                <ClipboardCheck className="w-3.5 h-3.5 text-[#18b892]" />
                                <span>Inspect &amp; Verify</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5 text-slate-500" />
                                <span>Inspect</span>
                              </>
                            )}
                          </button>
                          {releaseGuard.allowed && (
                            <button
                              type="button"
                              onClick={() => setReleaseTarget(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#139c7b] text-white font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <Send className="w-3 h-3" /> Release
                            </button>
                          )}
                          {canRevokeThis && activeRel && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeTarget(activeRel);
                                setRevokeReason('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Clean Gallery Cards Grid */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredEvidence.map((item) => {
              const qcState = deriveQcStatus(item);
              const activeRel = activeReleaseByEvidenceId.get(item.id);
              const latestRel = latestReleaseByEvidenceId.get(item.id);
              const relState = deriveClientReleaseStatus(item, activeRel, latestRel);
              const clientName = resolveProjectClientName(item.project);
              const stage =
                item.construction_stage ||
                inferConstructionStage(item.evidence_category, item.milestone_label);
              const wpLabel = item.work_package_id ? workPackageMap.get(item.work_package_id) : null;
              const itemVerifications = verifications.filter((v) => v.evidence_id === item.id);
              const latestVer = itemVerifications[0];

              const canResubmit = [
                'qc_rejected',
                'additional_evidence_requested',
                'corrective_work_requested',
              ].includes(item.workflow_status);

              const verifyGuard = canActorVerifyEvidence({
                roleKey: currentRoleKey,
                hasVerifyPermission: canVerifyEvidence,
                actorUserId: user?.id,
                submittedByUserId: item.submitted_by,
                targetProjectId: item.project_id,
                assignedProjectIds,
              });
              const releaseGuard = canActorReleaseEvidence({
                roleKey: currentRoleKey,
                hasReleasePermission: canReleaseEvidence,
                evidenceStatus: item.workflow_status,
                actorUserId: user?.id,
                submittedByUserId: item.submitted_by,
                targetProjectId: item.project_id,
                assignedProjectIds,
              });
              const canRevokeThis =
                Boolean(activeRel?.is_active_release) &&
                canReleaseEvidence &&
                item.submitted_by !== user?.id;

              return (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col justify-between gap-4 shadow-2xs"
                >
                  <div className="space-y-3">
                    {/* Top Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {item.evidence_ref} · v{item.current_version}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-[#18b892]">{stage}</span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 mt-1 leading-snug">
                          {item.title}
                        </h4>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <StatusText label={qcState.label} tone={qcState.tone} />
                        <StatusText label={relState.label} tone={relState.tone} />
                      </div>
                    </div>

                    {/* Concise Metadata Grid */}
                    <div className="text-xs text-slate-600 space-y-1">
                      <p>
                        <strong className="text-slate-800">
                          {item.project?.project_code} · {item.project?.name}
                        </strong>
                        {' · '}Client:{' '}
                        <strong className="text-slate-800">
                          {clientName || 'No client linked'}
                        </strong>
                      </p>
                      <p>
                        {EVIDENCE_CATEGORY_LABELS[item.evidence_category]}
                        {wpLabel ? ` · ${wpLabel}` : ''}
                        {' · '}Area: <strong className="text-slate-800">{item.area_label}</strong>
                        {item.floor_level ? ` (${item.floor_level})` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Captured {formatDateTime(item.captured_at)} · Uploaded by{' '}
                        <strong className="text-slate-700">
                          {item.submitted_by_name || 'Staff'}
                        </strong>
                        {' · '}
                        {item.media_items.length} file(s)
                      </p>
                    </div>

                    {/* Thumbnails Preview */}
                    <EvidenceMediaViewer
                      items={item.media_items}
                      variant="thumbnails"
                      maxThumbnails={4}
                    />

                    {/* Compact Internal QC Note Preview if Present */}
                    {latestVer && (
                      <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Latest QC ({QC_DECISION_META[latestVer.decision].label}):
                        </span>{' '}
                        {latestVer.findings_summary}
                      </div>
                    )}
                  </div>

                  {/* Action Footer */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectTarget(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        {verifyGuard.allowed ? (
                          <>
                            <ClipboardCheck className="w-3.5 h-3.5 text-[#18b892]" />
                            <span>Inspect &amp; Verify</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-slate-500" />
                            <span>Inspect Details</span>
                          </>
                        )}
                      </button>

                      {canResubmit && canUploadEvidence && (
                        <button
                          type="button"
                          onClick={() => {
                            setResubmitTarget(item);
                            setResubmitFiles([]);
                            setResubmitNotes('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Resubmit for QC
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {releaseGuard.allowed && (
                        <button
                          type="button"
                          onClick={() => setReleaseTarget(item)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold shadow-2xs cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Release to Client</span>
                        </button>
                      )}

                      {canRevokeThis && activeRel && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokeTarget(activeRel);
                            setRevokeReason('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Revoke Client Release</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Client Release History & Revocation Management Tab */
        <div className="space-y-3">
          {filteredReleases.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
              <History className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                No Client Portal evidence releases recorded yet
              </p>
              <p className="text-xs text-slate-500">
                QC-verified records published via Release to Client appear here with full audit history and revocation controls.
              </p>
            </div>
          ) : (
            filteredReleases.map((rel) => {
              const meta = RELEASE_STATUS_META[rel.release_status];
              const clientName = resolveProjectClientName(rel.project);
              const linkedEvidence = evidenceList.find((e) => e.id === rel.evidence_id);
              const canRevokeThis =
                rel.is_active_release &&
                (rel.release_status === 'released' || rel.release_status === 'corrected') &&
                canReleaseEvidence &&
                linkedEvidence?.submitted_by !== user?.id;

              return (
                <div
                  key={rel.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {rel.release_ref} · v{rel.release_version}
                        </span>
                        {rel.construction_stage && (
                          <span className="font-semibold text-[#18b892]">
                            {rel.construction_stage}
                          </span>
                        )}
                        <StatusText label={meta.label} tone={meta.tone} />
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 mt-1">
                        {rel.client_facing_title}
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">{rel.client_facing_description}</p>
                      <p className="text-[11px] text-slate-500 mt-1.5 tabular-nums">
                        Project:{' '}
                        <strong className="text-slate-700">
                          {rel.project?.project_code} · {rel.project?.name}
                        </strong>
                        {' · '}Client:{' '}
                        <strong className="text-slate-700">
                          {clientName || 'Authorized Client Contacts'}
                        </strong>
                        {' · '}Released by{' '}
                        <strong className="text-slate-700">
                          {rel.released_by_name || 'Release Officer'}
                        </strong>{' '}
                        on {formatDateTime(rel.released_at)}
                        {rel.work_date ? ` · Work Date: ${rel.work_date}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Audience: {AUDIENCE_SCOPE_LABELS[rel.audience_scope]}
                        {rel.work_package_label ? ` · Work Package: ${rel.work_package_label}` : ''}
                        {rel.client_acknowledged && (
                          <span className="text-[#18b892] font-semibold">
                            {' '}
                            · Client Acknowledged by {rel.client_acknowledged_by_name}
                          </span>
                        )}
                      </p>
                      {rel.release_reason_note && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2">
                          <strong>Audit Reason Note:</strong> {rel.release_reason_note}
                        </p>
                      )}
                    </div>

                    {canRevokeThis && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevokeTarget(rel);
                          setRevokeReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Revoke Client Release</span>
                      </button>
                    )}
                  </div>

                  {rel.client_media_items.length > 0 && (
                    <EvidenceMediaViewer
                      items={rel.client_media_items}
                      variant="thumbnails"
                      maxThumbnails={4}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Inspect & Verify Slide-Over Modal */}
      {inspectTarget && (
        <EvidenceInspectVerifyModal
          evidence={inspectTarget}
          verifications={verifications}
          workPackageLabel={
            inspectTarget.work_package_id
              ? workPackageMap.get(inspectTarget.work_package_id) || null
              : null
          }
          actorUserId={user?.id}
          actorName={actorName}
          currentRoleKey={currentRoleKey}
          hasVerifyPermission={canVerifyEvidence}
          assignedProjectIds={assignedProjectIds}
          onClose={() => setInspectTarget(null)}
          onSuccess={async (msg) => {
            setNotice(msg);
            await loadData(false);
          }}
        />
      )}

      {/* Release to Client Modal */}
      {releaseTarget && (
        <EvidenceReleaseModal
          evidence={releaseTarget}
          sameProjectVerifiedItems={evidenceList.filter(
            (e) =>
              e.project_id === releaseTarget.project_id && e.workflow_status === 'qc_verified'
          )}
          verifications={verifications}
          workPackages={workPackagesDir}
          actorUserId={user?.id}
          actorName={actorName}
          currentRoleKey={currentRoleKey}
          hasReleasePermission={canReleaseEvidence}
          assignedProjectIds={assignedProjectIds}
          onClose={() => setReleaseTarget(null)}
          onSuccess={async (msg) => {
            setNotice(msg);
            await loadData(false);
          }}
        />
      )}

      {/* Revoke Client Release Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRevokeRelease}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-mono font-bold text-rose-700">
                  {revokeTarget.release_ref} · v{revokeTarget.release_version}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Revoke Client Portal Evidence Release
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Revoking removes <strong>{revokeTarget.client_facing_title}</strong> from the Client Portal immediately while preserving internal evidence records, QC verification history, and release audit logs.
            </div>

            <div className="text-xs space-y-1.5">
              <label className="block font-semibold text-slate-700">
                Mandatory Audit Revocation Reason *
              </label>
              <textarea
                rows={3}
                required
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Explain why this evidence release is being withdrawn from client view..."
                className="w-full p-3 rounded-xl border border-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={revoking}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {revoking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <EyeOff className="w-3.5 h-3.5" />
                <span>{revoking ? 'Revoking...' : 'Confirm Revoke from Client'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preserved Resubmit Corrective Evidence Modal */}
      {resubmitTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleResubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-mono text-amber-700 font-bold">
                  {resubmitTarget.evidence_ref}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Upload Corrective / Additional Evidence
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResubmitTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Previous QC verification notes remain preserved in audit history. Resubmitting moves this item back to Internal Pending QC Verification.
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Corrective Work / Resubmission Notes *
                </label>
                <textarea
                  rows={3}
                  value={resubmitNotes}
                  onChange={(e) => setResubmitNotes(e.target.value)}
                  required
                  placeholder="Describe the rectification completed or clarify requested evidence..."
                  className="w-full p-3 rounded-xl border border-slate-200"
                />
              </div>

              <div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer">
                  <FileUp className="w-4 h-4 text-[#18b892]" />
                  <span>Attach Updated Evidence Media *</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length) setResubmitFiles((prev) => [...prev, ...files]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {resubmitFiles.length > 0 && (
                  <p className="text-[11px] text-slate-600 mt-1.5">
                    {resubmitFiles.length} file(s) staged for upload.
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setResubmitTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resubmitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {resubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Submit Version {resubmitTarget.current_version + 1}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
