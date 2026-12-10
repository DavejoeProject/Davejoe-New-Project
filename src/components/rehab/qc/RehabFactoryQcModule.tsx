import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Beaker,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Eye,
  FileText,
  FlaskConical,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { DemoFinishedBatch, DemoQcInspection } from '../../../data/rehabDemoFixtures';
import {
  QcUiStage,
  RehabQcService,
  RehabQcSnapshot,
  deriveQcUiStage,
  validateQcSplitDecision,
} from '../../../services/rehabQcService';

const STAGE_META: Record<QcUiStage, { label: string; badgeClass: string }> = {
  awaiting_qc: {
    label: 'Awaiting QC',
    badgeClass: 'bg-amber-100 text-amber-900 border border-amber-200',
  },
  under_inspection: {
    label: 'Under Inspection',
    badgeClass: 'bg-blue-100 text-blue-900 border border-blue-200',
  },
  qc_approved: {
    label: 'QC Approved',
    badgeClass: 'bg-emerald-100 text-emerald-900 border border-emerald-200',
  },
  rework_required: {
    label: 'Rework Required',
    badgeClass: 'bg-orange-100 text-orange-900 border border-orange-200',
  },
  qc_rejected: {
    label: 'QC Rejected',
    badgeClass: 'bg-rose-100 text-rose-900 border border-rose-200',
  },
};

export const RehabFactoryQcModule: React.FC = () => {
  const { user, hasCompanyAccess, hasPermission, hasAnyPermission } = useAuth();
  const hasRehabCompanyAccess = hasCompanyAccess('rehab_global');
  const canInspectQc = hasAnyPermission(['rehab.qc.inspect', 'rehab.qc.release']);
  const canReleaseQc = hasPermission('rehab.qc.release');

  const [snapshot, setSnapshot] = useState<RehabQcSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | QcUiStage>('all');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Inspection Modal state
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [evidenceUrls, setEvidenceUrls] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<'passed' | 'rework_required' | 'failed'>('passed');
  const [viscosityCheck, setViscosityCheck] = useState('Pass');
  const [colorMatchCheck, setColorMatchCheck] = useState('Pass');
  const [densityCheck, setDensityCheck] = useState('Pass');
  const [approvedQty, setApprovedQty] = useState<number>(0);
  const [rejectedQty, setRejectedQty] = useState<number>(0);
  const [reworkQty, setReworkQty] = useState<number>(0);
  const [inspectionFindings, setInspectionFindings] = useState('');
  const [qcNotes, setQcNotes] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    const data = await RehabQcService.loadSnapshot();
    setSnapshot(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    if (hasRehabCompanyAccess && canInspectQc) {
      loadData(false);
    } else {
      setLoading(false);
    }
  }, [hasRehabCompanyAccess, canInspectQc, loadData]);

  const showBanner = (type: 'success' | 'error', msg: string) => {
    setBanner({ type, msg });
    window.setTimeout(() => {
      setBanner((prev) => (prev?.msg === msg ? null : prev));
    }, 6500);
  };

  const inspectionByBatchId = useMemo(() => {
    const map = new Map<string, DemoQcInspection>();
    for (const q of snapshot?.inspections || []) {
      map.set(q.batch_id, q);
    }
    return map;
  }, [snapshot]);

  const enrichedBatches = useMemo(() => {
    return (snapshot?.batches || []).map((b) => {
      const inspection = inspectionByBatchId.get(b.id) || null;
      const stage = deriveQcUiStage(b, inspection);
      return { batch: b, inspection, stage };
    });
  }, [snapshot, inspectionByBatchId]);

  const filteredRows = useMemo(() => {
    return enrichedBatches.filter(({ batch, stage }) => {
      if (stageFilter !== 'all' && stage !== stageFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        batch.batch_number.toLowerCase().includes(q) ||
        batch.job_number.toLowerCase().includes(q) ||
        batch.product_name.toLowerCase().includes(q) ||
        batch.product_sku.toLowerCase().includes(q)
      );
    });
  }, [enrichedBatches, stageFilter, search]);

  const selectedEntry = useMemo(
    () => enrichedBatches.find((r) => r.batch.id === selectedBatchId) || null,
    [enrichedBatches, selectedBatchId]
  );

  const openInspectionModal = async (batch: DemoFinishedBatch, inspection: DemoQcInspection | null) => {
    setSelectedBatchId(batch.id);
    const isRejectedOrRework = inspection?.status === 'failed' || inspection?.status === 'rework_required';
    setDecision(
      inspection?.status === 'failed'
        ? 'failed'
        : inspection?.status === 'rework_required'
        ? 'rework_required'
        : 'passed'
    );
    setViscosityCheck(inspection?.viscosity_check || 'Pass');
    setColorMatchCheck(inspection?.color_match_check || 'Pass');
    setDensityCheck(inspection?.density_check || 'Pass');
    const existingApproved = Number(batch.approved_qty || inspection?.approved_qty || 0);
    const existingRejected = Number(batch.reject_qty || inspection?.rejected_qty || 0);
    const existingRework = Number(batch.rework_qty || inspection?.rework_qty || 0);

    if (batch.stock_status === 'qc_hold' && existingApproved === 0 && !isRejectedOrRework) {
      setApprovedQty(batch.quantity_produced);
      setRejectedQty(0);
      setReworkQty(0);
    } else {
      setApprovedQty(existingApproved);
      setRejectedQty(existingRejected);
      setReworkQty(existingRework);
    }

    setInspectionFindings(inspection?.inspection_findings || '');
    setQcNotes(inspection?.notes || '');
    setEvidenceFile(null);

    const paths = inspection?.evidence_paths || [];
    if (snapshot?.mode === 'live' && paths.length > 0) {
      const signed = await RehabQcService.getEvidenceSignedUrls(paths);
      setEvidenceUrls(signed);
    } else {
      setEvidenceUrls({});
    }
  };

  const handleDecisionSwitch = (nextDecision: 'passed' | 'rework_required' | 'failed', producedQty: number) => {
    setDecision(nextDecision);
    if (nextDecision === 'passed') {
      if (approvedQty <= 0) {
        setApprovedQty(Math.max(0, producedQty - rejectedQty - reworkQty));
      }
    } else if (nextDecision === 'rework_required') {
      setApprovedQty(0);
      if (reworkQty === 0) {
        setReworkQty(Math.max(0, producedQty - rejectedQty));
      }
    } else {
      setApprovedQty(0);
      if (rejectedQty === 0) {
        setRejectedQty(Math.max(0, producedQty - reworkQty));
      }
    }
  };

  const handleStartInspection = async (batchId: string) => {
    if (!snapshot) return;
    setSubmitting(true);
    const res = await RehabQcService.startInspection(snapshot.mode, batchId);
    setSubmitting(false);
    if (res.success) {
      showBanner('success', 'Batch moved to Under Inspection.');
      await loadData(true);
    } else {
      showBanner('error', res.error || 'Could not start QC inspection.');
    }
  };

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot || !selectedEntry) return;

    setSubmitting(true);
    const res = await RehabQcService.submitQcDecision(snapshot.mode, {
      batchId: selectedEntry.batch.id,
      producedQty: selectedEntry.batch.quantity_produced,
      producedBy: selectedEntry.batch.produced_by,
      actorId: user?.id,
      canRelease: canReleaseQc,
      decision,
      viscosityCheck,
      colorMatchCheck,
      densityCheck,
      approvedQty,
      rejectedQty,
      reworkQty,
      inspectionFindings: inspectionFindings.trim() || undefined,
      notes: qcNotes.trim() || undefined,
      evidenceFile,
    });
    setSubmitting(false);

    if (res.success) {
      showBanner(
        'success',
        decision === 'passed'
          ? `Batch ${selectedEntry.batch.batch_number} QC Approved (${approvedQty} approved, ${rejectedQty} rejected, ${reworkQty} rework). Ready for Inventory Acceptance.`
          : `Batch ${selectedEntry.batch.batch_number} quarantined (${decision === 'rework_required' ? 'Rework Required' : 'QC Rejected'}).`
      );
      setSelectedBatchId(null);
      await loadData(true);
    } else {
      showBanner('error', res.error || 'Failed to record QC decision.');
    }
  };

  if (!hasRehabCompanyAccess || !canInspectQc) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-xl mx-auto my-8 space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-slate-900">Rehab Factory QC Access Restricted</h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          Rehab Factory Quality Control requires explicit <span className="font-mono font-semibold">rehab_global</span> company access
          and <span className="font-mono font-semibold">rehab.qc.inspect</span> or <span className="font-mono font-semibold">rehab.qc.release</span> permission.
          Contact Management or Executive Director to authorize access.
        </p>
      </div>
    );
  }

  const awaitingCount = enrichedBatches.filter((r) => r.stage === 'awaiting_qc').length;
  const inspectingCount = enrichedBatches.filter((r) => r.stage === 'under_inspection').length;
  const approvedCount = enrichedBatches.filter((r) => r.stage === 'qc_approved').length;
  const rejectedReworkCount = enrichedBatches.filter(
    (r) => r.stage === 'rework_required' || r.stage === 'qc_rejected'
  ).length;

  const selectedJob = selectedEntry
    ? snapshot?.jobs.find((j) => j.id === selectedEntry.batch.job_id) || null
    : null;
  const selectedConsumptions = selectedEntry
    ? (snapshot?.consumptions || []).filter((c) => c.job_id === selectedEntry.batch.job_id)
    : [];
  const selectedSoDBlocked = Boolean(
    selectedEntry && user?.id && selectedEntry.batch.produced_by === user.id
  );
  const selectedIsEditable = selectedEntry?.batch.stock_status === 'qc_hold';

  const splitValidation = selectedEntry
    ? validateQcSplitDecision({
        producedQty: selectedEntry.batch.quantity_produced,
        decision,
        approvedQty,
        rejectedQty,
        reworkQty,
        producedBy: selectedEntry.batch.produced_by,
        actorId: user?.id,
        canRelease: canReleaseQc,
      })
    : { valid: true, error: null };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-slate-900 text-emerald-400 rounded-sm">
              Entity: Rehab Global
            </span>
            <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-900 rounded-sm">
              Independent QC Authority
            </span>
            {snapshot?.mode === 'demo' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded-sm">
                <Database className="w-3 h-3" />
                DEMO DATA (Read-Only)
              </span>
            )}
          </div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2 mt-1">
            <ShieldCheck className="w-5 h-5 text-[#18b892]" />
            <span>Rehab Paint Factory — QC Inspection &amp; Batch Release</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect finished paint batches held in QC HOLD, validate physical parameters, split approved vs rejected/rework quantities, and authorize release for finished inventory.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-xl cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#18b892]' : ''}`} />
          Refresh QC Queue
        </button>
      </div>

      {/* Demo Warning */}
      {snapshot?.mode === 'demo' && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
          <Database className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">DEMO DATA (Read-Only Preview Mode)</p>
            <p className="text-amber-800">{snapshot.demoReason} Write RPCs fail closed cleanly until live migrations are applied.</p>
          </div>
        </div>
      )}

      {/* Inspect-only notice if user has inspect without release */}
      {!canReleaseQc && (
        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center gap-2">
          <Eye className="w-4 h-4 text-blue-700 shrink-0" />
          <span>
            You hold <strong>rehab.qc.inspect</strong> view/inspection access only. Final batch release requires <strong>rehab.qc.release</strong> permission.
          </span>
        </div>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
            <span>{banner.msg}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-amber-700">Awaiting QC</span>
          <p className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{loading ? '...' : awaitingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Held in QC HOLD cage</p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-blue-700">Under Inspection</span>
          <p className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{loading ? '...' : inspectingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Active lab testing</p>
        </div>
        <div className="bg-white rounded-xl border border-emerald-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-emerald-700">QC Approved</span>
          <p className="text-2xl font-extrabold font-mono text-emerald-700 mt-1">{loading ? '...' : approvedCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Released / accepted into stock</p>
        </div>
        <div className="bg-white rounded-xl border border-rose-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-rose-700">Rejected / Rework</span>
          <p className="text-2xl font-extrabold font-mono text-rose-700 mt-1">{loading ? '...' : rejectedReworkCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Quarantined from finished stock</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch #, job #, product or SKU..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#18b892]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `All (${enrichedBatches.length})` },
              { id: 'awaiting_qc', label: `Awaiting QC (${awaitingCount})` },
              { id: 'under_inspection', label: `Under Inspection (${inspectingCount})` },
              { id: 'qc_approved', label: `QC Approved (${approvedCount})` },
              { id: 'rework_required', label: 'Rework Required' },
              { id: 'qc_rejected', label: 'QC Rejected' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStageFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                stageFilter === f.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* QC Batch Queue */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Batch &amp; Job</th>
                <th className="px-4 py-3 font-bold">Finished Paint Product</th>
                <th className="px-4 py-3 font-bold text-right">Produced</th>
                <th className="px-4 py-3 font-bold text-right">QC Split (App / Rej / Rew)</th>
                <th className="px-4 py-3 font-bold">QC Status</th>
                <th className="px-4 py-3 font-bold">Lab Summary / Inspector</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Loading Rehab finished paint QC queue...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No production batches match the selected QC filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ batch, inspection, stage }) => {
                  const meta = STAGE_META[stage];
                  const isHold = batch.stock_status === 'qc_hold';
                  return (
                    <tr key={batch.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900">{batch.batch_number}</p>
                        <p className="text-[11px] text-slate-500">{batch.job_number}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{batch.product_name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{batch.product_sku} • Yield {batch.yield_pct}%</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                        {batch.quantity_produced}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px]">
                        <span className="text-emerald-700 font-bold">{batch.approved_qty}</span>
                        {' / '}
                        <span className="text-rose-700 font-bold">{batch.reject_qty}</span>
                        {' / '}
                        <span className="text-amber-700 font-bold">{batch.rework_qty}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-600 max-w-xs">
                        {inspection?.viscosity_check ? (
                          <p className="font-medium text-slate-800">
                            Visc: {inspection.viscosity_check} • Shade: {inspection.color_match_check || '—'}
                          </p>
                        ) : (
                          <p className="text-slate-400">Awaiting laboratory test inputs</p>
                        )}
                        <p className="text-slate-500 truncate">{batch.qc_inspected_by_name || `Producer: ${batch.produced_by_name}`}</p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openInspectionModal(batch, inspection)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                            isHold
                              ? 'bg-[#18b892] hover:bg-[#149e7d] text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                          }`}
                        >
                          <FlaskConical className="w-3.5 h-3.5" />
                          {isHold ? 'Inspect & Decide' : 'View QC Record'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspection & Release Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 bg-slate-900 text-white rounded-sm">
                    {selectedEntry.batch.batch_number}
                  </span>
                  <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${STAGE_META[selectedEntry.stage].badgeClass}`}>
                    {STAGE_META[selectedEntry.stage].label}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  {selectedEntry.batch.product_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBatchId(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitDecision} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* SoD Notice */}
              {selectedSoDBlocked && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Separation of Duties Enforcement</p>
                    <p>You are recorded as the operator who produced this batch. Another authorized QC Officer must inspect and release it.</p>
                  </div>
                </div>
              )}

              {/* Batch & Production Metadata Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Production Job</span>
                  <p className="font-mono font-bold text-slate-900 mt-0.5">{selectedEntry.batch.job_number}</p>
                  <p className="text-[11px] text-slate-500">{selectedJob?.formula_code || 'Approved Formula'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Quantity Produced</span>
                  <p className="font-mono text-lg font-extrabold text-slate-900">{selectedEntry.batch.quantity_produced} units</p>
                  <p className="text-[11px] text-slate-500">QC Sample: {selectedEntry.batch.qc_sample_qty} • Yield: {selectedEntry.batch.yield_pct}%</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Containers &amp; Location</span>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {selectedEntry.batch.containers_filled} filled / {selectedEntry.batch.containers_packaged} packed
                  </p>
                  <p className="text-[11px] text-slate-500">{selectedEntry.batch.warehouse_location}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Operator / Machine</span>
                  <p className="font-bold text-slate-900 mt-0.5">{selectedEntry.batch.produced_by_name}</p>
                  <p className="text-[11px] text-slate-500">{selectedJob?.machine_name || 'Production Floor'}</p>
                </div>
              </div>

              {/* Production Observations */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="font-bold text-slate-800 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    Production Job Observations
                  </p>
                  <p className="text-slate-600">{selectedJob?.stage_notes || 'No stage exceptions noted by production floor.'}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="font-bold text-slate-800 flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5 text-slate-500" />
                    Batch Output Submission Notes
                  </p>
                  <p className="text-slate-600">{selectedEntry.batch.notes || 'Submitted into QC HOLD cage for laboratory testing.'}</p>
                </div>
              </div>

              {/* Raw Material Consumption & Wastage */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800">Raw Material Consumption, Spillage &amp; Wastage Log</span>
                  <span className="text-[11px] text-slate-500">{selectedConsumptions.length} material line(s)</span>
                </div>
                {selectedConsumptions.length === 0 ? (
                  <p className="p-4 text-slate-400 text-center">No consumption variances logged separately for this job.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2">Material</th>
                          <th className="px-3 py-2 text-right">BOM Expected</th>
                          <th className="px-3 py-2 text-right">Actual Used</th>
                          <th className="px-3 py-2 text-right">Wastage / Spillage</th>
                          <th className="px-3 py-2">Variance Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedConsumptions.map((c) => (
                          <tr key={c.id}>
                            <td className="px-3 py-2 font-semibold text-slate-800">{c.raw_material_name}</td>
                            <td className="px-3 py-2 text-right font-mono">{c.expected_bom_qty} {c.unit_of_measure}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold">{c.actual_consumed_qty} {c.unit_of_measure}</td>
                            <td className="px-3 py-2 text-right font-mono text-rose-700">
                              {c.wastage_qty + c.spillage_qty} {c.unit_of_measure}
                            </td>
                            <td className="px-3 py-2 text-slate-600">{c.variance_reason || 'Within BOM tolerance'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Supporting Evidence Viewer */}
              {(selectedEntry.inspection?.evidence_paths?.length || 0) > 0 && (
                <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <p className="font-bold text-slate-800">Supporting QC Evidence (Private Bucket)</p>
                  <div className="flex flex-wrap gap-2">
                    {selectedEntry.inspection?.evidence_paths?.map((path) => {
                      const signed = evidenceUrls[path];
                      return signed ? (
                        <a
                          key={path}
                          href={signed}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg font-semibold text-slate-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {path.split('/').pop()}
                        </a>
                      ) : (
                        <span key={path} className="px-2.5 py-1 bg-slate-100 rounded-lg text-slate-600 font-mono">
                          {path.split('/').pop()}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Start Inspection Banner when Pending */}
              {selectedIsEditable && selectedEntry.stage === 'awaiting_qc' && !selectedSoDBlocked && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-blue-950">Step 1: Begin Laboratory QC Inspection</p>
                    <p className="text-blue-800">Mark this batch as "Under Inspection" while laboratory viscosity, shade, and density checks are in progress.</p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleStartInspection(selectedEntry.batch.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start Inspection
                  </button>
                </div>
              )}

              {/* Physical Test Parameters & Decision Controls */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Beaker className="w-4 h-4 text-[#18b892]" />
                    <span>Laboratory Test Findings &amp; Quantity Release Split</span>
                  </h4>
                  <span className="text-[11px] font-mono text-slate-600">
                    Produced: <strong>{selectedEntry.batch.quantity_produced}</strong> units
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Viscosity Check (KU)</label>
                    <input
                      type="text"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={viscosityCheck}
                      onChange={(e) => setViscosityCheck(e.target.value)}
                      placeholder="e.g. Pass (98 KU)"
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Colour Match (ΔE)</label>
                    <input
                      type="text"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={colorMatchCheck}
                      onChange={(e) => setColorMatchCheck(e.target.value)}
                      placeholder="e.g. Pass (ΔE 0.25)"
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Density / Spec Gravity</label>
                    <input
                      type="text"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={densityCheck}
                      onChange={(e) => setDensityCheck(e.target.value)}
                      placeholder="e.g. Pass (1.38 g/cm3)"
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                </div>

                {/* QC Decision Selector */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">QC Disposition Decision *</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      onClick={() => handleDecisionSwitch('passed', selectedEntry.batch.quantity_produced)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        decision === 'passed'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Approve &amp; Release QC</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Releases approved quantity for Inventory Acceptance.</p>
                    </button>

                    <button
                      type="button"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      onClick={() => handleDecisionSwitch('rework_required', selectedEntry.batch.quantity_produced)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        decision === 'rework_required'
                          ? 'bg-orange-50 border-orange-500 text-orange-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        <RotateCcw className="w-4 h-4 text-orange-600" />
                        <span>Require Rework</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Quarantines batch and routes job back for rework.</p>
                    </button>

                    <button
                      type="button"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      onClick={() => handleDecisionSwitch('failed', selectedEntry.batch.quantity_produced)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        decision === 'failed'
                          ? 'bg-rose-50 border-rose-500 text-rose-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        <XCircle className="w-4 h-4 text-rose-600" />
                        <span>Reject Batch</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Fails QC and blocks any transfer into saleable stock.</p>
                    </button>
                  </div>
                </div>

                {/* Quantity Split Inputs */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-emerald-800 mb-1">Approved Saleable Qty</label>
                    <input
                      type="number"
                      min="0"
                      max={selectedEntry.batch.quantity_produced}
                      step="1"
                      disabled={!selectedIsEditable || !canReleaseQc || decision !== 'passed'}
                      value={approvedQty}
                      onChange={(e) => setApprovedQty(Number(e.target.value))}
                      className="w-full h-9 px-3 bg-white border border-emerald-300 rounded-lg font-mono font-bold disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-rose-800 mb-1">Rejected / Scrap Qty</label>
                    <input
                      type="number"
                      min="0"
                      max={selectedEntry.batch.quantity_produced}
                      step="1"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={rejectedQty}
                      onChange={(e) => setRejectedQty(Number(e.target.value))}
                      className="w-full h-9 px-3 bg-white border border-rose-300 rounded-lg font-mono font-bold disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-amber-800 mb-1">Rework Qty</label>
                    <input
                      type="number"
                      min="0"
                      max={selectedEntry.batch.quantity_produced}
                      step="1"
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={reworkQty}
                      onChange={(e) => setReworkQty(Number(e.target.value))}
                      className="w-full h-9 px-3 bg-white border border-amber-300 rounded-lg font-mono font-bold disabled:bg-slate-100"
                    />
                  </div>
                </div>

                {!splitValidation.valid && selectedIsEditable && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                    {splitValidation.error}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Technical Inspection Findings</label>
                    <textarea
                      rows={2}
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={inspectionFindings}
                      onChange={(e) => setInspectionFindings(e.target.value)}
                      placeholder="Hegman fineness, opacity %, drying time, container seal integrity..."
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">QC Release / Quarantine Remarks</label>
                    <textarea
                      rows={2}
                      disabled={!selectedIsEditable || !canReleaseQc}
                      value={qcNotes}
                      onChange={(e) => setQcNotes(e.target.value)}
                      placeholder="Instructions for Finished Goods Officer or Production Rework team..."
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                </div>

                {selectedIsEditable && canReleaseQc && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Attach Lab COA / QC Evidence (Private Bucket: rehab-qc-evidence)
                    </label>
                    <label className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                      <Upload className="w-3.5 h-3.5 text-slate-500" />
                      <span className="text-slate-700">
                        {evidenceFile ? evidenceFile.name : 'Choose PDF or image test report (optional)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        className="hidden"
                        onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedBatchId(null)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                {selectedIsEditable && canReleaseQc && (
                  <button
                    type="submit"
                    disabled={submitting || !splitValidation.valid || selectedSoDBlocked}
                    className={`px-5 py-2 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50 ${
                      decision === 'passed'
                        ? 'bg-[#18b892] hover:bg-[#149e7d]'
                        : decision === 'rework_required'
                        ? 'bg-orange-600 hover:bg-orange-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {submitting
                      ? 'Recording Decision...'
                      : decision === 'passed'
                      ? `Approve & Release (${approvedQty} units)`
                      : decision === 'rework_required'
                      ? 'Send to Rework Quarantine'
                      : 'Reject Batch'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
