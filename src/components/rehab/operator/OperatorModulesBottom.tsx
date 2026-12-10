import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FlaskConical,
  Lock,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { RehabOperatorService, RehabOperatorSnapshot } from '../../../services/rehabOperatorService';

interface OperatorBottomProps {
  snapshot: RehabOperatorSnapshot;
  actorId?: string;
  onRefresh: () => Promise<void>;
  onBanner: (type: 'success' | 'error', msg: string) => void;
}

// ----------------------------------------------------------------------------
// 4. BATCH EXECUTION, CONSUMPTION / WASTAGE LOGGING & QC HOLD SUBMISSION
// ----------------------------------------------------------------------------
export const BatchExecutionModule: React.FC<OperatorBottomProps> = ({ snapshot, onRefresh, onBanner }) => {
  const [selectedJobId, setSelectedJobId] = useState(snapshot.jobs[0]?.id || '');
  const [stageNote, setStageNote] = useState('');

  // Batch Output & Yield calculator + QC HOLD submission state
  const [batchNumber, setBatchNumber] = useState(() => `BCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-101`);
  const [qtyProduced, setQtyProduced] = useState(58);
  const [containersFilled, setContainersFilled] = useState(58);
  const [containersPackaged, setContainersPackaged] = useState(58);
  const [rejectQty, setRejectQty] = useState(0);
  const [reworkQty, setReworkQty] = useState(0);
  const [qcSampleQty, setQcSampleQty] = useState(1);

  // Consumption / Returns / Wastage / Spillage / Damaged Packaging
  const [consMatId, setConsMatId] = useState(snapshot.rawMaterialOptions[0]?.id || '');
  const [expectedBomQty, setExpectedBomQty] = useState(250);
  const [actualConsumedQty, setActualConsumedQty] = useState(245);
  const [returnedQty, setReturnedQty] = useState(0);
  const [wastageQty, setWastageQty] = useState(0);
  const [spillageQty, setSpillageQty] = useState(5);
  const [damagedPkgQty, setDamagedPkgQty] = useState(1);
  const [varianceReason, setVarianceReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeJob = snapshot.jobs.find((j) => j.id === selectedJobId) || snapshot.jobs[0];
  const calculatedYield = activeJob && activeJob.target_qty > 0 ? Math.round((qtyProduced / activeJob.target_qty) * 1000) / 10 : 100;
  const consumptionVariance = Math.round((actualConsumedQty - expectedBomQty) * 100) / 100;

  const handleStageTransition = async (nextStatus: 'in_progress' | 'paused' | 'pending_qc') => {
    if (!activeJob) return;
    setSubmitting(true);
    const res = await RehabOperatorService.updateJobStage(snapshot.mode, {
      jobId: activeJob.id,
      nextStatus,
      stageNotes: stageNote.trim() || undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner('success', `Job ${activeJob.job_number} moved to "${nextStatus.replace('_', ' ')}".`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Could not update job stage.');
    }
  };

  const handleSubmitQcHold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeJob) return;
    setSubmitting(true);
    const res = await RehabOperatorService.submitBatchToQcHold(snapshot.mode, {
      jobId: activeJob.id,
      batchNumber: batchNumber.trim(),
      quantityProduced: qtyProduced,
      containersFilled,
      containersPackaged,
      rejectQty,
      reworkQty,
      qcSampleQty,
      consumptions: consMatId
        ? [
            {
              raw_material_id: consMatId,
              expected_bom_qty: expectedBomQty,
              actual_consumed_qty: actualConsumedQty,
              returned_qty: returnedQty,
              wastage_qty: wastageQty,
              spillage_qty: spillageQty,
              damaged_packaging_qty: damagedPkgQty,
              variance_reason: varianceReason.trim() || undefined,
            },
          ]
        : [],
      notes: stageNote.trim() || undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner('success', `Batch ${batchNumber} submitted strictly into QC HOLD for independent inspection.`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Batch QC submission failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Active Job Stage Controls</h2>
            <p className="text-xs text-slate-500">Operators control manufacturing progression only; outputs enter QC HOLD automatically.</p>
          </div>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="h-11 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
          >
            {snapshot.jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.job_number} — {j.product_name} ({j.status})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Stage Log / Shift Handover Note</label>
            <input
              type="text"
              value={stageNote}
              onChange={(e) => setStageNote(e.target.value)}
              placeholder="e.g. High-speed dispersion complete at 1,450 RPM, moving to tinting..."
              className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleStageTransition('in_progress')}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            <Play className="w-4 h-4" /> Start / Resume Stage
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleStageTransition('paused')}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold rounded-xl cursor-pointer"
          >
            <Pause className="w-4 h-4" /> Pause Job
          </button>
        </div>
      </div>

      {/* Batch Consumption, Wastage & Output Submission Form */}
      <form onSubmit={handleSubmitQcHold} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 shadow-2xs text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Batch Consumption &amp; QC Hold Output Submission</h3>
            <p className="text-xs text-slate-500">Log raw material usage, spillage, and finished container counts into QC HOLD.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-100 text-amber-900 font-extrabold uppercase text-[10px] rounded-md border border-amber-200">
            <Lock className="w-3.5 h-3.5" /> Output Enters QC HOLD Only (No Self-Release)
          </span>
        </div>

        {/* Material Consumption / Losses / Returns */}
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
          <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">Raw Material Consumption &amp; Loss Breakdown</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Material</label>
              <select value={consMatId} onChange={(e) => setConsMatId(e.target.value)} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg">
                {snapshot.rawMaterialOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.sku} — {m.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Expected BOM Qty</label>
              <input type="number" min="0" step="0.1" value={expectedBomQty} onChange={(e) => setExpectedBomQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Actual Consumed Qty</label>
              <input type="number" min="0" step="0.1" value={actualConsumedQty} onChange={(e) => setActualConsumedQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Returned</label>
              <input type="number" min="0" step="0.1" value={returnedQty} onChange={(e) => setReturnedQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Wastage</label>
              <input type="number" min="0" step="0.1" value={wastageQty} onChange={(e) => setWastageQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Spillage</label>
              <input type="number" min="0" step="0.1" value={spillageQty} onChange={(e) => setSpillageQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Damaged Pkg</label>
              <input type="number" min="0" value={damagedPkgQty} onChange={(e) => setDamagedPkgQty(Number(e.target.value))} className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg font-mono" />
            </div>
            <div className="flex flex-col justify-center px-3 py-1.5 bg-white border border-slate-200 rounded-lg">
              <span className="text-[10px] font-bold uppercase text-slate-400">Variance</span>
              <span className={`font-mono font-bold text-sm ${consumptionVariance !== 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {consumptionVariance > 0 ? `+${consumptionVariance}` : consumptionVariance}
              </span>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Variance / Loss Explanation</label>
            <input type="text" value={varianceReason} onChange={(e) => setVarianceReason(e.target.value)} placeholder="Explain consumption or spillage variance" className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg" />
          </div>
        </div>

        {/* Finished Output & Yield */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <div className="col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Batch Number *</label>
            <input type="text" required value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Output Qty *</label>
            <input type="number" min="0" required value={qtyProduced} onChange={(e) => setQtyProduced(Number(e.target.value))} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Filled</label>
            <input type="number" min="0" value={containersFilled} onChange={(e) => setContainersFilled(Number(e.target.value))} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Packaged</label>
            <input type="number" min="0" value={containersPackaged} onChange={(e) => setContainersPackaged(Number(e.target.value))} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">QC Sample</label>
            <input type="number" min="0" value={qcSampleQty} onChange={(e) => setQcSampleQty(Number(e.target.value))} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono" />
          </div>
          <div className="flex flex-col justify-center px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg">
            <span className="text-[10px] font-bold uppercase text-emerald-700">Yield %</span>
            <span className="font-mono font-extrabold text-base text-emerald-900">{calculatedYield}%</span>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] inline-flex items-center gap-2 px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Submitting...' : 'Submit Batch Output to QC HOLD'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 5. MACHINE MAINTENANCE, CHECKLISTS & DOWNTIME MODULE
// ----------------------------------------------------------------------------
export const MachineMaintenanceModule: React.FC<OperatorBottomProps> = ({ snapshot, actorId, onRefresh, onBanner }) => {
  const [machineId, setMachineId] = useState(snapshot.machines[0]?.id || '');
  const [checklistType, setChecklistType] = useState<'pre_operation' | 'cleaning' | 'post_batch'>('pre_operation');
  const [checkPassed, setCheckPassed] = useState(true);
  const [checkNotes, setCheckNotes] = useState('');

  const [dtCategory, setDtCategory] = useState<'mechanical_fault' | 'electrical' | 'power_outage' | 'material_wait' | 'cleaning' | 'other'>('mechanical_fault');
  const [dtReason, setDtReason] = useState('');
  const [dtDuration, setDtDuration] = useState(30);

  const [mntSeverity, setMntSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [mntDesc, setMntDesc] = useState('');

  const handleLogChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabOperatorService.logMachineChecklist(snapshot.mode, {
      machineId,
      checklistType,
      passed: checkPassed,
      notes: checkNotes.trim() || undefined,
      operatorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', 'Machine inspection checklist saved.');
      setCheckNotes('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to save machine checklist.');
    }
  };

  const handleLogDowntime = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabOperatorService.logDowntime(snapshot.mode, {
      machineId,
      category: dtCategory,
      reason: dtReason.trim(),
      durationMins: dtDuration,
      operatorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', 'Machine downtime event logged.');
      setDtReason('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to log downtime.');
    }
  };

  const handleRequestMaint = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabOperatorService.requestMaintenance(snapshot.mode, {
      machineId,
      severity: mntSeverity,
      description: mntDesc.trim(),
      operatorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', `Maintenance ticket ${res.reference || ''} submitted.`);
      setMntDesc('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to submit maintenance request.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Machines Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {snapshot.machines.map((m) => (
          <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-slate-600">{m.machine_code}</span>
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                  m.status === 'running'
                    ? 'bg-emerald-100 text-emerald-800'
                    : m.status === 'maintenance_required' || m.status === 'down'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {m.status.replace('_', ' ')}
              </span>
            </div>
            <h4 className="text-sm font-bold text-slate-900">{m.name}</h4>
            <p className="text-[11px] text-slate-500">{m.line_zone}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
        {/* Pre-Op / Cleaning Checklist */}
        <form onSubmit={handleLogChecklist} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900">Machine Inspection &amp; Cleaning</h3>
          <select value={machineId} onChange={(e) => setMachineId(e.target.value)} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg">
            {snapshot.machines.map((m) => <option key={m.id} value={m.id}>{m.machine_code} — {m.name}</option>)}
          </select>
          <select value={checklistType} onChange={(e) => setChecklistType(e.target.value as any)} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg">
            <option value="pre_operation">Pre-Operation Readiness</option>
            <option value="cleaning">Cleaning &amp; Changeover</option>
            <option value="post_batch">Post-Batch Shutdown</option>
          </select>
          <label className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
            <input type="checkbox" checked={checkPassed} onChange={(e) => setCheckPassed(e.target.checked)} />
            <span className="font-semibold">All guards, clamps &amp; gauges passed inspection</span>
          </label>
          <input type="text" value={checkNotes} onChange={(e) => setCheckNotes(e.target.value)} placeholder="Notes (optional)" className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
          <button type="submit" className="w-full min-h-[44px] bg-[#18b892] text-white font-bold rounded-lg cursor-pointer">
            Record Machine Checklist
          </button>
        </form>

        {/* Downtime Logger */}
        <form onSubmit={handleLogDowntime} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900">Log Machine Downtime</h3>
          <select value={dtCategory} onChange={(e) => setDtCategory(e.target.value as any)} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg">
            <option value="mechanical_fault">Mechanical Fault</option>
            <option value="electrical">Electrical</option>
            <option value="power_outage">Power Outage / Generator</option>
            <option value="material_wait">Waiting on Raw Material</option>
            <option value="cleaning">Changeover Cleaning</option>
          </select>
          <input type="number" min="1" value={dtDuration} onChange={(e) => setDtDuration(Number(e.target.value))} placeholder="Duration (minutes)" className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono" />
          <textarea required rows={2} value={dtReason} onChange={(e) => setDtReason(e.target.value)} placeholder="Describe downtime cause..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
          <button type="submit" className="w-full min-h-[44px] bg-slate-900 text-white font-bold rounded-lg cursor-pointer">
            Log Downtime Event
          </button>
        </form>

        {/* Fault & Maintenance Request */}
        <form onSubmit={handleRequestMaint} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900">Submit Fault / Maintenance Ticket</h3>
          <select value={mntSeverity} onChange={(e) => setMntSeverity(e.target.value as any)} className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg">
            <option value="low">Low Severity</option>
            <option value="medium">Medium Severity</option>
            <option value="high">High Severity</option>
            <option value="critical">Critical — Line Down</option>
          </select>
          <textarea required rows={4} value={mntDesc} onChange={(e) => setMntDesc(e.target.value)} placeholder="Fault description &amp; observed symptoms..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
          <button type="submit" className="w-full min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg cursor-pointer">
            Submit Maintenance Request
          </button>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 6. QC HANDOVER STATUS & HSE / SAFETY CHECKLISTS MODULE
// ----------------------------------------------------------------------------
export const QcHandoverSafetyModule: React.FC<OperatorBottomProps> = ({ snapshot, actorId, onRefresh, onBanner }) => {
  const [ppeVerified, setPpeVerified] = useState(true);
  const [ventilationOk, setVentilationOk] = useState(true);
  const [spillKitReady, setSpillKitReady] = useState(true);
  const [fireSafetyOk, setFireSafetyOk] = useState(true);
  const [incidentReported, setIncidentReported] = useState(false);
  const [incidentNotes, setIncidentNotes] = useState('');

  const handleLogSafety = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabOperatorService.logSafetyChecklist(snapshot.mode, {
      ppeVerified,
      ventilationOk,
      spillKitReady,
      fireSafetyOk,
      incidentReported,
      incidentNotes: incidentNotes.trim() || undefined,
      operatorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', 'Shift HSE & PPE Safety Checklist logged.');
      setIncidentNotes('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to log safety checklist.');
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 text-xs">
      {/* QC Handover & Rework Tracker (Read-Only QC Results) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-900">QC Handover Queue &amp; Rework Feedback</h3>
          </div>
          <span className="text-[10px] font-bold uppercase text-slate-500">Independent QC Authority</span>
        </div>
        <div className="divide-y divide-slate-100">
          {snapshot.qcInspections.map((q) => (
            <div key={q.id} className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-900">{q.batch_number} ({q.job_number})</span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                    q.status === 'passed'
                      ? 'bg-emerald-100 text-emerald-800'
                      : q.status === 'rework_required' || q.status === 'failed'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {q.status.replace('_', ' ')}
                </span>
              </div>
              <p className="font-semibold text-slate-800">{q.product_name}</p>
              <p className="text-slate-600">
                Viscosity: <strong>{q.viscosity_check || 'Pending'}</strong> • Color: <strong>{q.color_match_check || 'Pending'}</strong> • Density:{' '}
                <strong>{q.density_check || 'Pending'}</strong>
              </p>
              {q.notes && <p className="text-slate-700 bg-slate-50 p-2 rounded-md border border-slate-200">{q.notes}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* Shift PPE & HSE Incident Log */}
      <form onSubmit={handleLogSafety} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <ShieldCheck className="w-5 h-5 text-[#18b892]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">Shift PPE &amp; HSE Safety Checklist</h3>
            <p className="text-[11px] text-slate-500">Verify mandatory factory safety compliance before operating mixers or mills.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[
            { label: 'N95 Respirator, Goggles & Gloves Verified', checked: ppeVerified, set: setPpeVerified },
            { label: 'Dust Collector & Exhaust Ventilation OK', checked: ventilationOk, set: setVentilationOk },
            { label: 'Chemical Spill Kit & Eye Wash Clear', checked: spillKitReady, set: setSpillKitReady },
            { label: 'Fire Extinguishers & Grounding Verified', checked: fireSafetyOk, set: setFireSafetyOk },
          ].map((item) => (
            <label key={item.label} className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer min-h-[48px]">
              <input type="checkbox" checked={item.checked} onChange={(e) => item.set(e.target.checked)} />
              <span className="font-semibold text-slate-800">{item.label}</span>
            </label>
          ))}
        </div>

        <label className="flex items-center gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 cursor-pointer">
          <input type="checkbox" checked={incidentReported} onChange={(e) => setIncidentReported(e.target.checked)} />
          <span className="font-bold text-rose-900">Flag HSE Incident / Near-Miss During Shift</span>
        </label>

        <textarea
          rows={3}
          value={incidentNotes}
          onChange={(e) => setIncidentNotes(e.target.value)}
          placeholder="Safety notes, chemical spill observation, or near-miss report..."
          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl"
        />

        <button type="submit" className="w-full min-h-[48px] bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-xl cursor-pointer">
          Submit Safety &amp; HSE Log
        </button>
      </form>
    </div>
  );
};
