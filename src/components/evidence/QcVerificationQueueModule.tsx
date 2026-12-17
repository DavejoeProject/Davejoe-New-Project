import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { ClientPortalService, PortalProjectSummary, formatDateTime } from '../../services/clientPortalService';
import {
  EVIDENCE_CATEGORY_LABELS,
  EvidenceVerificationDecision,
  EvidenceVerificationRecord,
  EvidenceWorkflowService,
  ProjectEvidenceRecord,
  QC_DECISION_META,
  QcChecklist,
  StoredMediaAsset,
  WORKFLOW_STATUS_META,
  canActorVerifyEvidence,
  inferConstructionStage,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { HelpTip } from '../help/HelpTip';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface QcVerificationQueueModuleProps {
  fixedProjectId?: string;
}

const DEFAULT_CHECKLIST: QcChecklist = {
  workmanship_meets_standard: true,
  matches_approved_spec: true,
  substrate_prepared_properly: true,
  area_clean_and_safe: true,
  media_clear_and_unambiguous: true,
};

export const QcVerificationQueueModule: React.FC<QcVerificationQueueModuleProps> = ({
  fixedProjectId,
}) => {
  const { user, profile, currentRoleKey, hasPermission } = useAuth();
  const actorName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email ||
    'QC Officer';

  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<PortalProjectSummary[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState(fixedProjectId || '');
  const [statusFilter, setStatusFilter] = useState<string>('internal_pending_verification');
  const [supervisorFilter, setSupervisorFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [evidenceList, setEvidenceList] = useState<ProjectEvidenceRecord[]>([]);
  const [verifications, setVerifications] = useState<EvidenceVerificationRecord[]>([]);
  const [selectedEvidence, setSelectedEvidence] = useState<ProjectEvidenceRecord | null>(null);
  const [inspections, setInspections] = useState<
    { id: string; inspection_type: string; status: string; scheduled_date?: string | null }[]
  >([]);

  // QC Decision Form State
  const [decision, setDecision] = useState<EvidenceVerificationDecision>('verified');
  const [checklist, setChecklist] = useState<QcChecklist>(DEFAULT_CHECKLIST);
  const [findingsSummary, setFindingsSummary] = useState('');
  const [correctiveInstructions, setCorrectiveInstructions] = useState('');
  const [linkedInspectionId, setLinkedInspectionId] = useState('');
  const [inspectionReference, setInspectionReference] = useState('');
  const [qcFiles, setQcFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError(null);
      try {
        const pid = fixedProjectId || selectedProjectFilter || undefined;
        const [projList, evList, verList] = await Promise.all([
          ClientPortalService.getAllProjectsSummary(),
          EvidenceWorkflowService.fetchProjectEvidenceRegister(pid),
          EvidenceWorkflowService.fetchProjectVerificationRecords(pid),
        ]);
        setProjects(projList);
        setEvidenceList(evList);
        setVerifications(verList);

        if (selectedEvidence) {
          const refreshed = evList.find((e) => e.id === selectedEvidence.id) || null;
          setSelectedEvidence(refreshed);
        } else {
          const firstPending =
            evList.find((e) => e.workflow_status === 'internal_pending_verification') || evList[0] || null;
          setSelectedEvidence(firstPending);
        }
      } catch (err: any) {
        if (!silent) setError(err?.message || 'Unable to load QC verification queue.');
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
    const channelName = `qc-verification-queue-${fixedProjectId || 'all'}`;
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'evidence_verification_records', filter: filterOpt }, triggerReload)
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [fixedProjectId, loadData]);

  useEffect(() => {
    if (!selectedEvidence?.project_id) {
      setInspections([]);
      return;
    }
    EvidenceWorkflowService.fetchProjectTechnicalInspectionsLight(selectedEvidence.project_id).then(
      setInspections
    );
  }, [selectedEvidence?.project_id]);

  const supervisors = useMemo(() => {
    const names = new Set<string>();
    evidenceList.forEach((e) => {
      if (e.submitted_by_name) names.add(e.submitted_by_name);
    });
    return Array.from(names).sort();
  }, [evidenceList]);

  const filteredQueue = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return evidenceList.filter((item) => {
      if (statusFilter !== 'all' && item.workflow_status !== statusFilter) return false;
      if (supervisorFilter && item.submitted_by_name !== supervisorFilter) return false;
      if (!term) return true;
      return (
        item.evidence_ref.toLowerCase().includes(term) ||
        item.title.toLowerCase().includes(term) ||
        item.area_label.toLowerCase().includes(term) ||
        (item.project?.name || '').toLowerCase().includes(term)
      );
    });
  }, [evidenceList, statusFilter, supervisorFilter, searchQuery]);

  const verifyGuard = useMemo(() => {
    if (!selectedEvidence) return { allowed: false, reason: 'Select an evidence item.' };
    return canActorVerifyEvidence({
      roleKey: currentRoleKey,
      hasVerifyPermission: hasPermission('evidence.qc_verify'),
      actorUserId: user?.id,
      submittedByUserId: selectedEvidence.submitted_by,
      targetProjectId: selectedEvidence.project_id,
      assignedProjectIds: projects.map((p) => p.id),
    });
  }, [selectedEvidence, currentRoleKey, hasPermission, user?.id, projects]);

  const selectedHistory = useMemo(
    () =>
      selectedEvidence
        ? verifications.filter((v) => v.evidence_id === selectedEvidence.id)
        : [],
    [selectedEvidence, verifications]
  );

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvidence || !user?.id) return;
    if (!verifyGuard.allowed) {
      setError(verifyGuard.reason || 'You are not permitted to verify this submission.');
      return;
    }
    if (!findingsSummary.trim()) {
      setError('Technical QC findings summary is required.');
      return;
    }
    if (
      decision !== 'verified' &&
      !correctiveInstructions.trim()
    ) {
      setError('Provide clear corrective instructions or reasons when rejecting or requesting additional evidence.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      let attachments: StoredMediaAsset[] = [];
      if (qcFiles.length > 0) {
        attachments = await EvidenceWorkflowService.uploadInternalEvidenceFiles(
          selectedEvidence.project_id,
          user.id,
          qcFiles,
          actorName
        );
      }

      const ver = await EvidenceWorkflowService.submitQcVerification({
        evidenceId: selectedEvidence.id,
        decision,
        findingsSummary: findingsSummary.trim(),
        correctiveInstructions: correctiveInstructions.trim() || undefined,
        qcChecklist: checklist,
        linkedInspectionId: linkedInspectionId || null,
        inspectionReference: inspectionReference.trim() || null,
        supportingAttachments: attachments,
      });

      setNotice(
        decision === 'verified'
          ? `${ver.verification_ref}: Evidence QC verified and routed to the Client Release Queue. It remains hidden from clients until formally released.`
          : `${ver.verification_ref}: QC decision (${QC_DECISION_META[decision].label}) logged internally and returned to Site Supervision.`
      );
      setFindingsSummary('');
      setCorrectiveInstructions('');
      setLinkedInspectionId('');
      setInspectionReference('');
      setQcFiles([]);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to record QC verification decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-sky-50/80 border border-sky-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-900">
              Technical &amp; QC Evidence Verification Gate
              <HelpTip label="About QC verification" content="QC checks whether submitted work meets the approved specification and workmanship standard. A QC pass moves evidence to the Client Release Queue; it does not publish it to the client." />
            </p>
            <p className="text-xs text-sky-800 mt-0.5 leading-relaxed">
              Verified does not mean released. QC approval advances evidence to the Client Release Queue only; rejected or corrective items remain strictly internal. Uploaders cannot verify their own submissions.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadData()}
          className="h-9 px-3 rounded-lg border border-sky-200 bg-white hover:bg-sky-50 text-xs font-semibold text-sky-900 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Queue
        </button>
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

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ref, area, title..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs"
          />
        </div>

        {!fixedProjectId && (
          <select
            value={selectedProjectFilter}
            onChange={(e) => setSelectedProjectFilter(e.target.value)}
            aria-label="Filter project"
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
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
          value={supervisorFilter}
          onChange={(e) => setSupervisorFilter(e.target.value)}
          aria-label="Filter uploader"
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
        >
          <option value="">All Uploaders</option>
          {supervisors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status"
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
        >
          <option value="internal_pending_verification">Pending QC Verification</option>
          <option value="all">All Evidence Items</option>
          <option value="qc_verified">QC Verified</option>
          <option value="qc_rejected">QC Rejected</option>
          <option value="additional_evidence_requested">Additional Evidence Requested</option>
          <option value="corrective_work_requested">Corrective Work Required</option>
        </select>
      </div>

      {/* Split Workspace: Queue + Detailed Verification Panel */}
      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left Queue */}
          <div className="xl:col-span-5 space-y-2.5 max-h-[760px] overflow-y-auto pr-1">
            {filteredQueue.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                No evidence items in this queue view.
              </div>
            ) : (
              filteredQueue.map((item) => {
                const st = WORKFLOW_STATUS_META[item.workflow_status];
                const active = selectedEvidence?.id === item.id;
                const isSelf = item.submitted_by === user?.id;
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
                      <StatusText label={st.label} tone={st.tone} />
                    </div>
                    <p className="text-xs font-bold text-slate-800 line-clamp-1">{item.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.project?.project_code} · {item.area_label} · By {item.submitted_by_name || 'Staff'}
                    </p>
                    {isSelf && (
                      <p className="text-[10px] font-semibold text-amber-700">
                        Self-uploaded: blocked from self-verification
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Right Inspection & Decision Detail */}
          <div className="xl:col-span-7">
            {!selectedEvidence ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                Select an evidence item from the queue to inspect media, specifications, and record a QC verification decision.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{selectedEvidence.evidence_ref}</span>
                      <span className="font-mono text-slate-500">Version {selectedEvidence.current_version}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-[#18b892]">
                        {selectedEvidence.construction_stage ||
                          inferConstructionStage(
                            selectedEvidence.evidence_category,
                            selectedEvidence.milestone_label
                          )}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">
                        {EVIDENCE_CATEGORY_LABELS[selectedEvidence.evidence_category]}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{selectedEvidence.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedEvidence.project?.project_code} — {selectedEvidence.project?.name} · Area: <strong className="text-slate-800">{selectedEvidence.area_label}</strong>
                      {selectedEvidence.floor_level ? ` (${selectedEvidence.floor_level})` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Uploaded by {selectedEvidence.submitted_by_name || 'Staff'} on {formatDateTime(selectedEvidence.captured_at)}
                    </p>
                  </div>
                  <StatusText
                    label={WORKFLOW_STATUS_META[selectedEvidence.workflow_status].label}
                    tone={WORKFLOW_STATUS_META[selectedEvidence.workflow_status].tone}
                  />
                </div>

                {selectedEvidence.internal_notes && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    <strong>Supervisor Notes: </strong>
                    {selectedEvidence.internal_notes}
                  </div>
                )}

                {selectedEvidence.resubmission_notes && (
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
                    <strong>Resubmission / Rectification Notes: </strong>
                    {selectedEvidence.resubmission_notes}
                  </div>
                )}

                <div>
                  <p className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">Original Internal Media <HelpTip content="Review the original files submitted by the site team. Confirm the location, stage and work are visible clearly before making a decision." /></p>
                  <EvidenceMediaViewer items={selectedEvidence.media_items} />
                </div>

                {/* Separation of Duties Guard */}
                {!verifyGuard.allowed ? (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">QC Decision Locked (Separation of Duties)</p>
                      <p className="mt-0.5">{verifyGuard.reason}</p>
                    </div>
                  </div>
                ) : selectedEvidence.workflow_status === 'released_to_client' ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    This item has already been released to the Client Portal. Use the Client Release Queue for corrections or withdrawals.
                  </div>
                ) : (
                  <form onSubmit={handleDecisionSubmit} className="space-y-4 pt-3 border-t border-slate-100">
                    <h4 className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Record Independent QC Verification Decision
                      <HelpTip label="How to record a QC decision" content="Review the original evidence and checklist, record specific findings, then choose Verify, Reject, More Photos or Corrective Work. Give corrective instructions for every non-verified decision. Uploaders cannot approve their own evidence." />
                    </h4>

                    {/* 5-Point Technical QC Checklist */}
                    <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">Technical quality checklist <HelpTip content="Mark each requirement only after checking the work and its evidence. Unticked or failed checks should be explained in the findings and corrective instructions." /></p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                      {(
                        [
                          ['workmanship_meets_standard', 'Workmanship meets Davejoe QA standard'],
                          ['matches_approved_spec', 'Matches approved colour / finish specification'],
                          ['substrate_prepared_properly', 'Substrate preparation & protection verified'],
                          ['area_clean_and_safe', 'Area clean, safe & free of trade damage'],
                          ['media_clear_and_unambiguous', 'Evidence media clear, well-lit & unambiguous'],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="flex items-center gap-2 cursor-pointer text-slate-700">
                          <input
                            type="checkbox"
                            checked={checklist[key]}
                            onChange={(e) =>
                              setChecklist((prev) => ({ ...prev, [key]: e.target.checked }))
                            }
                            className="rounded border-slate-300 text-[#18b892]"
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>

                    {/* 4 Decision Buttons */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setDecision('verified')}
                        className={`p-2.5 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          decision === 'verified'
                            ? 'bg-emerald-50 border-[#18b892] text-[#18b892]'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecision('rejected')}
                        className={`p-2.5 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          decision === 'rejected'
                            ? 'bg-rose-50 border-rose-500 text-rose-700'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecision('additional_evidence_requested')}
                        className={`p-2.5 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          decision === 'additional_evidence_requested'
                            ? 'bg-amber-50 border-amber-500 text-amber-800'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" /> More Photos
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecision('corrective_work_requested')}
                        className={`p-2.5 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          decision === 'corrective_work_requested'
                            ? 'bg-rose-50 border-rose-500 text-rose-800'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" /> Corrective Work
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
                          Link Technical Inspection (Optional) <HelpTip content="Connect this review to an existing technical inspection record for traceability. Leave blank when no formal inspection is linked." />
                        </div>
                        <select
                          value={linkedInspectionId}
                          onChange={(e) => setLinkedInspectionId(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                        >
                          <option value="">No linked technical inspection</option>
                          {inspections.map((ins) => (
                            <option key={ins.id} value={ins.id}>
                              {ins.inspection_type} ({ins.status})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
                          Inspection Reference / Standard <HelpTip content="Enter the applicable checklist, drawing, specification or inspection reference used to assess this work." />
                        </div>
                        <input
                          type="text"
                          value={inspectionReference}
                          onChange={(e) => setInspectionReference(e.target.value)}
                          placeholder="e.g., QC-INS-2026-014"
                          className="w-full h-9 px-3 rounded-lg border border-slate-200"
                        />
                      </div>
                    </div>

                    <div className="text-xs space-y-3">
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
                          QC Findings &amp; Technical Notes * <HelpTip content="Record objective findings: what was inspected, what passed or failed, and how the result compares with the approved specification." />
                        </div>
                        <textarea
                          rows={3}
                          value={findingsSummary}
                          onChange={(e) => setFindingsSummary(e.target.value)}
                          required
                          placeholder="Record surface quality assessment, specification compliance, and verification findings..."
                          className="w-full p-3 rounded-xl border border-slate-200"
                        />
                      </div>

                      {decision !== 'verified' && (
                        <div>
                          <div className="mb-1 flex items-center gap-1.5 font-semibold text-rose-700">
                            Corrective Work / Evidence Request Instructions * <HelpTip content="State the exact correction or missing evidence required, where it applies and what must be resubmitted for reinspection." />
                          </div>
                          <textarea
                            rows={2}
                            value={correctiveInstructions}
                            onChange={(e) => setCorrectiveInstructions(e.target.value)}
                            required
                            placeholder="Specify exact rectification required or missing camera angles/documents..."
                            className="w-full p-3 rounded-xl border border-rose-200 bg-rose-50/40"
                          />
                        </div>
                      )}

                      <div>
                        <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">QC reference attachments <HelpTip content="Attach marked-up photos, close-up images or supporting documents that explain a finding or show exactly where corrective work is needed." /></div>
                        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer">
                          <FileUp className="w-3.5 h-3.5 text-[#18b892]" />
                          <span>Attach QC Reference Photos / Snag Markup (Optional)</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,application/pdf"
                            onChange={(e) => {
                              const files = Array.from(e.target.files || []);
                              if (files.length) setQcFiles((prev) => [...prev, ...files]);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        {qcFiles.length > 0 && (
                          <span className="ml-2 text-[11px] text-slate-500">
                            {qcFiles.length} QC file(s) staged
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                      >
                        {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>
                          {submitting
                            ? 'Recording QC Decision...'
                            : `Submit QC Decision: ${QC_DECISION_META[decision].label}`}
                        </span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Historical QC Audit Records */}
                {selectedHistory.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 space-y-2">
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Audit Trail — Previous QC Reviews <HelpTip content="This read-only history records previous QC decisions, reviewers, findings and evidence versions for traceability." />
                    </p>
                    {selectedHistory.map((h) => (
                      <div key={h.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-800">{h.verification_ref} (v{h.evidence_version})</span>
                          <StatusText
                            label={QC_DECISION_META[h.decision].label}
                            tone={QC_DECISION_META[h.decision].tone}
                          />
                        </div>
                        <p className="text-slate-700">{h.findings_summary}</p>
                        {h.corrective_instructions && (
                          <p className="text-rose-700 font-medium">Instruction: {h.corrective_instructions}</p>
                        )}
                        <p className="text-[10px] text-slate-400">
                          Reviewed by {h.reviewer_name || 'QC Officer'} · {formatDateTime(h.reviewed_at)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
