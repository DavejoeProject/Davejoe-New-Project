import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ClientPortalService, PortalProjectSummary, formatDateTime } from '../../services/clientPortalService';
import {
  CLIENT_SUBMISSION_CATEGORY_LABELS,
  CLIENT_SUBMISSION_STATUS_META,
  ClientSubmissionStatus,
  ClientSubmittedEvidenceRecord,
  EvidenceWorkflowService,
  canActorReviewClientSubmission,
} from '../../services/evidenceWorkflowService';
import { StatusText } from '../client-portal/ClientPortalShared';
import { EvidenceMediaViewer } from './EvidenceMediaViewer';

interface ClientSubmissionsReviewModuleProps {
  fixedProjectId?: string;
}

const REVIEW_STATUS_OPTIONS: { value: Exclude<ClientSubmissionStatus, 'client_submitted'>; label: string }[] = [
  { value: 'received', label: 'Received' },
  { value: 'under_internal_review', label: 'Under Internal Review' },
  { value: 'technical_review', label: 'Technical / QC Review' },
  { value: 'clarification_requested', label: 'Clarification Requested from Client' },
  { value: 'action_required', label: 'Action Required' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

export const ClientSubmissionsReviewModule: React.FC<ClientSubmissionsReviewModuleProps> = ({
  fixedProjectId,
}) => {
  const { user, currentRoleKey, hasPermission } = useAuth();
  const isLeadership = currentRoleKey === 'management' || currentRoleKey === 'executive_director';

  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<PortalProjectSummary[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState(fixedProjectId || '');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [submissions, setSubmissions] = useState<ClientSubmittedEvidenceRecord[]>([]);
  const [selected, setSelected] = useState<ClientSubmittedEvidenceRecord | null>(null);

  const [nextStatus, setNextStatus] =
    useState<Exclude<ClientSubmissionStatus, 'client_submitted'>>('under_internal_review');
  const [internalNotes, setInternalNotes] = useState('');
  const [clientResponseNote, setClientResponseNote] = useState('');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pid = fixedProjectId || selectedProjectFilter || undefined;
      const [projList, subList] = await Promise.all([
        ClientPortalService.getAllProjectsSummary(),
        EvidenceWorkflowService.fetchClientSubmissionsInternal(pid),
      ]);
      setProjects(projList);
      setSubmissions(subList);

      if (selected) {
        const refreshed = subList.find((s) => s.id === selected.id) || subList[0] || null;
        setSelected(refreshed);
      } else {
        setSelected(subList[0] || null);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load client-submitted evidence.');
    } finally {
      setLoading(false);
    }
  }, [fixedProjectId, selectedProjectFilter, selected?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selected) return;
    setNextStatus(
      selected.workflow_status === 'client_submitted' ? 'received' : selected.workflow_status
    );
    setInternalNotes(selected.internal_review_notes || '');
    setClientResponseNote(selected.client_response_note || '');
    setResolutionSummary(selected.resolution_summary || '');
  }, [selected]);

  const filtered = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter !== 'all' && s.workflow_status !== statusFilter) return false;
      if (!term) return true;
      return (
        s.submission_ref.toLowerCase().includes(term) ||
        s.title.toLowerCase().includes(term) ||
        s.area_label.toLowerCase().includes(term) ||
        (s.submitted_by_name || '').toLowerCase().includes(term)
      );
    });
  }, [submissions, statusFilter, searchQuery]);

  const handleTriageSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;

    if (selected.subject_user_id && user?.id && selected.subject_user_id === user.id) {
      setError('Conflict of interest: You cannot review a concern naming yourself.');
      return;
    }

    const reviewGuard = canActorReviewClientSubmission({
      roleKey: currentRoleKey,
      hasReviewPermission: hasPermission('evidence.review_client_submissions'),
      hasVerifyPermission: hasPermission('evidence.qc_verify'),
      actorUserId: user?.id,
      subjectUserId: selected.subject_user_id,
      assignedReviewerId: selected.assigned_reviewer_id,
      isConfidential: selected.is_confidential,
      targetProjectId: selected.project_id,
      assignedProjectIds: projects.map((p) => p.id),
    });
    if (!reviewGuard.allowed) {
      setError(reviewGuard.reason || 'You are not authorized to review this client submission.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const updated = await EvidenceWorkflowService.updateClientSubmissionStatus({
        submissionId: selected.id,
        workflowStatus: nextStatus,
        internalReviewNotes: internalNotes.trim() || undefined,
        clientResponseNote: clientResponseNote.trim() || undefined,
        resolutionSummary: resolutionSummary.trim() || undefined,
      });
      setNotice(
        `${updated.submission_ref} updated to "${CLIENT_SUBMISSION_STATUS_META[updated.workflow_status].label}".`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to update client submission.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#18b892] text-white flex items-center justify-center shrink-0">
            <MessageSquareWarning className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#18b892]">
              Client-Submitted Evidence &amp; Concerns Intake
            </p>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              Separate from internal site evidence and commercial variations. Confidential complaints use isolated vault encryption and automatically exclude named staff subjects at database level.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadData()}
          className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ref, area, title, client..."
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
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status"
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
        >
          <option value="all">All Statuses</option>
          <option value="client_submitted">Submitted by Client</option>
          {REVIEW_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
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

      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Submission List */}
          <div className="xl:col-span-5 space-y-2.5 max-h-[760px] overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                No client evidence submissions found.
              </div>
            ) : (
              filtered.map((item) => {
                const st = CLIENT_SUBMISSION_STATUS_META[item.workflow_status];
                const active = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                      active
                        ? 'border-[#18b892] bg-[#18b892]/5 shadow-xs'
                        : item.is_confidential
                          ? 'border-rose-200 bg-rose-50/30 hover:border-rose-300'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        {item.is_confidential && <Lock className="w-3.5 h-3.5 text-rose-600" />}
                        {item.submission_ref}
                      </span>
                      <StatusText label={st.label} tone={st.tone} />
                    </div>
                    <p className="text-xs font-bold text-slate-800 line-clamp-1">{item.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.project?.project_code} · {item.area_label} · {CLIENT_SUBMISSION_CATEGORY_LABELS[item.category]}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Submitted by {item.submitted_by_name || 'Client'} · {formatDateTime(item.created_at)}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Detail & Triage Form */}
          <div className="xl:col-span-7">
            {!selected ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                Select a client submission to inspect supporting media and manage review status.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{selected.submission_ref}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                        {CLIENT_SUBMISSION_CATEGORY_LABELS[selected.category]}
                      </span>
                      {selected.is_confidential && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[11px]">
                          <Lock className="w-3 h-3" /> Confidential Management Only
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{selected.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selected.project?.project_code} — {selected.project?.name} · Area: <strong className="text-slate-800">{selected.area_label}</strong>
                      {selected.floor_level ? ` (${selected.floor_level})` : ''} · Submitted by {selected.submitted_by_name}
                    </p>
                  </div>
                  <StatusText
                    label={CLIENT_SUBMISSION_STATUS_META[selected.workflow_status].label}
                    tone={CLIENT_SUBMISSION_STATUS_META[selected.workflow_status].tone}
                  />
                </div>

                {selected.is_confidential && !isLeadership && selected.assigned_reviewer_id !== user?.id && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      Confidential submissions are restricted to Management Leadership or the assigned independent reviewer.
                    </span>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                  {selected.description}
                </div>

                {selected.subject_description && (
                  <p className="text-xs text-rose-700 font-medium">
                    Named Subject / Reference: {selected.subject_description}
                  </p>
                )}

                <div>
                  <p className="text-xs font-bold text-slate-800 mb-1">Client Supporting Evidence</p>
                  <EvidenceMediaViewer
                    items={selected.attachments}
                    emptyText="No files attached to this client submission."
                  />
                </div>

                <form onSubmit={handleTriageSave} className="space-y-4 pt-3 border-t border-slate-100 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Workflow Stage *</label>
                      <select
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(
                            e.target.value as Exclude<ClientSubmissionStatus, 'client_submitted'>
                          )
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {REVIEW_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Internal Review &amp; Investigation Notes (Never Visible to Client)
                    </label>
                    <textarea
                      rows={2}
                      value={internalNotes}
                      onChange={(e) => setInternalNotes(e.target.value)}
                      placeholder="Internal triage assessment, technical checks, root cause notes..."
                      className="w-full p-3 rounded-xl border border-slate-200"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Client-Facing Response / Clarification Request Note
                    </label>
                    <textarea
                      rows={2}
                      value={clientResponseNote}
                      onChange={(e) => setClientResponseNote(e.target.value)}
                      placeholder="Visible to client in My Submissions..."
                      className="w-full p-3 rounded-xl border border-slate-200"
                    />
                  </div>

                  {(nextStatus === 'resolved' || nextStatus === 'closed') && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Resolution Summary
                      </label>
                      <textarea
                        rows={2}
                        value={resolutionSummary}
                        onChange={(e) => setResolutionSummary(e.target.value)}
                        placeholder="Summary of actions taken and closure verification..."
                        className="w-full p-3 rounded-xl border border-slate-200"
                      />
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                    >
                      {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Save Triage &amp; Notify Client</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
