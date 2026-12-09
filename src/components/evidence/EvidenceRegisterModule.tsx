import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileUp,
  Filter,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ClientPortalService, PortalProjectSummary, formatDateTime } from '../../services/clientPortalService';
import {
  EVIDENCE_CATEGORY_LABELS,
  EvidenceCategory,
  EvidenceVerificationRecord,
  EvidenceWorkflowService,
  ProjectEvidenceRecord,
  QC_DECISION_META,
  StoredMediaAsset,
  WORKFLOW_STATUS_META,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface EvidenceRegisterModuleProps {
  fixedProjectId?: string;
}

export const EvidenceRegisterModule: React.FC<EvidenceRegisterModuleProps> = ({
  fixedProjectId,
}) => {
  const { user, profile, hasPermission } = useAuth();
  const canUploadEvidence = hasPermission('evidence.upload');
  const actorName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email ||
    'Site Staff';

  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<PortalProjectSummary[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(fixedProjectId || '');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [evidenceList, setEvidenceList] = useState<ProjectEvidenceRecord[]>([]);
  const [verifications, setVerifications] = useState<EvidenceVerificationRecord[]>([]);
  const [workPackages, setWorkPackages] = useState<
    { id: string; package_code: string; title: string; floor_level?: string | null }[]
  >([]);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New Internal Evidence Form State
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [formProjectId, setFormProjectId] = useState(fixedProjectId || '');
  const [workPackageId, setWorkPackageId] = useState('');
  const [areaLabel, setAreaLabel] = useState('');
  const [floorLevel, setFloorLevel] = useState('');
  const [milestoneLabel, setMilestoneLabel] = useState('');
  const [workActivity, setWorkActivity] = useState('');
  const [evidenceCategory, setEvidenceCategory] = useState<EvidenceCategory>('site_progress');
  const [title, setTitle] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [capturedDateTime, setCapturedDateTime] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Resubmission Modal State (for rejected / additional_evidence / corrective_work items)
  const [resubmitTarget, setResubmitTarget] = useState<ProjectEvidenceRecord | null>(null);
  const [resubmitFiles, setResubmitFiles] = useState<File[]>([]);
  const [resubmitNotes, setResubmitNotes] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projList, evList, verList] = await Promise.all([
        ClientPortalService.getAllProjectsSummary(),
        EvidenceWorkflowService.fetchProjectEvidenceRegister(
          fixedProjectId || selectedProjectFilter || undefined
        ),
        EvidenceWorkflowService.fetchProjectVerificationRecords(
          fixedProjectId || selectedProjectFilter || undefined
        ),
      ]);
      setProjects(projList);
      setEvidenceList(evList);
      setVerifications(verList);

      if (!fixedProjectId && !formProjectId && projList.length > 0) {
        setFormProjectId(projList[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load internal evidence register.');
    } finally {
      setLoading(false);
    }
  }, [fixedProjectId, selectedProjectFilter, formProjectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const pid = fixedProjectId || formProjectId;
    if (!pid) {
      setWorkPackages([]);
      return;
    }
    EvidenceWorkflowService.fetchProjectWorkPackagesLight(pid).then(setWorkPackages);
  }, [fixedProjectId, formProjectId]);

  const filteredEvidence = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return evidenceList.filter((item) => {
      if (statusFilter !== 'all' && item.workflow_status !== statusFilter) return false;
      if (!term) return true;
      return (
        item.evidence_ref.toLowerCase().includes(term) ||
        item.title.toLowerCase().includes(term) ||
        item.area_label.toLowerCase().includes(term) ||
        (item.submitted_by_name || '').toLowerCase().includes(term) ||
        (item.project?.name || '').toLowerCase().includes(term)
      );
    });
  }, [evidenceList, statusFilter, searchQuery]);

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
        workPackageId: workPackageId || null,
        floorLevel: floorLevel.trim() || null,
        milestoneLabel: milestoneLabel.trim() || null,
        workActivity: workActivity.trim() || null,
        internalNotes: internalNotes.trim() || null,
        capturedAt: capturedDateTime ? new Date(capturedDateTime).toISOString() : undefined,
      });

      setNotice(
        `Internal evidence ${created.evidence_ref} saved as "Internal · Pending QC Verification". It is strictly hidden from clients until QC verification and authorised release.`
      );
      setTitle('');
      setAreaLabel('');
      setFloorLevel('');
      setMilestoneLabel('');
      setWorkActivity('');
      setInternalNotes('');
      setPendingFiles([]);
      setShowUploadForm(false);
      await loadData();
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
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to resubmit corrective evidence.');
    } finally {
      setResubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Separation Governance Banner */}
      <div className="bg-amber-50/80 border border-amber-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-900">
              Internal Evidence — Not Visible to Client
            </p>
            <p className="text-xs text-amber-800/90 mt-0.5 leading-relaxed">
              Uploaded does not mean verified. Verified does not mean released. All site uploads enter the private internal bucket and require independent QC verification plus authorised Client Release before clients can see them.
            </p>
          </div>
        </div>

        {canUploadEvidence ? (
          <button
            type="button"
            onClick={() => setShowUploadForm((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold shadow-xs shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showUploadForm ? 'Close Upload Form' : 'Upload Internal Evidence'}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100/80 border border-amber-300 text-[11px] font-semibold text-amber-900 shrink-0">
            <Lock className="w-3.5 h-3.5" />
            <span>Read-only (evidence.upload not granted)</span>
          </span>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Internal</p>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1">{counts.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">Pending QC</p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">{counts.pending}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">QC Returned / Rejected</p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">{counts.needsAction}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600">QC Verified (Internal)</p>
          <p className="text-xl font-bold font-mono text-sky-700 mt-1">{counts.verified}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#18b892]">Released to Client</p>
          <p className="text-xl font-bold font-mono text-[#18b892] mt-1">{counts.released}</p>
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

      {/* Upload Internal Site Evidence Form */}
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
                Files upload strictly into the private internal vault. Supervisors cannot verify or release their own uploads.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
              Default Status: Pending QC Verification
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {!fixedProjectId && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project *</label>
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
              <label className="block font-semibold text-slate-700 mb-1">Evidence Category *</label>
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
              <label className="block font-semibold text-slate-700 mb-1">Work Package (Optional)</label>
              <select
                value={workPackageId}
                onChange={(e) => setWorkPackageId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                <option value="">General / No specific package</option>
                {workPackages.map((wp) => (
                  <option key={wp.id} value={wp.id}>
                    {wp.package_code} — {wp.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Area / Room / Zone *</label>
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
              <label className="block font-semibold text-slate-700 mb-1">Floor / Level</label>
              <input
                type="text"
                value={floorLevel}
                onChange={(e) => setFloorLevel(e.target.value)}
                placeholder="e.g., First Floor / Mezzanine"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Milestone / Work Activity</label>
              <input
                type="text"
                value={milestoneLabel}
                onChange={(e) => setMilestoneLabel(e.target.value)}
                placeholder="e.g., Skim Coat & Primer Applied"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Evidence Title *</label>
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
              <label className="block font-semibold text-slate-700 mb-1">Capture Timestamp</label>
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
              <label className="block font-semibold text-slate-700 mb-1">Work Activity / Trade Detail</label>
              <input
                type="text"
                value={workActivity}
                onChange={(e) => setWorkActivity(e.target.value)}
                placeholder="e.g., Dulux Trade Vinyl Matt 2nd Coat"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Internal Site Notes (Never Shown to Client)
              </label>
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
            <p className="text-[11px] text-slate-500">
              Supports multiple JPG, PNG, WebP, MP4, MOV, WebM, PDF files (max 50MB each). Stored in private internal vault.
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

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ref, area, title, uploader..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs"
            />
          </div>

          {!fixedProjectId && (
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
          )}

          <div className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="internal_pending_verification">Pending QC Verification</option>
              <option value="qc_verified">QC Verified (Awaiting Release)</option>
              <option value="qc_rejected">QC Rejected</option>
              <option value="additional_evidence_requested">Additional Evidence Requested</option>
              <option value="corrective_work_requested">Corrective Work Required</option>
              <option value="released_to_client">Released to Client</option>
              <option value="withdrawn_from_client">Withdrawn</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadData()}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#18b892]' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Register List */}
      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        </div>
      ) : filteredEvidence.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
          <Camera className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No internal site evidence records match your filter</p>
          <p className="text-xs text-slate-500">
            Upload site photos, videos, or inspection documents above to begin Technical/QC verification.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredEvidence.map((item) => {
            const st = WORKFLOW_STATUS_META[item.workflow_status];
            const itemVerifications = verifications.filter((v) => v.evidence_id === item.id);
            const canResubmit = [
              'qc_rejected',
              'additional_evidence_requested',
              'corrective_work_requested',
            ].includes(item.workflow_status);

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{item.evidence_ref}</span>
                      <span className="font-mono text-[11px] text-slate-500">v{item.current_version}</span>
                      {item.project && (
                        <span className="text-[11px] font-semibold text-[#18b892]">
                          {item.project.project_code} · {item.project.name}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500">
                        {EVIDENCE_CATEGORY_LABELS[item.evidence_category]}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 mt-1">{item.title}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Area: <strong className="text-slate-700">{item.area_label}</strong>
                      {item.floor_level ? ` · ${item.floor_level}` : ''}
                      {item.milestone_label ? ` · Milestone: ${item.milestone_label}` : ''}
                      {' · '}Uploaded by <strong className="text-slate-700">{item.submitted_by_name || 'Staff'}</strong> ({formatDateTime(item.captured_at)})
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusText label={st.label} tone={st.tone} />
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
                </div>

                {item.internal_notes && (
                  <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
                    <span className="font-semibold text-slate-800">Internal Site Notes: </span>
                    {item.internal_notes}
                  </div>
                )}

                <EvidenceMediaViewer items={item.media_items} />

                {itemVerifications.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      QC Verification History (Internal)
                    </p>
                    {itemVerifications.map((ver) => {
                      const dMeta = QC_DECISION_META[ver.decision];
                      return (
                        <div
                          key={ver.id}
                          className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs flex flex-wrap items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-700">{ver.verification_ref}</span>
                              <StatusText label={dMeta.label} tone={dMeta.tone} />
                              <span className="text-slate-500">
                                by {ver.reviewer_name || 'QC Officer'} · {formatDateTime(ver.reviewed_at)}
                              </span>
                            </div>
                            <p className="text-slate-700">{ver.findings_summary}</p>
                            {ver.corrective_instructions && (
                              <p className="text-rose-700 font-medium">
                                Corrective instruction: {ver.corrective_instructions}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Resubmit Corrective Evidence Modal */}
      {resubmitTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleResubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-mono text-amber-700 font-bold">{resubmitTarget.evidence_ref}</p>
                <h3 className="text-base font-bold text-slate-900">Upload Corrective / Additional Evidence</h3>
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
                <label className="block font-semibold text-slate-700 mb-1">Corrective Work / Resubmission Notes *</label>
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
