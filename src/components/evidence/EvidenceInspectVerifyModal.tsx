import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateTime } from '../../services/clientPortalService';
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
  resolveProjectClientName,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface EvidenceInspectVerifyModalProps {
  evidence: ProjectEvidenceRecord;
  verifications: EvidenceVerificationRecord[];
  workPackageLabel?: string | null;
  actorUserId?: string | null;
  actorName: string;
  currentRoleKey?: string | null;
  hasVerifyPermission: boolean;
  assignedProjectIds: string[];
  onClose: () => void;
  onSuccess: (message: string) => Promise<void> | void;
}

const DEFAULT_CHECKLIST: QcChecklist = {
  workmanship_meets_standard: true,
  matches_approved_spec: true,
  substrate_prepared_properly: true,
  area_clean_and_safe: true,
  media_clear_and_unambiguous: true,
};

export const EvidenceInspectVerifyModal: React.FC<EvidenceInspectVerifyModalProps> = ({
  evidence,
  verifications,
  workPackageLabel,
  actorUserId,
  actorName,
  currentRoleKey,
  hasVerifyPermission,
  assignedProjectIds,
  onClose,
  onSuccess,
}) => {
  const [decision, setDecision] = useState<EvidenceVerificationDecision>('verified');
  const [checklist, setChecklist] = useState<QcChecklist>(DEFAULT_CHECKLIST);
  const [findingsSummary, setFindingsSummary] = useState('');
  const [correctiveInstructions, setCorrectiveInstructions] = useState('');
  const [linkedInspectionId, setLinkedInspectionId] = useState('');
  const [inspectionReference, setInspectionReference] = useState('');
  const [qcFiles, setQcFiles] = useState<File[]>([]);
  const [inspections, setInspections] = useState<
    { id: string; inspection_type: string; status: string; scheduled_date?: string | null }[]
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    EvidenceWorkflowService.fetchProjectTechnicalInspectionsLight(evidence.project_id)
      .then(setInspections)
      .catch(() => setInspections([]));
  }, [evidence.project_id]);

  const verifyGuard = useMemo(
    () =>
      canActorVerifyEvidence({
        roleKey: currentRoleKey,
        hasVerifyPermission,
        actorUserId,
        submittedByUserId: evidence.submitted_by,
        targetProjectId: evidence.project_id,
        assignedProjectIds,
      }),
    [currentRoleKey, hasVerifyPermission, actorUserId, evidence.submitted_by, evidence.project_id, assignedProjectIds]
  );

  const clientName = resolveProjectClientName(evidence.project);
  const stageLabel =
    evidence.construction_stage ||
    inferConstructionStage(evidence.evidence_category, evidence.milestone_label);
  const statusMeta = WORKFLOW_STATUS_META[evidence.workflow_status];
  const itemHistory = useMemo(
    () => verifications.filter((v) => v.evidence_id === evidence.id),
    [verifications, evidence.id]
  );

  const canRecordQc =
    verifyGuard.allowed && evidence.workflow_status !== 'released_to_client';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUserId) return;
    if (!verifyGuard.allowed) {
      setError(verifyGuard.reason || 'You are not permitted to verify this submission.');
      return;
    }
    if (!findingsSummary.trim()) {
      setError('QC findings comment is required.');
      return;
    }
    if (decision !== 'verified' && !correctiveInstructions.trim()) {
      setError('Provide clear rejection or corrective reasons when not verifying.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      let attachments: StoredMediaAsset[] = [];
      if (qcFiles.length > 0) {
        attachments = await EvidenceWorkflowService.uploadInternalEvidenceFiles(
          evidence.project_id,
          actorUserId,
          qcFiles,
          actorName
        );
      }

      const ver = await EvidenceWorkflowService.submitQcVerification({
        evidenceId: evidence.id,
        decision,
        findingsSummary: findingsSummary.trim(),
        correctiveInstructions: correctiveInstructions.trim() || undefined,
        qcChecklist: checklist,
        linkedInspectionId: linkedInspectionId || null,
        inspectionReference: inspectionReference.trim() || null,
        supportingAttachments: attachments,
      });

      const msg =
        decision === 'verified'
          ? `${ver.verification_ref}: ${evidence.evidence_ref} passed QC verification and is now ready for authorised Client Release.`
          : `${ver.verification_ref}: ${QC_DECISION_META[decision].label} logged internally for ${evidence.evidence_ref}.`;
      await onSuccess(msg);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to record QC verification decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-end"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-3xl h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {evidence.evidence_ref} · v{evidence.current_version}
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-[#18b892]">{stageLabel}</span>
              <StatusText label={statusMeta.label} tone={statusMeta.tone} />
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1 truncate">{evidence.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspection panel"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Structured Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-400 block text-[11px] font-semibold uppercase tracking-wider">
                Project &amp; Linked Client
              </span>
              <p className="font-semibold text-slate-900 mt-0.5">
                {evidence.project?.project_code} — {evidence.project?.name}
              </p>
              <p className="text-slate-600 mt-0.5">
                Client: <strong className="text-slate-800">{clientName || 'No linked client'}</strong>
              </p>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] font-semibold uppercase tracking-wider">
                Location &amp; Classification
              </span>
              <p className="font-semibold text-slate-900 mt-0.5">
                {evidence.area_label}
                {evidence.floor_level ? ` · ${evidence.floor_level}` : ''}
              </p>
              <p className="text-slate-600 mt-0.5">
                {EVIDENCE_CATEGORY_LABELS[evidence.evidence_category]}
                {workPackageLabel ? ` · ${workPackageLabel}` : ''}
              </p>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] font-semibold uppercase tracking-wider">
                Captured &amp; Uploaded By
              </span>
              <p className="font-medium text-slate-800 mt-0.5 tabular-nums">
                {formatDateTime(evidence.captured_at)}
              </p>
              <p className="text-slate-600 mt-0.5">{evidence.submitted_by_name || 'Site Staff'}</p>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] font-semibold uppercase tracking-wider">
                Milestone / Trade Activity
              </span>
              <p className="font-medium text-slate-800 mt-0.5">
                {evidence.milestone_label || '—'}
              </p>
              <p className="text-slate-600 mt-0.5">{evidence.work_activity || '—'}</p>
            </div>
          </div>

          {evidence.internal_notes && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950">
              <p className="font-bold uppercase tracking-wider text-[10px] text-amber-800 mb-1">
                Internal Site Notes (Never Shown to Client)
              </p>
              <p>{evidence.internal_notes}</p>
            </div>
          )}

          {evidence.resubmission_notes && (
            <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
              <p className="font-bold uppercase tracking-wider text-[10px] text-sky-800 mb-1">
                Resubmission / Rectification Notes
              </p>
              <p>{evidence.resubmission_notes}</p>
            </div>
          )}

          {/* Media Viewer */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Internal Evidence Media ({evidence.media_items.length})
            </h4>
            <EvidenceMediaViewer items={evidence.media_items} />
          </div>

          {/* QC Action Section */}
          {!verifyGuard.allowed ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-900">QC Verification Action Locked</p>
                <p className="mt-0.5 text-slate-600">{verifyGuard.reason}</p>
              </div>
            </div>
          ) : evidence.workflow_status === 'released_to_client' ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0" />
              <span>
                This evidence record has already been released to the Client Portal. Manage active releases in the Release History tab.
              </span>
            </div>
          ) : (
            canRecordQc && (
              <form
                onSubmit={handleSubmit}
                className="space-y-4 pt-4 border-t border-slate-200"
              >
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#18b892]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Independent QC Inspection &amp; Verification
                  </h4>
                </div>

                {/* 5-point Checklist */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                  {(
                    [
                      ['workmanship_meets_standard', 'Workmanship meets Davejoe QA standard'],
                      ['matches_approved_spec', 'Matches approved colour / material spec'],
                      ['substrate_prepared_properly', 'Substrate preparation & protection verified'],
                      ['area_clean_and_safe', 'Area clean, safe & free of trade damage'],
                      ['media_clear_and_unambiguous', 'Media clear, well-lit & accurate for record'],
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

                {/* Decision Buttons */}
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      Link Technical Inspection (Optional)
                    </label>
                    <select
                      value={linkedInspectionId}
                      onChange={(e) => setLinkedInspectionId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="">No linked inspection</option>
                      {inspections.map((ins) => (
                        <option key={ins.id} value={ins.id}>
                          {ins.inspection_type} ({ins.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Inspection Reference / Standard
                    </label>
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      QC Findings &amp; Comment *
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={findingsSummary}
                      onChange={(e) => setFindingsSummary(e.target.value)}
                      placeholder="Record internal inspection notes, compliance findings, and verification outcome..."
                      className="w-full p-3 rounded-xl border border-slate-200"
                    />
                  </div>

                  {decision !== 'verified' && (
                    <div>
                      <label className="block font-semibold text-rose-700 mb-1">
                        Mandatory Rejection / Corrective Reason *
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={correctiveInstructions}
                        onChange={(e) => setCorrectiveInstructions(e.target.value)}
                        placeholder="State clearly why this evidence is rejected or what additional photos/rectification are required..."
                        className="w-full p-3 rounded-xl border border-rose-200 bg-rose-50/40"
                      />
                    </div>
                  )}

                  <div>
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer">
                      <FileUp className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>Attach QC Markup / Reference File (Optional)</span>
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
                      <span className="ml-2 text-[11px] text-slate-600">
                        {qcFiles.length} file(s) staged
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {submitting
                        ? 'Saving QC Decision...'
                        : `Submit Decision: ${QC_DECISION_META[decision].label}`}
                    </span>
                  </button>
                </div>
              </form>
            )
          )}

          {/* Historical QC Audit Trail */}
          {itemHistory.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Internal QC Verification Audit Trail
              </p>
              {itemHistory.map((h) => (
                <div
                  key={h.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-800">
                      {h.verification_ref} (v{h.evidence_version})
                    </span>
                    <StatusText
                      label={QC_DECISION_META[h.decision].label}
                      tone={QC_DECISION_META[h.decision].tone}
                    />
                  </div>
                  <p className="text-slate-700">{h.findings_summary}</p>
                  {h.corrective_instructions && (
                    <p className="text-rose-700 font-medium">
                      Corrective Instruction: {h.corrective_instructions}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    Reviewed by {h.reviewer_name || 'QC Officer'} · {formatDateTime(h.reviewed_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
