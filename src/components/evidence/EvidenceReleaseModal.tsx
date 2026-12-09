import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Eye,
  FileUp,
  Layers,
  Loader2,
  MapPin,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AUDIENCE_SCOPE_LABELS,
  CONSTRUCTION_STAGE_OPTIONS,
  ClientReleaseAudienceScope,
  EvidenceVerificationRecord,
  EvidenceWorkflowService,
  ProjectAudienceContact,
  ProjectEvidenceRecord,
  StoredMediaAsset,
  canActorReleaseEvidence,
  hasLinkedClient,
  inferConstructionStage,
  resolveProjectClientName,
} from '../../services/evidenceWorkflowService';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface EvidenceReleaseModalProps {
  evidence: ProjectEvidenceRecord;
  sameProjectVerifiedItems: ProjectEvidenceRecord[];
  verifications: EvidenceVerificationRecord[];
  workPackages: { id: string; project_id: string; package_code: string; title: string }[];
  actorUserId?: string | null;
  actorName: string;
  currentRoleKey?: string | null;
  hasReleasePermission: boolean;
  assignedProjectIds: string[];
  onClose: () => void;
  onSuccess: (message: string) => Promise<void> | void;
}

export const EvidenceReleaseModal: React.FC<EvidenceReleaseModalProps> = ({
  evidence,
  sameProjectVerifiedItems,
  verifications,
  workPackages,
  actorUserId,
  actorName,
  currentRoleKey,
  hasReleasePermission,
  assignedProjectIds,
  onClose,
  onSuccess,
}) => {
  const [step, setStep] = useState<'compose' | 'preview'>('compose');
  const [contacts, setContacts] = useState<ProjectAudienceContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(true);

  const matchedWp = useMemo(() => {
    if (!evidence.work_package_id) return null;
    return workPackages.find((wp) => wp.id === evidence.work_package_id) || null;
  }, [workPackages, evidence.work_package_id]);

  // Step A–D fields
  const [audienceScope, setAudienceScope] =
    useState<ClientReleaseAudienceScope>('all_authorized_clients');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [constructionStage, setConstructionStage] = useState<string>(
    () =>
      evidence.construction_stage ||
      inferConstructionStage(evidence.evidence_category, evidence.milestone_label)
  );
  const [clientTitle, setClientTitle] = useState(evidence.title);
  const [clientDescription, setClientDescription] = useState(
    `Verified site progress update for ${evidence.area_label}${evidence.milestone_label ? ` — ${evidence.milestone_label}` : ''}.`
  );
  const [workPackageLabel, setWorkPackageLabel] = useState(
    matchedWp
      ? `${matchedWp.package_code} — ${matchedWp.title}`
      : evidence.work_activity || ''
  );
  const [areaLabel, setAreaLabel] = useState(evidence.area_label);
  const [floorLevel, setFloorLevel] = useState(evidence.floor_level || '');
  const [milestoneLabel, setMilestoneLabel] = useState(evidence.milestone_label || '');
  const [workDate, setWorkDate] = useState(() =>
    evidence.captured_at ? evidence.captured_at.slice(0, 10) : new Date().toISOString().slice(0, 10)
  );

  // Primary + additional verified records on SAME project (excluding self-uploaded)
  const eligibleExtraRecords = useMemo(() => {
    return sameProjectVerifiedItems.filter(
      (item) =>
        item.id !== evidence.id &&
        item.project_id === evidence.project_id &&
        item.workflow_status === 'qc_verified' &&
        (!actorUserId || item.submitted_by !== actorUserId)
    );
  }, [sameProjectVerifiedItems, evidence.id, evidence.project_id, actorUserId]);

  const [includedExtraRecordIds, setIncludedExtraRecordIds] = useState<string[]>([]);
  const [selectedInternalPaths, setSelectedInternalPaths] = useState<string[]>(() =>
    evidence.media_items.map((m) => m.storage_path)
  );
  const [extraCuratedFiles, setExtraCuratedFiles] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoadingContacts(true);
    EvidenceWorkflowService.fetchProjectContactsForAudience(evidence.project_id)
      .then(setContacts)
      .catch(() => setContacts([]))
      .finally(() => setLoadingContacts(false));
  }, [evidence.project_id]);

  const releaseGuard = useMemo(
    () =>
      canActorReleaseEvidence({
        roleKey: currentRoleKey,
        hasReleasePermission,
        evidenceStatus: evidence.workflow_status,
        actorUserId,
        submittedByUserId: evidence.submitted_by,
        targetProjectId: evidence.project_id,
        assignedProjectIds,
      }),
    [
      currentRoleKey,
      hasReleasePermission,
      evidence.workflow_status,
      actorUserId,
      evidence.submitted_by,
      evidence.project_id,
      assignedProjectIds,
    ]
  );

  const projectClientName = resolveProjectClientName(evidence.project);
  const clientLinked = hasLinkedClient(evidence.project, contacts.length);

  const latestQcRecord = useMemo(
    () =>
      verifications.find((v) => v.id === evidence.latest_verification_id) ||
      verifications.find((v) => v.evidence_id === evidence.id && v.decision === 'verified') ||
      null,
    [verifications, evidence.id, evidence.latest_verification_id]
  );

  const includedAdditionalRecords = useMemo(
    () => eligibleExtraRecords.filter((rec) => includedExtraRecordIds.includes(rec.id)),
    [eligibleExtraRecords, includedExtraRecordIds]
  );

  const candidateAssets = useMemo(() => {
    const out: StoredMediaAsset[] = [];
    for (const m of evidence.media_items) {
      out.push({ ...m, source_evidence_id: evidence.id });
    }
    for (const rec of includedAdditionalRecords) {
      for (const m of rec.media_items) {
        out.push({ ...m, source_evidence_id: rec.id });
      }
    }
    return out;
  }, [evidence, includedAdditionalRecords]);

  const selectedAssets = useMemo(
    () => candidateAssets.filter((m) => selectedInternalPaths.includes(m.storage_path)),
    [candidateAssets, selectedInternalPaths]
  );

  const toggleAsset = (asset: StoredMediaAsset) => {
    setSelectedInternalPaths((prev) =>
      prev.includes(asset.storage_path)
        ? prev.filter((p) => p !== asset.storage_path)
        : [...prev, asset.storage_path]
    );
  };

  const toggleExtraRecord = (rec: ProjectEvidenceRecord) => {
    setIncludedExtraRecordIds((prev) => {
      const exists = prev.includes(rec.id);
      if (exists) {
        const recPaths = new Set(rec.media_items.map((m) => m.storage_path));
        setSelectedInternalPaths((paths) => paths.filter((p) => !recPaths.has(p)));
        return prev.filter((id) => id !== rec.id);
      } else {
        setSelectedInternalPaths((paths) => [
          ...paths,
          ...rec.media_items.map((m) => m.storage_path).filter((p) => !paths.includes(p)),
        ]);
        return [...prev, rec.id];
      }
    });
  };

  const validateBeforePreviewOrPublish = (): boolean => {
    if (!releaseGuard.allowed) {
      setError(releaseGuard.reason || 'You are not authorized to release evidence.');
      return false;
    }
    if (!loadingContacts && !clientLinked) {
      setError(
        'This project does not have a linked client account or active portal contact. Link a client before releasing.'
      );
      return false;
    }
    if (!constructionStage.trim()) {
      setError('Select a Construction Stage for this client update.');
      return false;
    }
    if (!clientTitle.trim() || !clientDescription.trim()) {
      setError('Client-facing title and summary description are required.');
      return false;
    }
    if (selectedAssets.length === 0 && extraCuratedFiles.length === 0) {
      setError('Select at least one verified photo/video or attach a curated file.');
      return false;
    }
    if (audienceScope === 'selected_contacts' && selectedContactIds.length === 0) {
      setError('Select at least one authorized contact for Selected Contacts scope.');
      return false;
    }
    setError(null);
    return true;
  };

  const handlePublish = async () => {
    if (!validateBeforePreviewOrPublish()) return;

    setSubmitting(true);
    setError(null);
    try {
      const rel = await EvidenceWorkflowService.releaseVerifiedEvidenceToClient({
        evidence,
        additionalEvidenceRecords: includedAdditionalRecords,
        selectedInternalMedia: selectedAssets,
        extraCuratedFiles,
        clientFacingTitle: clientTitle.trim(),
        clientFacingDescription: clientDescription.trim(),
        audienceScope,
        targetContactIds: audienceScope === 'selected_contacts' ? selectedContactIds : [],
        areaLabel: areaLabel.trim() || evidence.area_label,
        floorLevel: floorLevel.trim(),
        milestoneLabel: milestoneLabel.trim(),
        workPackageLabel: workPackageLabel.trim(),
        constructionStage,
        workDate,
        actorName,
        actorUserId,
      });
      await onSuccess(
        `${rel.release_ref} published to the Client Portal under "${constructionStage}" (${selectedAssets.length + extraCuratedFiles.length} media file(s)).`
      );
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to release verified evidence to the Client Portal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] overflow-hidden flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-bold text-[#18b892]">{evidence.evidence_ref}</span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-slate-600">
                {step === 'compose' ? 'Step 1 of 2 — Compose Client Release' : 'Step 2 of 2 — Client Portal Preview'}
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Release Verified Evidence to Client Portal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close release modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!releaseGuard.allowed ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Release Action Restricted</p>
                <p className="mt-0.5">{releaseGuard.reason}</p>
              </div>
            </div>
          ) : step === 'compose' ? (
            <>
              {/* A. Project & Client Confirmation */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    A. Target Project &amp; Linked Client (Locked)
                  </p>
                  {latestQcRecord && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      QC Verified by {latestQcRecord.reviewer_name || 'Technical/QC'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-white border border-slate-200">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Project
                    </span>
                    <p className="font-bold text-slate-900 mt-0.5">
                      {evidence.project?.project_code} — {evidence.project?.name}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-white border border-slate-200">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Authorized Client Account
                    </span>
                    <p className="font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>
                        {projectClientName ||
                          (contacts[0]?.full_name ? `${contacts[0].full_name} (Portal Contact)` : 'No linked client account')}
                      </span>
                    </p>
                  </div>
                </div>

                {!loadingContacts && !clientLinked && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    This project has no linked client or active portal contact. Assign a client to the project before publishing evidence.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Client Audience Scope *
                    </label>
                    <select
                      value={audienceScope}
                      onChange={(e) =>
                        setAudienceScope(e.target.value as ClientReleaseAudienceScope)
                      }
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

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      B. Construction Stage *
                    </label>
                    <select
                      value={constructionStage}
                      onChange={(e) => setConstructionStage(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white font-medium text-slate-900"
                    >
                      {CONSTRUCTION_STAGE_OPTIONS.map((stage) => (
                        <option key={stage} value={stage}>
                          {stage}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {audienceScope === 'selected_contacts' && (
                  <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs space-y-2">
                    <p className="font-semibold text-slate-800">Select Project Contacts</p>
                    {contacts.length === 0 ? (
                      <p className="text-slate-500">No active portal contacts found for this project.</p>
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
              </div>

              {/* C. Client-Facing Metadata */}
              <div className="space-y-3 text-xs">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  C. Client-Facing Summary &amp; Location Details (Internal Notes Excluded)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Client-Facing Title *
                    </label>
                    <input
                      type="text"
                      value={clientTitle}
                      onChange={(e) => setClientTitle(e.target.value)}
                      required
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Client-Facing Description *
                    </label>
                    <textarea
                      rows={3}
                      value={clientDescription}
                      onChange={(e) => setClientDescription(e.target.value)}
                      required
                      placeholder="Clear, professional summary of completed work visible to the client..."
                      className="w-full p-3 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Work Package</label>
                    <input
                      type="text"
                      value={workPackageLabel}
                      onChange={(e) => setWorkPackageLabel(e.target.value)}
                      placeholder="e.g., WP-03 — Wall Screeding & Painting"
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Work / Capture Date *
                    </label>
                    <input
                      type="date"
                      value={workDate}
                      onChange={(e) => setWorkDate(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Room / Area / Zone
                    </label>
                    <input
                      type="text"
                      value={areaLabel}
                      onChange={(e) => setAreaLabel(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Floor / Level
                    </label>
                    <input
                      type="text"
                      value={floorLevel}
                      onChange={(e) => setFloorLevel(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>
              </div>

              {/* D. Evidence Selection */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      D. Select Verified Photos &amp; Videos ({selectedAssets.length} selected)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Unselected media stays strictly inside the internal vault. Only QC-verified items from this project can be included.
                    </p>
                  </div>
                </div>

                <EvidenceMediaViewer
                  items={candidateAssets}
                  selectable
                  selectedPaths={selectedInternalPaths}
                  onToggleSelect={toggleAsset}
                />

                {eligibleExtraRecords.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>
                        Include Additional QC-Verified Evidence from {evidence.project?.project_code} (Optional)
                      </span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {eligibleExtraRecords.map((rec) => {
                        const checked = includedExtraRecordIds.includes(rec.id);
                        return (
                          <button
                            key={rec.id}
                            type="button"
                            onClick={() => toggleExtraRecord(rec)}
                            className={`text-left p-2.5 rounded-lg border flex items-center gap-2.5 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-emerald-50 border-[#18b892] text-emerald-950'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-[#18b892] border-[#18b892] text-white'
                                  : 'bg-white border-slate-300 text-transparent'
                              }`}
                            >
                              <Check className="w-3 h-3" strokeWidth={3} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-[11px] font-bold truncate">
                                {rec.evidence_ref} · {rec.media_items.length} file(s)
                              </p>
                              <p className="text-[11px] truncate">{rec.title}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer">
                    <FileUp className="w-3.5 h-3.5 text-[#18b892]" />
                    <span>Attach Curated Client Summary / Photo (Optional)</span>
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
                      {extraCuratedFiles.length} curated file(s) staged
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* E. Exact Client Portal Card Preview */
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#18b892] shrink-0" />
                <span>
                  Preview below shows exactly how this progress update will appear to the client in{' '}
                  <strong>Project Progress &amp; Site Updates</strong>. Internal notes and QC logs are strictly excluded.
                </span>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-[#fcfcf9] p-6 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#18b892]">
                      {constructionStage}
                    </p>
                    <h4 className="text-lg font-bold text-slate-900 mt-1">{clientTitle}</h4>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1.5 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {areaLabel}
                        {floorLevel ? ` · ${floorLevel}` : ''}
                      </span>
                      {workPackageLabel && (
                        <span>
                          · Work Package: <strong className="text-slate-700">{workPackageLabel}</strong>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        · <Calendar className="w-3.5 h-3.5 text-slate-400" /> Work Date: {workDate}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700">
                    Verified Progress Record
                  </span>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">{clientDescription}</p>

                <EvidenceMediaViewer
                  items={selectedAssets}
                  variant="gallery"
                  showVaultBadges={false}
                />

                {extraCuratedFiles.length > 0 && (
                  <p className="text-xs text-slate-500">
                    + {extraCuratedFiles.length} newly attached curated file(s) will be uploaded to the Client Released vault on publish.
                  </p>
                )}

                <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Audience: <strong>{AUDIENCE_SCOPE_LABELS[audienceScope]}</strong>
                  </span>
                  <span>
                    Target Project: <strong>{evidence.project?.project_code} — {evidence.project?.name}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          {step === 'compose' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!releaseGuard.allowed || (!loadingContacts && !clientLinked)}
                onClick={() => {
                  if (validateBeforePreviewOrPublish()) setStep('preview');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <span>Preview Client Release</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep('compose')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handlePublish}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{submitting ? 'Publishing to Client Portal...' : 'Publish to Client Portal'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
