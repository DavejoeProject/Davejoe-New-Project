import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { RehabOperatorService, RehabOperatorSnapshot } from '../../../services/rehabOperatorService';

interface OperatorModuleProps {
  snapshot: RehabOperatorSnapshot;
  actorId?: string;
  onRefresh: () => Promise<void>;
  onBanner: (type: 'success' | 'error', msg: string) => void;
  onJumpTab: (tab: 'jobs' | 'materials' | 'execution' | 'machines' | 'qc-safety') => void;
}

// ----------------------------------------------------------------------------
// 1. OPERATOR OVERVIEW (11 KPIs + Quick Touch Actions)
// ----------------------------------------------------------------------------
export const OperatorOverviewModule: React.FC<OperatorModuleProps> = ({ snapshot, onJumpTab }) => {
  const activeJobs = snapshot.jobs.filter((j) => j.status === 'in_progress');
  const queuedJobs = snapshot.jobs.filter((j) => ['planned', 'materials_requested', 'materials_issued'].includes(j.status));
  const pendingAck = snapshot.handoverRequests.filter((h) => h.status === 'issued_pending_ack').length;
  const openDiscrepancies = snapshot.handoverDiscrepancies.filter((d) => d.status === 'open').length;
  const pendingQcBatches = snapshot.finishedBatches.filter((b) => b.stock_status === 'qc_hold').length;
  const reworkJobs = snapshot.jobs.filter((j) => j.status === 'qc_rejected_rework').length;
  const runningMachines = snapshot.machines.filter((m) => m.status === 'running').length;
  const downOrMaintMachines = snapshot.machines.filter((m) => m.status === 'maintenance_required' || m.status === 'down').length;
  const avgYield =
    snapshot.finishedBatches.length > 0
      ? Math.round(
          (snapshot.finishedBatches.reduce((sum, b) => sum + Number(b.yield_pct || 0), 0) / snapshot.finishedBatches.length) * 10
        ) / 10
      : 100;
  const totalDowntimeMins = snapshot.downtimeLogs.reduce((sum, d) => sum + Number(d.duration_mins || 0), 0);
  const safetyClearToday = snapshot.safetyChecklists.filter((s) => s.ppe_verified && s.ventilation_ok).length;

  const kpis = [
    { label: 'Active Jobs Running', value: activeJobs.length, tone: 'text-emerald-700' },
    { label: 'Queued / Ready Jobs', value: queuedJobs.length, tone: 'text-slate-900' },
    { label: 'Handovers Awaiting Ack', value: pendingAck, tone: 'text-blue-700' },
    { label: 'Open Handover Discrepancies', value: openDiscrepancies, tone: 'text-rose-700' },
    { label: 'Batches in QC HOLD', value: pendingQcBatches, tone: 'text-amber-700' },
    { label: 'QC Rework Required', value: reworkJobs, tone: 'text-rose-700' },
    { label: 'Average Batch Yield', value: `${avgYield}%`, tone: 'text-emerald-700' },
    { label: 'Machines Running', value: runningMachines, tone: 'text-emerald-700' },
    { label: 'Machines Needing Maint.', value: downOrMaintMachines, tone: 'text-amber-700' },
    { label: 'Logged Downtime (mins)', value: totalDowntimeMins, tone: 'text-slate-800' },
    { label: 'Verified Safety Checks', value: safetyClearToday, tone: 'text-emerald-700' },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k.label}</p>
            <p className={`text-2xl font-extrabold font-mono mt-1 ${k.tone}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Tablet-Friendly Touch Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onJumpTab('materials')}
          className="min-h-[52px] px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <ClipboardCheck className="w-4 h-4" />
          Acknowledge Handover ({pendingAck})
        </button>
        <button
          type="button"
          onClick={() => onJumpTab('execution')}
          className="min-h-[52px] px-4 py-3 rounded-xl bg-[#18b892] hover:bg-[#149e7d] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <Play className="w-4 h-4" />
          Log Batch Consumption / QC Hold
        </button>
        <button
          type="button"
          onClick={() => onJumpTab('machines')}
          className="min-h-[52px] px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <Wrench className="w-4 h-4" />
          Pre-Op Machine Checklist
        </button>
        <button
          type="button"
          onClick={() => onJumpTab('qc-safety')}
          className="min-h-[52px] px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <ShieldAlert className="w-4 h-4" />
          Shift PPE &amp; HSE Log
        </button>
      </div>

      {/* Floor Handover Alert */}
      {snapshot.handoverDiscrepancies.length > 0 && (
        <div className="bg-white rounded-xl border border-rose-200 p-4 space-y-2 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-rose-700">
              <AlertTriangle className="w-4 h-4" />
              Flagged Material Handover Discrepancy
            </span>
            <button type="button" onClick={() => onJumpTab('materials')} className="text-xs font-bold text-blue-600 hover:underline cursor-pointer">
              Review Floor Requests →
            </button>
          </div>
          {snapshot.handoverDiscrepancies.slice(0, 1).map((d) => (
            <p key={d.id} className="text-xs text-slate-700">
              <strong className="font-mono">{d.request_number}</strong> ({d.raw_material_name}): Requested{' '}
              <strong>{d.requested_qty}{d.unit_of_measure}</strong> / Issued <strong>{d.issued_qty}{d.unit_of_measure}</strong> / Acknowledged{' '}
              <strong>{d.acknowledged_qty}{d.unit_of_measure}</strong> ({d.discrepancy_qty}{d.unit_of_measure} variance — {d.reason}).
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 2. PRODUCTION JOBS QUEUE & READ-ONLY BOM / FORMULA VIEWER
// ----------------------------------------------------------------------------
export const ProductionJobsQueueModule: React.FC<OperatorModuleProps> = ({ snapshot, onJumpTab }) => {
  const [selectedJobId, setSelectedJobId] = useState(snapshot.jobs[0]?.id || '');
  const activeJob = snapshot.jobs.find((j) => j.id === selectedJobId) || snapshot.jobs[0];
  const formula = activeJob ? snapshot.formulas.find((f) => f.id === activeJob.formula_id) : undefined;
  const ingredients = formula
    ? snapshot.formulaIngredients.filter((i) => i.formula_id === formula.id).sort((a, b) => a.sequence_order - b.sequence_order)
    : [];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left: Assigned Jobs Queue */}
      <div className="xl:col-span-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Assigned Production Jobs</h2>
          <span className="text-xs font-semibold text-slate-500">{snapshot.jobs.length} job(s)</span>
        </div>
        <div className="space-y-2.5">
          {snapshot.jobs.map((job) => {
            const selected = activeJob?.id === job.id;
            return (
              <button
                key={job.id}
                type="button"
                onClick={() => setSelectedJobId(job.id)}
                className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer min-h-[72px] ${
                  selected
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-mono text-xs font-extrabold">{job.job_number}</span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                      job.status === 'in_progress'
                        ? 'bg-emerald-500 text-slate-950'
                        : job.status === 'qc_rejected_rework'
                        ? 'bg-rose-500 text-white'
                        : job.status === 'pending_qc'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {job.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-sm font-bold leading-snug">{job.product_name}</p>
                <p className={`text-[11px] mt-1 ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                  Target: {job.target_qty} {job.planned_unit} • Machine: {job.machine_name || 'Unassigned'}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Read-Only Approved BOM & Formula Viewer */}
      <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#18b892]" />
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Read-Only Approved BOM &amp; Mixing Formula
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-700 rounded-sm">
                <Lock className="w-3 h-3" /> Locked Spec
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1">
              {formula ? `${formula.formula_code} (v${formula.version_number})` : 'Standard Mixing Spec'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onJumpTab('execution')}
            className="min-h-[44px] px-4 py-2 bg-[#18b892] hover:bg-[#149e7d] text-white text-xs font-bold rounded-lg cursor-pointer"
          >
            Execute Job Stage →
          </button>
        </div>

        {formula && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Batch Yield</span>
                <p className="font-mono font-bold text-slate-900">{formula.batch_yield_qty} {formula.yield_unit}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Mixing Duration</span>
                <p className="font-mono font-bold text-slate-900">{formula.mixing_time_mins} mins</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Scheduled Date</span>
                <p className="font-mono font-bold text-slate-900">{activeJob?.scheduled_date}</p>
              </div>
            </div>

            <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-1">
              <p className="font-bold text-emerald-950">Mixing &amp; Dispersion Instructions</p>
              <p className="text-slate-700 leading-relaxed">{formula.mixing_instructions}</p>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
              <p className="font-bold text-amber-950">Safety &amp; PPE Precautions</p>
              <p className="text-amber-900 leading-relaxed">{formula.safety_precautions}</p>
            </div>
          </div>
        )}

        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Formula Bill of Materials (No Cost Data Exposed)
          </h4>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Seq</th>
                  <th className="px-3 py-2.5 font-bold">Ingredient</th>
                  <th className="px-3 py-2.5 font-bold">Stage</th>
                  <th className="px-3 py-2.5 font-bold text-right">BOM Qty</th>
                  <th className="px-3 py-2.5 font-bold text-right">Tol.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ingredients.map((ing) => (
                  <tr key={ing.id}>
                    <td className="px-3 py-2.5 font-mono font-bold">#{ing.sequence_order}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-slate-900">{ing.raw_material_name}</p>
                      <p className="font-mono text-[10px] text-slate-500">{ing.raw_material_sku}</p>
                    </td>
                    <td className="px-3 py-2.5 capitalize text-slate-600">{ing.addition_stage.replace(/_/g, ' ')}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                      {ing.qty_per_batch} {ing.unit_of_measure}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">±{ing.tolerance_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 3. OPERATOR MATERIAL REQUESTS & RECEIPT ACKNOWLEDGEMENT MODAL
// ----------------------------------------------------------------------------
export const OperatorMaterialRequestsModule: React.FC<OperatorModuleProps> = ({ snapshot, onRefresh, onBanner }) => {
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [jobId, setJobId] = useState(snapshot.jobs[0]?.id || '');
  const [matId, setMatId] = useState(snapshot.rawMaterialOptions[0]?.id || '');
  const [reqQty, setReqQty] = useState(250);
  const [extraReason, setExtraReason] = useState('');
  const [reqNotes, setReqNotes] = useState('');

  // Acknowledge / Discrepancy modal
  const [ackReqId, setAckReqId] = useState<string | null>(null);
  const [ackQty, setAckQty] = useState<number>(0);
  const [discReason, setDiscReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeAckReq = snapshot.handoverRequests.find((h) => h.id === ackReqId);
  const hasMismatch = Boolean(activeAckReq && Math.abs(activeAckReq.issued_qty - ackQty) > 0.0001);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const res = await RehabOperatorService.requestMaterialHandover(snapshot.mode, {
      jobId,
      rawMaterialId: matId,
      requestedQty: reqQty,
      extraQtyReason: extraReason.trim() || undefined,
      notes: reqNotes.trim() || undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner('success', `Material handover request ${res.reference || ''} sent to Factory Inventory.`);
      setReqModalOpen(false);
      setExtraReason('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to submit material request.');
    }
  };

  const handleAckSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ackReqId) return;
    if (hasMismatch && !discReason.trim()) {
      onBanner('error', 'A discrepancy explanation is mandatory whenever Acknowledged Qty differs from Issued Qty.');
      return;
    }
    setSubmitting(true);
    const res = await RehabOperatorService.acknowledgeMaterialHandover(snapshot.mode, {
      requestId: ackReqId,
      acknowledgedQty: ackQty,
      discrepancyReason: hasMismatch ? discReason.trim() : undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner(
        'success',
        hasMismatch
          ? 'Receipt acknowledged with DISCREPANCY FLAGGED for Inventory reconciliation.'
          : 'Material receipt acknowledged cleanly.'
      );
      setAckReqId(null);
      setDiscReason('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to acknowledge receipt.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Raw Material Requests &amp; Physical Receipt Verification</h2>
          <p className="text-xs text-slate-500">
            Verify scale weights on floor handoff. Flag any mismatch between Issued and Acknowledged quantities immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReqModalOpen(true)}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#18b892] hover:bg-[#149e7d] text-white text-xs font-bold rounded-xl cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Request Materials / Packaging
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3 font-bold">Request / Job</th>
                <th className="px-4 py-3 font-bold">Material</th>
                <th className="px-4 py-3 font-bold text-right">Requested</th>
                <th className="px-4 py-3 font-bold text-right">Issued</th>
                <th className="px-4 py-3 font-bold text-right">Acknowledged</th>
                <th className="px-4 py-3 font-bold text-right">Variance</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.handoverRequests.map((h) => {
                const variance = h.issued_qty > 0 && h.acknowledged_qty > 0 ? h.issued_qty - h.acknowledged_qty : 0;
                const canAck = h.status === 'issued_pending_ack' || h.status === 'partially_issued';
                return (
                  <tr key={h.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{h.request_number}</p>
                      <p className="text-[11px] text-slate-500">{h.job_number}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{h.raw_material_name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{h.lot_number || 'Pending lot'}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{h.requested_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-blue-700">{h.issued_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">{h.acknowledged_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-rose-700">
                      {variance !== 0 ? `${variance} ${h.unit_of_measure}` : '0'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          h.status === 'discrepancy_flagged'
                            ? 'bg-rose-100 text-rose-800'
                            : h.status === 'issued_pending_ack'
                            ? 'bg-blue-100 text-blue-800'
                            : h.status === 'acknowledged'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {h.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canAck ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAckReqId(h.id);
                            setAckQty(h.issued_qty);
                            setDiscReason('');
                          }}
                          className="min-h-[40px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg cursor-pointer"
                        >
                          Acknowledge Receipt
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {h.status === 'discrepancy_flagged' ? 'Discrepancy Logged' : h.status === 'acknowledged' ? 'Verified' : 'Waiting Store'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Request Material Modal */}
      {reqModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Request Raw Materials / Packaging</h3>
              <button type="button" onClick={() => setReqModalOpen(false)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleRequestSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Production Job *</label>
                <select value={jobId} onChange={(e) => setJobId(e.target.value)} className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.job_number} — {j.product_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Raw Material / Packaging *</label>
                <select value={matId} onChange={(e) => setMatId(e.target.value)} className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.rawMaterialOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.sku} — {m.name} ({m.unit_of_measure})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Requested Quantity *</label>
                <input type="number" min="0.1" step="0.1" required value={reqQty} onChange={(e) => setReqQty(Number(e.target.value))} className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Extra Qty Reason (If requesting above standard BOM)</label>
                <input type="text" value={extraReason} onChange={(e) => setExtraReason(e.target.value)} placeholder="Optional variance justification" className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Floor Notes</label>
                <input type="text" value={reqNotes} onChange={(e) => setReqNotes(e.target.value)} className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setReqModalOpen(false)} className="min-h-[44px] px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" disabled={submitting} className="min-h-[44px] px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">
                  {submitting ? 'Submitting...' : 'Send Material Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Acknowledge Receipt & Report Discrepancy Modal */}
      {ackReqId && activeAckReq && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Acknowledge Material Handover</h3>
                <p className="text-xs text-slate-500">{activeAckReq.request_number} • {activeAckReq.raw_material_name}</p>
              </div>
              <button type="button" onClick={() => setAckReqId(null)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleAckSubmit} className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-600">Quantity Issued by Inventory:</span>
                <span className="font-mono font-extrabold text-blue-700">{activeAckReq.issued_qty} {activeAckReq.unit_of_measure}</span>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Actual Physical Qty Acknowledged ({activeAckReq.unit_of_measure}) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  required
                  value={ackQty}
                  onChange={(e) => setAckQty(Number(e.target.value))}
                  className="w-full h-11 px-3 bg-white border border-slate-300 rounded-lg font-mono font-bold text-sm"
                />
              </div>
              {hasMismatch && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                  <p className="font-bold text-rose-800">
                    Discrepancy Detected: {(activeAckReq.issued_qty - ackQty).toFixed(2)} {activeAckReq.unit_of_measure}
                  </p>
                  <textarea
                    required
                    rows={3}
                    value={discReason}
                    onChange={(e) => setDiscReason(e.target.value)}
                    placeholder="Explain missing bags, torn packaging, spillage, or scale variance..."
                    className="w-full p-2.5 bg-white border border-rose-300 rounded-lg"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setAckReqId(null)} className="min-h-[44px] px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" disabled={submitting} className="min-h-[44px] px-5 py-2 bg-blue-600 text-white font-bold rounded-lg">
                  {submitting ? 'Submitting...' : hasMismatch ? 'Acknowledge & Flag Discrepancy' : 'Confirm Full Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
