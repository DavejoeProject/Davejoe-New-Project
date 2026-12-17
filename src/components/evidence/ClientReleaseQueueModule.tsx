import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Edit3,
  EyeOff,
  FileUp,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { ClientPortalService, PortalProjectSummary, formatDateTime } from '../../services/clientPortalService';
import {
  AUDIENCE_SCOPE_LABELS,
  CONSTRUCTION_STAGE_OPTIONS,
  ClientReleaseAudienceScope,
  EvidenceClientReleaseRecord,
  EvidenceVerificationRecord,
  EvidenceWorkflowService,
  ProjectAudienceContact,
  ProjectEvidenceRecord,
  RELEASE_STATUS_META,
  StoredMediaAsset,
  canActorManageClientRelease,
  canActorReleaseEvidence,
  hasLinkedClient,
  inferConstructionStage,
  resolveProjectClientName,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface ClientReleaseQueueModuleProps {
  fixedProjectId?: string;
}

export const ClientReleaseQueueModule: React.FC<ClientReleaseQueueModuleProps> = ({
  fixedProjectId,
}) => {
  const { user, profile, currentRoleKey, hasPermission } = useAuth();
  const actorName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email ||
    'Release Officer';

  const [tab, setTab] = useState<'queue' | 'history'>('queue');
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<PortalProjectSummary[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState(fixedProjectId || '');

  const [verifiedItems, setVerifiedItems] = useState<ProjectEvidenceRecord[]>([]);
  const [evidenceRecords, setEvidenceRecords] = useState<ProjectEvidenceRecord[]>([]);
  const [verifications, setVerifications] = useState<EvidenceVerificationRecord[]>([]);
  const [releases, setReleases] = useState<EvidenceClientReleaseRecord[]>([]);
  const [contacts, setContacts] = useState<ProjectAudienceContact[]>([]);

  const [selectedEvidence, setSelectedEvidence] = useState<ProjectEvidenceRecord | null>(null);

  // Release Composer State
  const [clientTitle, setClientTitle] = useState('');
  const [clientDescription, setClientDescription] = useState('');
  const [areaLabel, setAreaLabel] = useState('');
  const [floorLevel, setFloorLevel] = useState('');
  const [milestoneLabel, setMilestoneLabel] = useState('');
  const [workPackageLabel, setWorkPackageLabel] = useState('');
  const [constructionStage, setConstructionStage] = useState<string>(CONSTRUCTION_STAGE_OPTIONS[0]);
  const [workDate, setWorkDate] = useState('');
  const [audienceScope, setAudienceScope] =
    useState<ClientReleaseAudienceScope>('all_authorized_clients');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [selectedInternalPaths, setSelectedInternalPaths] = useState<string[]>([]);
  const [extraCuratedFiles, setExtraCuratedFiles] = useState<File[]>([]);

  // Modals
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [returnModalAction, setReturnModalAction] = useState<
    'returned_for_clarification' | 'rejected_for_release' | null
  >(null);
  const [returnReason, setReturnReason] = useState('');

  // Correction / Withdrawal Modal
  const [manageReleaseTarget, setManageReleaseTarget] =
    useState<EvidenceClientReleaseRecord | null>(null);
  const [manageMode, setManageMode] = useState<'corrected' | 'withdrawn'>('corrected');
  const [manageReason, setManageReason] = useState('');
  const [corrTitle, setCorrTitle] = useState('');
  const [corrDesc, setCorrDesc] = useState('');
  const [corrKeptPaths, setCorrKeptPaths] = useState<string[]>([]);
  const [corrExtraFiles, setCorrExtraFiles] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError(null);
      try {
        const pid = fixedProjectId || selectedProjectFilter || undefined;
        const [projList, evList, verList, relList] = await Promise.all([
          ClientPortalService.getAllProjectsSummary(),
          EvidenceWorkflowService.fetchProjectEvidenceRegister(pid),
          EvidenceWorkflowService.fetchProjectVerificationRecords(pid),
          EvidenceWorkflowService.fetchClientReleasesInternal(pid),
        ]);
        setProjects(projList);
        setEvidenceRecords(evList);
        // Strictly QC-verified items ONLY in the Release Queue
        const onlyQcVerified = evList.filter((e) => e.workflow_status === 'qc_verified');
        setVerifiedItems(onlyQcVerified);
        setVerifications(verList);
        setReleases(relList);

        if (selectedEvidence) {
          const match =
            onlyQcVerified.find((e) => e.id === selectedEvidence.id) || onlyQcVerified[0] || null;
          setSelectedEvidence(match);
        } else {
          setSelectedEvidence(onlyQcVerified[0] || null);
        }
      } catch (err: any) {
        if (!silent) setError(err?.message || 'Unable to load Client Release Queue.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fixedProjectId, selectedProjectFilter, selectedEvidence?.id]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const channelName = `client-release-queue-${fixedProjectId || 'all'}`;
    const filterOpt = fixedProjectId ? `project_id=eq.${fixedProjectId}` : undefined;
    const triggerReload = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void loadData(true);
      }, 300);
    };

    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_evidence', filter: filterOpt }, triggerReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'evidence_client_releases', filter: filterOpt }, triggerReload)
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [fixedProjectId, loadData]);

  // Populate composer defaults whenever selectedEvidence changes
  useEffect(() => {
    if (!selectedEvidence) {
      setContacts([]);
      return;
    }
    setClientTitle(selectedEvidence.title);
    setClientDescription(
      `Verified completion and progress update for ${selectedEvidence.area_label}${selectedEvidence.milestone_label ? ` (${selectedEvidence.milestone_label})` : ''}.`
    );
    setAreaLabel(selectedEvidence.area_label);
    setFloorLevel(selectedEvidence.floor_level || '');
    setMilestoneLabel(selectedEvidence.milestone_label || '');
    setWorkPackageLabel(selectedEvidence.work_activity || '');
    setConstructionStage(
      selectedEvidence.construction_stage ||
        inferConstructionStage(selectedEvidence.evidence_category, selectedEvidence.milestone_label)
    );
    setWorkDate(
      selectedEvidence.captured_at
        ? selectedEvidence.captured_at.slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    setAudienceScope('all_authorized_clients');
    setSelectedContactIds([]);
    setSelectedInternalPaths(selectedEvidence.media_items.map((m) => m.storage_path));
    setExtraCuratedFiles([]);

    EvidenceWorkflowService.fetchProjectContactsForAudience(selectedEvidence.project_id).then(
      setContacts
    );
  }, [selectedEvidence]);

  const releaseGuard = useMemo(() => {
    if (!selectedEvidence) return { allowed: false, reason: 'Select a QC-verified item.' };
    return canActorReleaseEvidence({
      roleKey: currentRoleKey,
      hasReleasePermission: hasPermission('evidence.release'),
      evidenceStatus: selectedEvidence.workflow_status,
      actorUserId: user?.id,
      submittedByUserId: selectedEvidence.submitted_by,
      targetProjectId: selectedEvidence.project_id,
      assignedProjectIds: projects.map((p) => p.id),
    });
  }, [selectedEvidence, currentRoleKey, hasPermission, user?.id, projects]);

  const latestQcRecord = useMemo(() => {
    if (!selectedEvidence) return null;
    return (
      verifications.find((v) => v.id === selectedEvidence.latest_verification_id) ||
      verifications.find((v) => v.evidence_id === selectedEvidence.id && v.decision === 'verified') ||
      null
    );
  }, [selectedEvidence, verifications]);

  const toggleMediaPath = (asset: StoredMediaAsset) => {
    setSelectedInternalPaths((prev) =>
      prev.includes(asset.storage_path)
        ? prev.filter((p) => p !== asset.storage_path)
        : [...prev, asset.storage_path]
    );
  };

  const handleConfirmRelease = async () => {
    if (!selectedEvidence) return;
    if (!releaseGuard.allowed) {
      setError(releaseGuard.reason || 'You are not authorized to release evidence.');
      return;
    }
    if (!hasLinkedClient(selectedEvidence.project, contacts.length)) {
      setError('This project does not have an authorized linked client account for Client Portal release.');
      return;
    }
    const chosenAssets = selectedEvidence.media_items.filter((m) =>
      selectedInternalPaths.includes(m.storage_path)
    );
    if (chosenAssets.length === 0 && extraCuratedFiles.length === 0) {
      setError('Select at least one QC-verified file or attach a curated client-facing file.');
      return;
    }
    if (!clientTitle.trim() || !clientDescription.trim()) {
      setError('Client-facing title and summary description are required.');
      return;
    }
    if (audienceScope === 'selected_contacts' && selectedContactIds.length === 0) {
      setError('Select at least one authorized project contact for Selected Contacts audience.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const rel = await EvidenceWorkflowService.releaseVerifiedEvidenceToClient({
        evidence: selectedEvidence,
        selectedInternalMedia: chosenAssets,
        extraCuratedFiles,
        clientFacingTitle: clientTitle.trim(),
        clientFacingDescription: clientDescription.trim(),
        audienceScope,
        targetContactIds: audienceScope === 'selected_contacts' ? selectedContactIds : [],
        areaLabel: areaLabel.trim() || selectedEvidence.area_label,
        floorLevel: floorLevel.trim(),
        milestoneLabel: milestoneLabel.trim(),
        workPackageLabel: workPackageLabel.trim(),
        constructionStage,
        workDate,
        actorName,
        actorUserId: user?.id,
      });
      setConfirmReleaseOpen(false);
      setNotice(
        `${rel.release_ref} published to the Client Portal (${AUDIENCE_SCOPE_LABELS[rel.audience_scope]}).`
      );
      await loadData(false);
    } catch (err: any) {
      setError(err?.message || 'Unable to release evidence to client.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnOrReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvidence || !returnModalAction || !returnReason.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await EvidenceWorkflowService.returnOrRejectVerifiedEvidence({
        evidenceId: selectedEvidence.id,
        action: returnModalAction,
        reasonNote: returnReason.trim(),
      });
      setNotice(
        `${res.release_ref}: Item ${returnModalAction === 'returned_for_clarification' ? 'returned for clarification' : 'rejected for client release'}.`
      );
      setReturnModalAction(null);
      setReturnReason('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to process release return.');
    } finally {
      setSubmitting(false);
    }
  };

  const openManageRelease = (rel: EvidenceClientReleaseRecord, mode: 'corrected' | 'withdrawn') => {
    setManageReleaseTarget(rel);
    setManageMode(mode);
    setManageReason('');
    setCorrTitle(rel.client_facing_title);
    setCorrDesc(rel.client_facing_description);
    setCorrKeptPaths(rel.client_media_items.map((m) => m.storage_path));
    setCorrExtraFiles([]);
  };

  const handleCorrectOrWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageReleaseTarget || !manageReason.trim()) {
      setError('Audit reason note is mandatory for corrections and withdrawals.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (manageMode === 'withdrawn') {
        const res = await EvidenceWorkflowService.withdrawReleasedEvidence({
          priorReleaseId: manageReleaseTarget.id,
          reasonNote: manageReason.trim(),
        });
        setNotice(
          `${res.release_ref} recorded. Release ${manageReleaseTarget.release_ref} is now hidden from Client Portal views while historical audit records remain preserved.`
        );
      } else {
        const keptMedia = manageReleaseTarget.client_media_items.filter((m) =>
          corrKeptPaths.includes(m.storage_path)
        );
        if (keptMedia.length === 0 && corrExtraFiles.length === 0) {
          setError('Keep at least one file or upload corrected media.');
          setSubmitting(false);
          return;
        }
        const res = await EvidenceWorkflowService.correctReleasedEvidence({
          priorRelease: manageReleaseTarget,
          reasonNote: manageReason.trim(),
          clientFacingTitle: corrTitle.trim(),
          clientFacingDescription: corrDesc.trim(),
          keptReleasedMedia: keptMedia,
          extraFiles: corrExtraFiles,
          actorName,
        });
        setNotice(
          `${res.release_ref} published as corrected version v${res.release_version}. Prior release ${manageReleaseTarget.release_ref} remains preserved in history.`
        );
      }
      setManageReleaseTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to update release audit chain.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Banner */}
      <div className="bg-emerald-50/80 border border-emerald-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#18b892] text-white flex items-center justify-center shrink-0">
            <Send className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-950">
              Authorised Client Evidence Release Queue
            </p>
            <p className="text-xs text-emerald-900 mt-0.5 leading-relaxed">
              Only QC-verified items appear here. Publishing creates an auditable release record and places curated copies in the isolated Client Released vault. Corrections &amp; withdrawals always preserve historical records.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              tab === 'queue'
                ? 'bg-[#18b892] text-white'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            Awaiting Release ({verifiedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'history'
                ? 'bg-[#18b892] text-white'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Release Audit Log ({releases.length})
          </button>
          <button
            type="button"
            onClick={() => loadData()}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!fixedProjectId && (
        <div className="flex items-center gap-2">
          <select
            value={selectedProjectFilter}
            onChange={(e) => setSelectedProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code} — {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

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

      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        </div>
      ) : tab === 'queue' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left QC-Verified Queue */}
          <div className="xl:col-span-4 space-y-2.5 max-h-[760px] overflow-y-auto pr-1">
            {verifiedItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                No QC-verified evidence items are currently awaiting release. Only items verified by Technical/QC appear here.
              </div>
            ) : (
              verifiedItems.map((item) => {
                const active = selectedEvidence?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedEvidence(item)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                      active
                        ? 'border-[#18b892] bg-[#18b892]/5 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        {item.evidence_ref} · v{item.current_version}
                      </span>
                      <StatusText label="QC Verified" tone="sky" />
                    </div>
                    <p className="text-xs font-bold text-slate-800 line-clamp-1">{item.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.project?.project_code} · {item.area_label}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Release Composer */}
          <div className="xl:col-span-8">
            {!selectedEvidence ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                Select a QC-verified item from the queue to compose client-facing notes, select curated media, and confirm release.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-xs font-mono font-bold text-[#18b892]">
                      {selectedEvidence.evidence_ref} · QC VERIFIED
                    </p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">
                      {selectedEvidence.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {selectedEvidence.project?.project_code} — {selectedEvidence.project?.name} · Client:{' '}
                      <strong className="text-slate-700">
                        {resolveProjectClientName(selectedEvidence.project) || 'Authorized Contacts'}
                      </strong>{' '}
                      · Submitted by {selectedEvidence.submitted_by_name}
                    </p>
                  </div>

                  {releaseGuard.allowed && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReturnModalAction('returned_for_clarification');
                          setReturnReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
                      >
                        Return for Clarification
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReturnModalAction('rejected_for_release');
                          setReturnReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                      >
                        Reject for Release
                      </button>
                    </div>
                  )}
                </div>

                {/* Independent QC Verification Summary */}
                {latestQcRecord && (
                  <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 text-xs space-y-1">
                    <p className="font-bold text-sky-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-sky-700" />
                      <span>
                        QC Verification ({latestQcRecord.verification_ref}) by {latestQcRecord.reviewer_name || 'QC Officer'}
                      </span>
                    </p>
                    <p className="text-sky-900">{latestQcRecord.findings_summary}</p>
                  </div>
                )}

                {!releaseGuard.allowed ? (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Release Action Restricted</p>
                      <p className="mt-0.5">{releaseGuard.reason}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <p className="text-xs font-bold text-slate-800">
                        1. Select Approved Media to Copy to Client Release Vault ({selectedInternalPaths.length} selected)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Choose individual photos/files or select the complete set. Unchecked files stay strictly in the internal vault and are never copied or exposed to clients.
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600">
                          {selectedEvidence.media_items.filter((m) =>
                            selectedInternalPaths.includes(m.storage_path)
                          ).length} of {selectedEvidence.media_items.length} media items selected
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedInternalPaths(
                                selectedEvidence.media_items.map((m) => m.storage_path)
                              )
                            }
                            disabled={
                              selectedEvidence.media_items.length === 0 ||
                              selectedEvidence.media_items.every((m) =>
                                selectedInternalPaths.includes(m.storage_path)
                              )
                            }
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedInternalPaths([])}
                            disabled={selectedInternalPaths.length === 0}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            Clear selection
                          </button>
                        </div>
                      </div>
                      <EvidenceMediaViewer
                        items={selectedEvidence.media_items}
                        selectable
                        selectedPaths={selectedInternalPaths}
                        onToggleSelect={toggleMediaPath}
                      />

                      <div className="mt-3">
                        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer">
                          <FileUp className="w-3.5 h-3.5 text-[#18b892]" />
                          <span>Add Curated Client Report / Photo (Optional)</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf"
                            onChange={(e) => {
                              const files = Array.from(e.target.files || []);
                              if (files.length) setExtraCuratedFiles((prev) => [...prev, ...files]);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        {extraCuratedFiles.length > 0 && (
                          <span className="ml-2 text-xs text-slate-600">
                            {extraCuratedFiles.length} extra file(s) staged
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 2. Client-Facing Text & Tags */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Client-Facing Update Title *
                        </label>
                        <input
                          type="text"
                          value={clientTitle}
                          onChange={(e) => setClientTitle(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Client-Facing Summary (Sanitized — No Internal Snag/Notes) *
                        </label>
                        <textarea
                          rows={3}
                          value={clientDescription}
                          onChange={(e) => setClientDescription(e.target.value)}
                          className="w-full p-3 rounded-xl border border-slate-200"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Construction Stage *
                        </label>
                        <select
                          value={constructionStage}
                          onChange={(e) => setConstructionStage(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                        >
                          {CONSTRUCTION_STAGE_OPTIONS.map((stage) => (
                            <option key={stage} value={stage}>
                              {stage}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Work / Capture Date
                        </label>
                        <input
                          type="date"
                          value={workDate}
                          onChange={(e) => setWorkDate(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Area / Zone</label>
                        <input
                          type="text"
                          value={areaLabel}
                          onChange={(e) => setAreaLabel(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Floor / Level</label>
                        <input
                          type="text"
                          value={floorLevel}
                          onChange={(e) => setFloorLevel(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Milestone Label</label>
                        <input
                          type="text"
                          value={milestoneLabel}
                          onChange={(e) => setMilestoneLabel(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Target Client Audience *</label>
                        <select
                          value={audienceScope}
                          onChange={(e) => setAudienceScope(e.target.value as ClientReleaseAudienceScope)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                        >
                          {(Object.keys(AUDIENCE_SCOPE_LABELS) as ClientReleaseAudienceScope[]).map(
                            (k) => (
                              <option key={k} value={k}>
                                {AUDIENCE_SCOPE_LABELS[k]}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                    </div>

                    {audienceScope === 'selected_contacts' && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                        <p className="font-bold text-slate-800">Select Authorized Contacts</p>
                        {contacts.length === 0 ? (
                          <p className="text-slate-500">No active client contacts assigned to this project.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {contacts.map((c) => (
                              <label key={c.contact_id} className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={selectedContactIds.includes(c.contact_id)}
                                  onChange={(e) =>
                                    setSelectedContactIds((prev) =>
                                      e.target.checked
                                        ? [...prev, c.contact_id]
                                        : prev.filter((id) => id !== c.contact_id)
                                    )
                                  }
                                />
                                <span>
                                  <strong>{c.full_name}</strong> ({c.party_role.replace(/_/g, ' ')})
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => setConfirmReleaseOpen(true)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold shadow-xs cursor-pointer"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                        <span>Review &amp; Confirm Release to Client Portal</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Release History & Correction/Withdrawal Management */
        <div className="space-y-3">
          {releases.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
              No client evidence release records have been recorded yet.
            </div>
          ) : (
            releases.map((rel) => {
              const meta = RELEASE_STATUS_META[rel.release_status];
              const sourceEvidence = evidenceRecords.find((e) => e.id === rel.evidence_id);
              const manageGuard = canActorManageClientRelease({
                actorUserId: user?.id,
                submittedByUserId: sourceEvidence?.submitted_by,
                hasReleasePermission: hasPermission('evidence.release'),
              });
              const isOwnEvidenceRelease = Boolean(
                sourceEvidence?.submitted_by &&
                user?.id &&
                sourceEvidence.submitted_by === user.id
              );
              const canManage =
                rel.is_active_release &&
                (rel.release_status === 'released' || rel.release_status === 'corrected') &&
                Boolean(sourceEvidence) &&
                manageGuard.allowed;

              return (
                <div
                  key={rel.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">
                          {rel.release_ref} · v{rel.release_version}
                        </span>
                        {rel.project && (
                          <span className="font-semibold text-[#18b892]">
                            {rel.project.project_code} · {rel.project.name}
                          </span>
                        )}
                        <StatusText label={meta.label} tone={meta.tone} />
                        {!rel.is_active_release && rel.superseded_at && (
                          <span className="text-[11px] text-slate-400">
                            Superseded {formatDateTime(rel.superseded_at)}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 mt-1">
                        {rel.client_facing_title}
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">{rel.client_facing_description}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Audience: {AUDIENCE_SCOPE_LABELS[rel.audience_scope]} · Released by{' '}
                        <strong>{rel.released_by_name || 'Release Officer'}</strong> on{' '}
                        {formatDateTime(rel.released_at)}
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

                    {canManage && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openManageRelease(rel, 'corrected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Publish Correction
                        </button>
                        <button
                          type="button"
                          onClick={() => openManageRelease(rel, 'withdrawn')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Withdraw from Client
                        </button>
                      </div>
                    )}
                    {!canManage &&
                      rel.is_active_release &&
                      (rel.release_status === 'released' || rel.release_status === 'corrected') && (
                        <p className="mt-2 max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                          {isOwnEvidenceRelease
                            ? 'You uploaded the source evidence. A different authorised release officer must publish corrections or withdraw this client release.'
                            : sourceEvidence
                              ? manageGuard.reason
                              : 'The original uploader record could not be confirmed. Release changes are disabled until it can be verified.'}
                        </p>
                      )}
                  </div>

                  {rel.client_media_items.length > 0 && (
                    <EvidenceMediaViewer items={rel.client_media_items} />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Confirmation Screen Modal Prior to Client Release */}
      {confirmReleaseOpen && selectedEvidence && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirm Authorised Release to Client Portal
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  You are about to publish <strong>{clientTitle}</strong> ({selectedInternalPaths.length + extraCuratedFiles.length} media file(s)) to{' '}
                  <strong>{AUDIENCE_SCOPE_LABELS[audienceScope]}</strong>. Released items immediately appear in the Client Portal &amp; trigger client notifications.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p><strong>Internal Ref:</strong> {selectedEvidence.evidence_ref}</p>
              <p><strong>Construction Stage:</strong> {constructionStage}</p>
              <p><strong>Area &amp; Work Date:</strong> {areaLabel || selectedEvidence.area_label} · {workDate}</p>
              <p><strong>QC Verified By:</strong> {latestQcRecord?.reviewer_name || 'Technical/QC'}</p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmReleaseOpen(false)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={handleConfirmRelease}
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{submitting ? 'Publishing...' : 'Confirm & Release to Client'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return / Reject Modal */}
      {returnModalAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReturnOrReject}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {returnModalAction === 'returned_for_clarification'
                  ? 'Return Verified Evidence for Clarification'
                  : 'Reject Verified Evidence for Client Release'}
              </h3>
              <button
                type="button"
                onClick={() => setReturnModalAction(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <label className="block font-semibold text-slate-700">Reason Note *</label>
              <textarea
                rows={3}
                required
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Explain why this evidence should not be published to the client yet..."
                className="w-full p-3 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnModalAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <RotateCcw className="w-3.5 h-3.5" /> Submit Decision
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Correction / Withdrawal Modal */}
      {manageReleaseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCorrectOrWithdraw}
            className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-mono font-bold text-[#18b892]">
                  {manageReleaseTarget.release_ref} · v{manageReleaseTarget.release_version}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  {manageMode === 'withdrawn'
                    ? 'Withdraw Released Evidence from Client Portal'
                    : 'Publish Corrected Client Release'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManageReleaseTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              Historical release record <strong>{manageReleaseTarget.release_ref}</strong> will NOT be deleted or silently overwritten. This action appends a new auditable release event.
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Mandatory Audit Reason *
                </label>
                <textarea
                  rows={2}
                  required
                  value={manageReason}
                  onChange={(e) => setManageReason(e.target.value)}
                  placeholder="State clearly why this release is being corrected or withdrawn..."
                  className="w-full p-3 rounded-xl border border-slate-200"
                />
              </div>

              {manageMode === 'corrected' && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Updated Client Title *</label>
                    <input
                      type="text"
                      required
                      value={corrTitle}
                      onChange={(e) => setCorrTitle(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Updated Description *</label>
                    <textarea
                      rows={3}
                      required
                      value={corrDesc}
                      onChange={(e) => setCorrDesc(e.target.value)}
                      className="w-full p-3 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <p className="font-semibold text-slate-700">
                        Retained Media ({corrKeptPaths.length} kept)
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCorrKeptPaths(
                              manageReleaseTarget.client_media_items.map((m) => m.storage_path)
                            )
                          }
                          disabled={
                            manageReleaseTarget.client_media_items.length === 0 ||
                            manageReleaseTarget.client_media_items.every((m) =>
                              corrKeptPaths.includes(m.storage_path)
                            )
                          }
                          className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          onClick={() => setCorrKeptPaths([])}
                          disabled={corrKeptPaths.length === 0}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Clear selection
                        </button>
                      </div>
                    </div>
                    <EvidenceMediaViewer
                      items={manageReleaseTarget.client_media_items}
                      selectable
                      selectedPaths={corrKeptPaths}
                      onToggleSelect={(asset) =>
                        setCorrKeptPaths((prev) =>
                          prev.includes(asset.storage_path)
                            ? prev.filter((p) => p !== asset.storage_path)
                            : [...prev, asset.storage_path]
                        )
                      }
                    />
                  </div>
                  <div>
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-700 cursor-pointer">
                      <FileUp className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>Upload Replacement / Additional Media</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf"
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          if (files.length) setCorrExtraFiles((prev) => [...prev, ...files]);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    {corrExtraFiles.length > 0 && (
                      <span className="ml-2 text-slate-600">{corrExtraFiles.length} file(s) added</span>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setManageReleaseTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  manageMode === 'withdrawn'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#18b892] hover:bg-[#139c7b]'
                }`}
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {manageMode === 'withdrawn' ? 'Confirm Withdrawal' : 'Publish Corrected Release'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
