import React, { useMemo, useState } from 'react';
import {
  Layers,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Download,
  Image as ImageIcon,
  Film,
  Search,
  X,
  ArrowRight,
  Eye,
  GitBranch,
  Palette,
} from 'lucide-react';
import {
  ClientPortalService,
  ClientWeeklySummary,
  MediaEvidenceItem,
  PreworkSurfaceInspection,
  ProjectSpecification,
  ProjectWorkPackage,
  formatCurrency,
  formatDateTime,
  formatShortDate,
} from '../../../services/clientPortalService';
import { sanitizeClientPortalError } from '../../../lib/portalSecurity';
import {
  EvidenceMediaGallery,
  ProgressStageTrack,
  StatusText,
} from '../ClientPortalShared';
import {
  PortalCommonContext,
  computeAreaStageLabel,
  downloadPrintableHtmlDocument,
  escapeHtmlText,
  formatTimeInZone,
  isCommercialDeliveryModel,
} from './portalTypes';

// ==============================================================================
// 1. WORK PACKAGES VIEW + PACKAGE DETAIL MODAL
// ==============================================================================
export const PortalWorkPackagesView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, onNavigate } = ctx;
  const [selectedPkg, setSelectedPkg] = useState<ProjectWorkPackage | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Work Packages &amp; Scope Boundaries
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Structured rooms, zones, elevations, and subcontractor packages with clear exclusions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('brief')}
          className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
        >
          View Colour &amp; Finish Specs →
        </button>
      </div>

      {bundle.workPackages.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-sm text-[#646b65]">
          No work packages have been structured for this project yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bundle.workPackages.map((wp) => {
            const linkedSpecs = bundle.specifications.filter((s) => s.work_package_id === wp.id);
            const linkedAreas = bundle.areaCompletions.filter((a) => a.work_package_id === wp.id);
            const linkedPrework = bundle.preworkInspections.filter((i) => i.work_package_id === wp.id);
            return (
              <div
                key={wp.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3 hover:border-[#cdd4c4] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-[#646b65]">
                      {wp.package_code} · {wp.scope_type.replace(/_/g, ' ')}
                      {wp.floor_level ? ` · ${wp.floor_level}` : ''}
                    </p>
                    <h2 className="text-base font-bold text-[#1d231e] mt-0.5">{wp.title}</h2>
                  </div>
                  <StatusText
                    label={wp.status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                    tone={
                      wp.status === 'verified' || wp.status === 'released' || wp.status === 'handed_over'
                        ? 'emerald'
                        : wp.status === 'on_hold'
                          ? 'rose'
                          : 'amber'
                    }
                  />
                </div>

                {wp.description && (
                  <p className="text-xs text-[#4c564f] leading-relaxed">{wp.description}</p>
                )}
                {wp.exclusions && (
                  <p className="text-xs text-[#805b2a] bg-[#f7efe1] border border-[#e5d5ba] rounded-[9px] px-3 py-2">
                    <strong>Package Exclusions:</strong> {wp.exclusions}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#f0f1ea] text-xs">
                  <span className="text-[#646b65] font-mono">
                    {linkedSpecs.length} specs · {linkedAreas.length} completions · {linkedPrework.length} surface QC
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedPkg(wp)}
                    className="inline-flex items-center gap-1 font-semibold text-[#22372a] hover:text-[#18b892] cursor-pointer"
                  >
                    Package Detail <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Package Detail Modal */}
      {selectedPkg && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#f0f1ea] pb-3">
              <div>
                <p className="text-xs font-mono text-[#646b65]">{selectedPkg.package_code}</p>
                <h3 className="text-lg font-bold text-[#1d231e]">{selectedPkg.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPkg(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedPkg.description && (
              <p className="text-xs text-[#4c564f] leading-relaxed">{selectedPkg.description}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#f8f8f4] border border-[#e5e7dd] rounded-[12px] p-3.5">
              <div>
                <p className="text-[#646b65]">Zone / Room</p>
                <p className="font-semibold text-[#1d231e] mt-0.5">
                  {selectedPkg.zone_name || selectedPkg.room_name || selectedPkg.floor_level || 'General'}
                </p>
              </div>
              <div>
                <p className="text-[#646b65]">Planned Start</p>
                <p className="font-mono text-[#1d231e] mt-0.5">
                  {formatShortDate(selectedPkg.planned_start_date)}
                </p>
              </div>
              <div>
                <p className="text-[#646b65]">Planned End</p>
                <p className="font-mono text-[#1d231e] mt-0.5">
                  {formatShortDate(selectedPkg.planned_end_date)}
                </p>
              </div>
              <div>
                <p className="text-[#646b65]">Status</p>
                <p className="font-semibold text-[#1d231e] capitalize mt-0.5">
                  {selectedPkg.status.replace(/_/g, ' ')}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <h4 className="font-bold text-[#1d231e]">Linked Specifications</h4>
              {bundle.specifications.filter((s) => s.work_package_id === selectedPkg.id).length === 0 ? (
                <p className="text-[#646b65]">No specifications linked specifically to this package.</p>
              ) : (
                bundle.specifications
                  .filter((s) => s.work_package_id === selectedPkg.id)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between p-2.5 rounded-[9px] border border-[#e5e7dd]"
                    >
                      <span>
                        <strong className="font-mono">{s.spec_code}</strong> · {s.area_label} ({s.material_product})
                      </span>
                      <StatusText label={s.status.replace(/_/g, ' ')} tone={s.status === 'approved' ? 'emerald' : 'amber'} />
                    </div>
                  ))
              )}
            </div>

            <div className="space-y-2 text-xs">
              <h4 className="font-bold text-[#1d231e]">Linked RFIs &amp; Variations</h4>
              {bundle.variations.filter((v) => v.work_package_id === selectedPkg.id).length +
                extended.rfis.filter((r) => r.work_package_id === selectedPkg.id).length ===
              0 ? (
                <p className="text-[#646b65]">No linked variations or RFIs recorded on this work package.</p>
              ) : (
                <div className="space-y-1.5">
                  {bundle.variations
                    .filter((v) => v.work_package_id === selectedPkg.id)
                    .map((v) => (
                      <div key={v.id} className="p-2.5 rounded-[9px] border border-[#e5e7dd] flex justify-between">
                        <span>
                          <strong className="font-mono">{v.variation_ref}</strong> · {v.title}
                        </span>
                        <StatusText label={v.workflow_stage.replace(/_/g, ' ')} tone="amber" />
                      </div>
                    ))}
                  {extended.rfis
                    .filter((r) => r.work_package_id === selectedPkg.id)
                    .map((r) => (
                      <div key={r.id} className="p-2.5 rounded-[9px] border border-[#e5e7dd] flex justify-between">
                        <span>
                          <strong className="font-mono">{r.rfi_ref}</strong> · {r.title}
                        </span>
                        <StatusText label={r.status} tone={r.status === 'open' ? 'amber' : 'emerald'} />
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 2. BRIEF, COLOUR/FINISH SELECTIONS & PRE-WORK SURFACE QC
// ==============================================================================
export const PortalBriefAndSelectionsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, activeAccess, userId, actorName, onRefresh, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;

  const [viewMode, setViewMode] = useState<'residential' | 'commercial'>(
    isCommercialDeliveryModel(bundle.project.project_delivery_model) ? 'commercial' : 'residential'
  );
  const [specComments, setSpecComments] = useState<Record<string, string>>({});
  const [sampleConfirmed, setSampleConfirmed] = useState<Record<string, boolean>>({});
  const [preworkNotes, setPreworkNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [changeSpecModal, setChangeSpecModal] = useState<ProjectSpecification | null>(null);
  const [requestedColourNote, setRequestedColourNote] = useState('');

  const groupedSpecs = useMemo(() => {
    const map = new Map<string, ProjectSpecification[]>();
    bundle.specifications.forEach((spec) => {
      const key =
        viewMode === 'commercial'
          ? spec.floor_zone || 'General Zone'
          : spec.area_label || 'General Area';
      const arr = map.get(key) || [];
      arr.push(spec);
      map.set(key, arr);
    });
    return Array.from(map.entries());
  }, [bundle.specifications, viewMode]);

  const handleSpecDecision = async (spec: ProjectSpecification, decision: 'approved' | 'rejected') => {
    if (decision === 'approved' && !sampleConfirmed[spec.id]) {
      onError(
        'Please confirm that approval applies to the referenced physical sample / manufacturer shade code.'
      );
      return;
    }
    setBusyId(spec.id);
    try {
      await ClientPortalService.decideSpecification({
        specId: spec.id,
        decision,
        userId,
        contactId: activeAccess?.client_contact_id,
        approverName: actorName,
        comments: specComments[spec.id],
        parentSpecIdToSupersede: spec.parent_id,
      });
      await onRefresh();
      onSuccess(
        decision === 'approved'
          ? `Specification ${spec.spec_code} v${spec.version_number} approved and locked.`
          : `Specification ${spec.spec_code} marked for revision.`
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record specification decision.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitColourChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeSpecModal || !bundle.project.client_id) return;
    setBusyId(changeSpecModal.id);
    try {
      await ClientPortalService.createRequestOrComplaint({
        record_kind: 'request',
        project_id: bundle.project.id,
        client_id: bundle.project.client_id,
        category: 'colour_material_change',
        subject: `Colour / Material Change: ${changeSpecModal.area_label} (${changeSpecModal.spec_code})`,
        description: `Approved spec ${changeSpecModal.spec_code} v${changeSpecModal.version_number} (${changeSpecModal.material_product}${changeSpecModal.colour_name ? ` - ${changeSpecModal.colour_name}` : ''}). Requested change: ${requestedColourNote.trim()}`,
        priority: 'normal',
        submitted_by_user_id: userId,
        submitted_by_contact_id: activeAccess?.client_contact_id,
        submitted_by_name: actorName,
      });
      setChangeSpecModal(null);
      setRequestedColourNote('');
      await onRefresh();
      onSuccess(
        'Colour change request logged for estimating and variation review. Original approved spec remains locked until a variation is approved.'
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit colour change request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handlePreworkDecision = async (
    ins: PreworkSurfaceInspection,
    decision: PreworkSurfaceInspection['client_decision']
  ) => {
    setBusyId(ins.id);
    try {
      await ClientPortalService.recordClientPreworkDecision({
        inspectionId: ins.id,
        decision,
        notes: preworkNotes[ins.id],
      });
      await onRefresh();
      onSuccess(
        `Client instruction recorded on ${ins.inspection_ref}. Technical QC clearance remains a separate verification.`
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record pre-work instruction.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadBrief = () => {
    const rows = bundle.specifications
      .map(
        (s) =>
          `<tr><td>${escapeHtmlText(s.spec_code)} v${s.version_number}</td><td>${escapeHtmlText(s.area_label)}</td><td>${escapeHtmlText(s.material_product)}</td><td>${escapeHtmlText(s.colour_name || '—')} ${s.colour_code ? `(${escapeHtmlText(s.colour_code)})` : ''}</td><td>${escapeHtmlText(s.approved_sample_ref || 'Pending sample')}</td><td>${escapeHtmlText(s.status)}</td></tr>`
      )
      .join('');
    downloadPrintableHtmlDocument(
      `${bundle.project.project_code}-project-brief.html`,
      `Project Brief & Specifications — ${bundle.project.name}`,
      `${bundle.project.project_code} · ${bundle.project.location || 'Nigeria'}`,
      `<div class="box"><strong>Colour Accuracy Notice:</strong> On-screen swatches are indicative only. Approvals bind to the recorded physical sample reference or manufacturer code.</div>
       <h2>Finish Specifications</h2>
       <table><thead><tr><th>Ref</th><th>Area</th><th>Material</th><th>Colour</th><th>Physical Sample Ref</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No specifications recorded.</td></tr>'}</tbody></table>`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Project Brief &amp; Finish Selections
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Approved finish specifications are locked; any change triggers a formal versioned variation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[9px] border border-[#d6d9ce] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('residential')}
              className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold cursor-pointer ${
                viewMode === 'residential' ? 'bg-[#22372a] text-white' : 'text-[#4c564f]'
              }`}
            >
              By Area / Room
            </button>
            <button
              type="button"
              onClick={() => setViewMode('commercial')}
              className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold cursor-pointer ${
                viewMode === 'commercial' ? 'bg-[#22372a] text-white' : 'text-[#4c564f]'
              }`}
            >
              By Floor / Zone
            </button>
          </div>
          <button
            type="button"
            onClick={handleDownloadBrief}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Brief
          </button>
        </div>
      </div>

      {/* Physical Colour Sample Disclaimer */}
      <div className="rounded-[12px] border border-[#e5d5ba] bg-[#f7efe1] px-4 py-3 text-xs text-[#805b2a] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          <strong>Physical Sample Rule:</strong> Digital colour swatches shown on screen are illustrative references only and <strong>do not substitute approved physical colour samples, sample boards, or manufacturer shade cards</strong> under site lighting.
        </p>
      </div>

      {/* Specifications Grouped */}
      {groupedSpecs.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-sm text-[#646b65]">
          No finish specifications have been issued for review yet.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSpecs.map(([group, specs]) => (
            <div key={group} className="space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-[0.09em] text-[#4c564f] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#18b892]" />
                {group}
              </h2>

              <div className="space-y-3">
                {specs.map((spec) => {
                  const canDecide =
                    (spec.status === 'submitted' || spec.status === 'awaiting_approval') &&
                    cap.canApproveSpecifications;

                  return (
                    <div
                      key={spec.id}
                      className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5">
                          {spec.preview_hex && (
                            <div className="shrink-0 text-center">
                              <div
                                className="w-12 h-12 rounded-[10px] border border-[#d6d9ce] shadow-inner"
                                style={{ backgroundColor: spec.preview_hex }}
                                title="Indicative digital preview only"
                              />
                              <p className="text-[9px] text-[#646b65] mt-1">Ref only</p>
                            </div>
                          )}
                          <div>
                            <p className="text-xs font-mono text-[#646b65]">
                              {spec.spec_code} · v{spec.version_number} · {spec.work_category} · {spec.area_label}
                            </p>
                            <h3 className="text-base font-bold text-[#1d231e] mt-0.5">
                              {spec.material_product}
                              {spec.colour_name ? ` — ${spec.colour_name}` : ''}
                              {spec.colour_code ? ` (${spec.colour_code})` : ''}
                            </h3>
                          </div>
                        </div>

                        <StatusText
                          label={
                            spec.status === 'approved'
                              ? 'Approved (Locked)'
                              : spec.status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
                          }
                          tone={
                            spec.status === 'approved'
                              ? 'emerald'
                              : spec.status === 'rejected'
                                ? 'rose'
                                : spec.status === 'superseded'
                                  ? 'slate'
                                  : 'amber'
                          }
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#f0f1ea]">
                        <div>
                          <p className="text-[#646b65]">Manufacturer / Finish</p>
                          <p className="font-medium text-[#1d231e] mt-0.5">
                            {[spec.manufacturer, spec.finish_type].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#646b65]">Coats &amp; Quantity</p>
                          <p className="font-mono font-medium text-[#1d231e] mt-0.5">
                            {spec.number_of_coats ? `${spec.number_of_coats} coats` : 'Standard'}
                            {spec.quantity ? ` · ${spec.quantity} ${spec.unit_of_measure || ''}` : ''}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#646b65]">Surface Prep</p>
                          <p className="font-medium text-[#1d231e] mt-0.5">
                            {spec.surface_preparation || 'Standard prep'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#646b65]">Physical Sample Ref</p>
                          <p className="font-mono font-semibold text-[#22372a] mt-0.5">
                            {spec.approved_sample_ref || 'Pending sample board'}
                          </p>
                        </div>
                      </div>

                      {(spec.technical_notes || spec.exclusions) && (
                        <div className="text-xs text-[#4c564f] space-y-1">
                          {spec.technical_notes && (
                            <p>
                              <strong>Technical Notes:</strong> {spec.technical_notes}
                            </p>
                          )}
                          {spec.exclusions && (
                            <p>
                              <strong>Exclusions:</strong> {spec.exclusions}
                            </p>
                          )}
                        </div>
                      )}

                      <EvidenceMediaGallery items={spec.attachments || []} />

                      {spec.approved_at && (
                        <div className="pt-2 border-t border-[#f0f1ea] flex flex-wrap items-center justify-between gap-2 text-xs text-[#646b65]">
                          <span>
                            {spec.status === 'approved' ? 'Approved & locked' : 'Reviewed'} by{' '}
                            <strong className="text-[#1d231e]">{spec.approved_by_name}</strong> on{' '}
                            {formatDateTime(spec.approved_at)}
                            {spec.approval_comments ? ` — "${spec.approval_comments}"` : ''}
                          </span>
                          {spec.status === 'approved' && cap.canSubmitRequestsComplaints && (
                            <button
                              type="button"
                              onClick={() => setChangeSpecModal(spec)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#22372a] hover:text-[#18b892] cursor-pointer"
                            >
                              <Palette className="w-3.5 h-3.5" />
                              Request Colour Change (Variation)
                            </button>
                          )}
                        </div>
                      )}

                      {canDecide && (
                        <div className="pt-3 border-t border-[#f0f1ea] space-y-2.5">
                          <label className="flex items-start gap-2 text-xs text-[#4c564f] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(sampleConfirmed[spec.id])}
                              onChange={(e) =>
                                setSampleConfirmed((p) => ({ ...p, [spec.id]: e.target.checked }))
                              }
                              className="mt-0.5 accent-[#18b892]"
                            />
                            <span>
                              I confirm approval applies to the recorded physical sample reference (
                              <strong className="font-mono">{spec.approved_sample_ref || spec.colour_code || 'on-site sample'}</strong>
                              ), not the indicative screen preview.
                            </span>
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={specComments[spec.id] || ''}
                              onChange={(e) =>
                                setSpecComments((p) => ({ ...p, [spec.id]: e.target.value }))
                              }
                              placeholder="Optional note (e.g. Verified sample board in afternoon light)..."
                              className="flex-1 h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                            />
                            <button
                              type="button"
                              disabled={busyId === spec.id || !sampleConfirmed[spec.id]}
                              onClick={() => handleSpecDecision(spec, 'approved')}
                              className="px-3.5 h-9 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Approve &amp; Lock Spec
                            </button>
                            <button
                              type="button"
                              disabled={busyId === spec.id}
                              onClick={() => handleSpecDecision(spec, 'rejected')}
                              className="px-3 h-9 rounded-[9px] border border-[#e3c7c3] bg-[#fdf5f4] text-[#883e35] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Reject / Revise
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pre-Work Surface Inspections Section */}
      <div className="space-y-4 pt-4 border-t border-[#e5e7dd]">
        <div>
          <h2 className="font-['Playfair_Display',Georgia,serif] text-xl sm:text-2xl font-medium text-[#1d231e]">
            Pre-Work Surface Inspections &amp; Technical Clearance
          </h2>
          <p className="text-xs text-[#646b65] mt-0.5">
            Documented substrate conditions before coating begins. Client instructions remain strictly separate from Davejoe Technical QC clearance.
          </p>
        </div>

        {bundle.preworkInspections.length === 0 ? (
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-6 text-center text-xs text-[#646b65]">
            No pre-work surface inspections logged yet.
          </div>
        ) : (
          <div className="space-y-3">
            {bundle.preworkInspections.map((ins) => {
              const flags = [
                ins.has_cracks && 'Cracks',
                ins.has_dampness && 'Dampness / Moisture',
                ins.has_unevenness && 'Uneven Surface',
                ins.has_damage && 'Substrate Damage',
              ].filter(Boolean) as string[];

              return (
                <div
                  key={ins.id}
                  className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-[#646b65]">
                        {ins.inspection_ref} · {formatShortDate(ins.inspection_date)} · Inspector:{' '}
                        {ins.inspector_name || 'Technical / QC'}
                      </p>
                      <h3 className="text-base font-bold text-[#1d231e] mt-0.5">
                        {ins.area_label} {ins.substrate_type ? `(${ins.substrate_type})` : ''}
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <StatusText
                        label={ins.clearance_to_proceed ? 'Technical QC: Cleared' : 'Technical QC: Hold / Pending'}
                        tone={ins.clearance_to_proceed ? 'emerald' : 'amber'}
                      />
                      <StatusText
                        label={
                          ins.client_decision === 'pending'
                            ? 'Client Instruction: Pending'
                            : `Client: ${ins.client_decision.replace(/_/g, ' ')}`
                        }
                        tone={ins.client_decision === 'pending' ? 'slate' : 'emerald'}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-[#4c564f]">
                    <strong>Substrate Condition:</strong> {ins.substrate_condition}
                  </p>
                  {flags.length > 0 && (
                    <p className="text-xs font-medium text-[#883e35]">
                      Observed Defects: {flags.join(' · ')}
                    </p>
                  )}
                  {ins.recommended_correction && (
                    <p className="text-xs text-[#4c564f]">
                      <strong>Recommended Correction:</strong> {ins.recommended_correction} · Responsibility:{' '}
                      <span className="capitalize font-semibold">
                        {ins.scope_responsibility.replace(/_/g, ' ')}
                      </span>
                      {bundle.financialSummary.permitted && ins.estimated_cost_impact
                        ? ` · Est. Impact: ${formatCurrency(ins.estimated_cost_impact)}`
                        : ''}
                    </p>
                  )}

                  <EvidenceMediaGallery items={ins.evidence_media || []} />

                  {ins.client_decision !== 'pending' ? (
                    <p className="text-xs text-[#4c564f] pt-2 border-t border-[#f0f1ea]">
                      Client Instruction:{' '}
                      <strong className="capitalize text-[#1d231e]">
                        {ins.client_decision.replace(/_/g, ' ')}
                      </strong>{' '}
                      by {ins.client_decided_by_name} on {formatDateTime(ins.client_decided_at)}
                      {ins.client_decision_notes ? ` — "${ins.client_decision_notes}"` : ''}
                    </p>
                  ) : ins.clearance_to_proceed ? (
                    <p className="text-xs text-[#646b65] pt-2 border-t border-[#f0f1ea]">
                      Technical QC has cleared this inspection; client decision edits are locked.
                    </p>
                  ) : (
                    cap.canDecidePrework && (
                      <div className="pt-3 border-t border-[#f0f1ea] space-y-2">
                        <input
                          type="text"
                          value={preworkNotes[ins.id] || ''}
                          onChange={(e) =>
                            setPreworkNotes((p) => ({ ...p, [ins.id]: e.target.value }))
                          }
                          placeholder="Add pre-work instruction or observation..."
                          className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId === ins.id}
                            onClick={() => handlePreworkDecision(ins, 'proceed_after_correction')}
                            className="px-3 py-1.5 rounded-[8px] bg-[#18b892] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Proceed After Correction
                          </button>
                          <button
                            type="button"
                            disabled={busyId === ins.id}
                            onClick={() => handlePreworkDecision(ins, 'proceed_with_noted_limitations')}
                            className="px-3 py-1.5 rounded-[8px] border border-[#e5d5ba] bg-[#f7efe1] text-[#805b2a] text-xs font-semibold cursor-pointer"
                          >
                            Proceed With Noted Limitations
                          </button>
                          <button
                            type="button"
                            disabled={busyId === ins.id}
                            onClick={() => handlePreworkDecision(ins, 'variation_requested')}
                            className="px-3 py-1.5 rounded-[8px] border border-[#d6d9ce] bg-white text-[#1d231e] text-xs font-semibold cursor-pointer"
                          >
                            Request Remediation Variation
                          </button>
                          <button
                            type="button"
                            disabled={busyId === ins.id}
                            onClick={() => handlePreworkDecision(ins, 'hold_work')}
                            className="px-3 py-1.5 rounded-[8px] border border-[#e3c7c3] bg-[#fdf5f4] text-[#883e35] text-xs font-semibold cursor-pointer"
                          >
                            Hold Work
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Request Colour Change Modal */}
      {changeSpecModal && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitColourChange}
            className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#18b892]" />
                <h3 className="text-base font-bold text-[#1d231e]">
                  Request Colour / Finish Change
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setChangeSpecModal(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#646b65]">
              Current locked spec: <strong>{changeSpecModal.spec_code}</strong> ({changeSpecModal.area_label} · {changeSpecModal.colour_name || changeSpecModal.material_product}). A colour change creates a formal request for Technical &amp; Commercial Variation assessment.
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#1d231e] mb-1">
                Requested Colour / Finish Adjustment
              </label>
              <textarea
                rows={3}
                required
                value={requestedColourNote}
                onChange={(e) => setRequestedColourNote(e.target.value)}
                placeholder="Specify desired shade name/code or finish change..."
                className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChangeSpecModal(null)}
                className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === changeSpecModal.id}
                className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
              >
                Submit Change Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 3. SCHEDULE, 5-STAGE PROGRESS & REVIEWED WEEKLY SUMMARIES
// ==============================================================================
export const PortalScheduleAndUpdatesView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, userId, actorName, onRefresh, onSuccess, onError } = ctx;
  const [selectedSummary, setSelectedSummary] = useState<ClientWeeklySummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAckProgress = async (updateId: string) => {
    setBusyId(updateId);
    try {
      await ClientPortalService.advanceProgressVerificationStage({
        updateId,
        nextStage: 'acknowledged_by_client',
        actorUserId: userId,
        actorName,
      });
      await onRefresh();
      onSuccess('Verified milestone acknowledged.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to acknowledge milestone update.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleExportSummary = (s: ClientWeeklySummary) => {
    downloadPrintableHtmlDocument(
      `${bundle.project.project_code}-weekly-summary-${s.week_end_date}.html`,
      s.summary_title,
      `${bundle.project.project_code} · Period ${formatShortDate(s.week_start_date)} to ${formatShortDate(s.week_end_date)}`,
      `<div class="box"><strong>Reviewed &amp; Released Weekly Summary</strong><br/>Released by ${escapeHtmlText(s.released_by_name || 'Davejoe Management')} on ${escapeHtmlText(formatShortDate(s.released_at))}</div>
       <h2>Progress Snapshot</h2>
       <table><tbody>
         <tr><th>Verified Progress</th><td>${escapeHtmlText(s.snapshot_data?.verified_progress_pct ?? 0)}%</td></tr>
         <tr><th>QC Verified Areas</th><td>${escapeHtmlText(s.snapshot_data?.areas_qc_verified ?? 0)}</td></tr>
         <tr><th>Client Acknowledged Areas</th><td>${escapeHtmlText(s.snapshot_data?.areas_client_acknowledged ?? 0)}</td></tr>
         <tr><th>Released for Trades</th><td>${escapeHtmlText(s.snapshot_data?.areas_released ?? 0)}</td></tr>
       </tbody></table>
       ${s.executive_notes ? `<h2>Executive Notes</h2><p>${escapeHtmlText(s.executive_notes)}</p>` : ''}
       ${s.upcoming_activities ? `<h2>Upcoming Activities</h2><p>${escapeHtmlText(s.upcoming_activities)}</p>` : ''}
       ${s.pending_client_decisions ? `<h2>Pending Client Decisions</h2><p>${escapeHtmlText(s.pending_client_decisions)}</p>` : ''}`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
          Schedule, 5-Stage Progress &amp; Weekly Summaries
        </h1>
        <p className="text-xs text-[#646b65] mt-1">
          Reviewed progress updates tracking Supervisor report, QC check, verified completion, client ack, and formal handover.
        </p>
      </div>

      {/* Released Weekly Summaries */}
      <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#1d231e]">Reviewed &amp; Released Weekly Summaries</h2>
            <p className="text-xs text-[#646b65]">
              Only summaries reviewed and released by Davejoe Management appear here.
            </p>
          </div>
          <Calendar className="w-4 h-4 text-[#18b892]" />
        </div>

        {bundle.weeklySummaries.length === 0 ? (
          <p className="text-xs text-[#646b65] py-4 text-center">
            No weekly client summaries have been released yet.
          </p>
        ) : (
          <div className="space-y-3">
            {bundle.weeklySummaries.map((ws) => (
              <div
                key={ws.id}
                className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-xs font-mono text-[#646b65]">
                    {formatShortDate(ws.week_start_date)} → {formatShortDate(ws.week_end_date)} · Verified{' '}
                    {ws.snapshot_data?.verified_progress_pct ?? 0}%
                  </p>
                  <h3 className="text-sm font-bold text-[#1d231e] mt-0.5">{ws.summary_title}</h3>
                  {ws.executive_notes && (
                    <p className="text-xs text-[#4c564f] mt-1 line-clamp-2">{ws.executive_notes}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusText label="Released" tone="emerald" />
                  <button
                    type="button"
                    onClick={() => setSelectedSummary(ws)}
                    className="px-3 py-1.5 rounded-[8px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
                  >
                    Read Summary
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSummary(ws)}
                    className="p-1.5 rounded-[8px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-[#4c564f] cursor-pointer"
                    title="Download printable summary"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5-Stage Verified Progress Updates */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-[#1d231e]">Verified Site Progress Log</h2>
        {bundle.progressUpdates.length === 0 ? (
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-6 text-center text-xs text-[#646b65]">
            No milestone progress updates logged yet.
          </div>
        ) : (
          <div className="space-y-3">
            {bundle.progressUpdates.map((up) => (
              <div
                key={up.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-[#646b65]">
                      {up.activity_type.replace(/_/g, ' ')}
                      {up.stage_name ? ` · ${up.stage_name}` : ''}
                      {up.planned_date ? ` · Planned ${formatShortDate(up.planned_date)}` : ''}
                    </p>
                    <h3 className="text-sm font-bold text-[#1d231e] mt-0.5">{up.title}</h3>
                  </div>
                  <span className="font-mono font-bold text-sm text-[#18b892] tabular-nums">
                    {up.progress_percent}%
                  </span>
                </div>

                <p className="text-xs text-[#4c564f] leading-relaxed">{up.summary}</p>
                {up.delay_reason && (
                  <p className="text-xs text-[#805b2a]">
                    <strong>Delay Note:</strong> {up.delay_reason}
                  </p>
                )}
                {up.technical_concern && (
                  <p className="text-xs text-[#883e35]">
                    <strong>Technical Concern:</strong> {up.technical_concern}
                  </p>
                )}

                <ProgressStageTrack current={up.verification_stage} />
                <EvidenceMediaGallery items={up.media_items || []} />

                {up.verification_stage === 'verified_completed' &&
                  dashboardProfile.capabilities.canAcknowledgeCompletions && (
                    <div className="pt-2 border-t border-[#f0f1ea] flex justify-end">
                      <button
                        type="button"
                        disabled={busyId === up.id}
                        onClick={() => handleAckProgress(up.id)}
                        className="px-3.5 py-1.5 rounded-[8px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Acknowledge Verified Milestone
                      </button>
                    </div>
                  )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Summary Detail Modal */}
      {selectedSummary && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#f0f1ea] pb-3">
              <div>
                <p className="text-xs font-mono text-[#646b65]">
                  {formatShortDate(selectedSummary.week_start_date)} → {formatShortDate(selectedSummary.week_end_date)}
                </p>
                <h3 className="text-lg font-bold text-[#1d231e]">{selectedSummary.summary_title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSummary(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-[10px] bg-[#f8f8f4] border border-[#e5e7dd]">
                <p className="text-[#646b65]">Progress</p>
                <p className="font-mono font-bold text-[#22372a] mt-0.5">
                  {selectedSummary.snapshot_data?.verified_progress_pct ?? 0}%
                </p>
              </div>
              <div className="p-3 rounded-[10px] bg-[#f8f8f4] border border-[#e5e7dd]">
                <p className="text-[#646b65]">QC Verified</p>
                <p className="font-mono font-bold text-[#1d231e] mt-0.5">
                  {selectedSummary.snapshot_data?.areas_qc_verified ?? 0}
                </p>
              </div>
              <div className="p-3 rounded-[10px] bg-[#f8f8f4] border border-[#e5e7dd]">
                <p className="text-[#646b65]">Client Ack</p>
                <p className="font-mono font-bold text-[#1d231e] mt-0.5">
                  {selectedSummary.snapshot_data?.areas_client_acknowledged ?? 0}
                </p>
              </div>
              <div className="p-3 rounded-[10px] bg-[#f8f8f4] border border-[#e5e7dd]">
                <p className="text-[#646b65]">Released</p>
                <p className="font-mono font-bold text-[#1d231e] mt-0.5">
                  {selectedSummary.snapshot_data?.areas_released ?? 0}
                </p>
              </div>
            </div>

            {selectedSummary.executive_notes && (
              <div className="text-xs space-y-1">
                <p className="font-bold text-[#1d231e]">Management Summary</p>
                <p className="text-[#4c564f] leading-relaxed">{selectedSummary.executive_notes}</p>
              </div>
            )}
            {selectedSummary.upcoming_activities && (
              <div className="text-xs space-y-1">
                <p className="font-bold text-[#1d231e]">Upcoming Activities</p>
                <p className="text-[#4c564f] leading-relaxed">{selectedSummary.upcoming_activities}</p>
              </div>
            )}
            {selectedSummary.pending_client_decisions && (
              <div className="text-xs space-y-1 rounded-[10px] bg-[#f7efe1] border border-[#e5d5ba] p-3 text-[#805b2a]">
                <p className="font-bold">Pending Client Decisions</p>
                <p>{selectedSummary.pending_client_decisions}</p>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[#f0f1ea] text-xs text-[#646b65]">
              <span>
                Released by <strong>{selectedSummary.released_by_name || 'Management'}</strong> on{' '}
                {formatShortDate(selectedSummary.released_at)}
              </span>
              <button
                type="button"
                onClick={() => handleExportSummary(selectedSummary)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#22372a] text-white font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 4. MEDIA GALLERY + FILTERING + LIGHTBOX + CONDITION COMPARISON MODAL
// ==============================================================================
interface MediaDisplayItem {
  id: string;
  kind: 'photo' | 'video';
  title: string;
  areaLabel: string;
  sourceLabel: string;
  uploadedAt: string;
  uploaderName?: string | null;
  url?: string;
  evidence?: MediaEvidenceItem;
}

export const PortalMediaGalleryView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, activeAccess } = ctx;
  const [kindFilter, setKindFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [lightboxItem, setLightboxItem] = useState<MediaDisplayItem | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  const userTz = activeAccess?.contact?.timezone || 'Africa/Lagos';

  const mediaList = useMemo<MediaDisplayItem[]>(() => {
    const list: MediaDisplayItem[] = [];

    bundle.verifiedPhotos.forEach((p) => {
      list.push({
        id: `jp-${p.id}`,
        kind: 'photo',
        title: p.title || p.file_name || 'Verified Completion Photo',
        areaLabel: p.area_location || 'Project Area',
        sourceLabel: 'QC Verified Completion',
        uploadedAt: p.created_at,
        url: p.file_url,
      });
    });

    bundle.areaCompletions.forEach((area) => {
      (area.completion_photos || []).forEach((m, idx) => {
        list.push({
          id: `ac-p-${area.id}-${idx}`,
          kind: 'photo',
          title: m.caption || m.file_name || area.area_location,
          areaLabel: area.area_location,
          sourceLabel: `Completion · ${area.completion_ref}`,
          uploadedAt: m.uploaded_at || area.created_at,
          uploaderName: m.uploaded_by_name,
          evidence: m,
        });
      });
      (area.completion_videos || []).forEach((m, idx) => {
        list.push({
          id: `ac-v-${area.id}-${idx}`,
          kind: 'video',
          title: m.caption || m.file_name || area.area_location,
          areaLabel: area.area_location,
          sourceLabel: `Completion Video · ${area.completion_ref}`,
          uploadedAt: m.uploaded_at || area.created_at,
          uploaderName: m.uploaded_by_name,
          evidence: m,
        });
      });
    });

    bundle.progressUpdates.forEach((up) => {
      (up.media_items || []).forEach((m, idx) => {
        list.push({
          id: `pr-${up.id}-${idx}`,
          kind: m.mime_type?.startsWith('video/') ? 'video' : 'photo',
          title: m.caption || up.title,
          areaLabel: up.stage_name || 'Progress Update',
          sourceLabel: 'Progress Log',
          uploadedAt: m.uploaded_at || up.created_at,
          uploaderName: m.uploaded_by_name || up.reported_by_name,
          evidence: m,
        });
      });
    });

    return list;
  }, [bundle]);

  const areas = useMemo(
    () => Array.from(new Set(mediaList.map((m) => m.areaLabel))).sort(),
    [mediaList]
  );

  const filteredMedia = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaList.filter((m) => {
      if (kindFilter !== 'all' && m.kind !== kindFilter) return false;
      if (areaFilter !== 'all' && m.areaLabel !== areaFilter) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !m.areaLabel.toLowerCase().includes(q) &&
        !m.sourceLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mediaList, kindFilter, areaFilter, search]);

  const openMediaItem = async (item: MediaDisplayItem) => {
    setLightboxItem(item);
    setLightboxUrl(item.url || null);
    if (!item.url && item.evidence) {
      try {
        const signed = await ClientPortalService.getSignedEvidenceUrl(
          item.evidence.storage_path,
          3600,
          item.evidence.bucket_id
        );
        setLightboxUrl(signed);
      } catch {
        setLightboxUrl(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Photos, Videos &amp; Condition Comparison
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Verified site media with upload timestamps shown in both Site Time (WAT) and your preferred timezone.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCompareOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#22372a] hover:bg-[#1a2b21] text-white text-xs font-semibold cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          Compare Pre-Work vs Completion
        </button>
      </div>

      {/* Filters Bar */}
      <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-3.5 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-[8px] border border-[#d6d9ce] p-0.5 bg-[#f8f8f4]">
          {(['all', 'photo', 'video'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-3 py-1 rounded-[6px] text-xs font-semibold capitalize cursor-pointer ${
                kindFilter === k ? 'bg-[#22372a] text-white' : 'text-[#4c564f]'
              }`}
            >
              {k === 'all' ? 'All Media' : `${k}s`}
            </button>
          ))}
        </div>

        <select
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value)}
          className="h-8 px-2.5 rounded-[8px] border border-[#d6d9ce] text-xs bg-white"
        >
          <option value="all">All Project Areas</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-[#646b65] absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search area, milestone, or caption..."
            className="w-full h-8 pl-8 pr-3 rounded-[8px] border border-[#d6d9ce] text-xs"
          />
        </div>
      </div>

      {/* Media Grid */}
      {filteredMedia.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-sm text-[#646b65]">
          No client-visible photos or videos match the selected filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMedia.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => openMediaItem(m)}
              className="text-left rounded-[14px] border border-[#e5e7dd] bg-white overflow-hidden hover:border-[#18b892] transition-colors cursor-pointer group"
            >
              <div className="aspect-[16/10] bg-[#f2f3ed] relative flex items-center justify-center overflow-hidden">
                {m.url && m.kind === 'photo' ? (
                  <img
                    src={m.url}
                    alt={m.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : m.kind === 'video' ? (
                  <div className="flex flex-col items-center gap-1.5 text-[#22372a]">
                    <Film className="w-8 h-8 text-[#18b892]" />
                    <span className="text-[11px] font-semibold">Click to open signed video</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-[#22372a]">
                    <ImageIcon className="w-8 h-8 text-[#18b892]" />
                    <span className="text-[11px] font-semibold">Click to view private evidence</span>
                  </div>
                )}
              </div>
              <div className="p-3.5 space-y-1">
                <p className="text-[11px] font-mono text-[#646b65]">
                  {m.areaLabel} · {m.sourceLabel}
                </p>
                <p className="text-xs font-bold text-[#1d231e] truncate">{m.title}</p>
                <p className="text-[11px] text-[#646b65] font-mono">
                  {formatTimeInZone(m.uploadedAt, 'Africa/Lagos')}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-2xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[#646b65]">
                  {lightboxItem.areaLabel} · {lightboxItem.sourceLabel}
                </p>
                <h3 className="text-base font-bold text-[#1d231e]">{lightboxItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLightboxItem(null);
                  setLightboxUrl(null);
                }}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-[12px] bg-[#141d17] overflow-hidden max-h-[60vh] flex items-center justify-center">
              {!lightboxUrl ? (
                <p className="text-xs text-white/75 py-16">Preparing private signed media preview...</p>
              ) : lightboxItem.kind === 'video' ? (
                <video src={lightboxUrl} controls className="max-h-[58vh] w-full" />
              ) : (
                <img src={lightboxUrl} alt={lightboxItem.title} className="max-h-[58vh] object-contain" />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#f8f8f4] border border-[#e5e7dd] rounded-[10px] p-3">
              <div>
                <p className="text-[#646b65]">Recorded Upload (Site WAT)</p>
                <p className="font-mono text-[#1d231e] mt-0.5">
                  {formatTimeInZone(lightboxItem.uploadedAt, 'Africa/Lagos')}
                </p>
              </div>
              <div>
                <p className="text-[#646b65]">Your Local Time ({userTz})</p>
                <p className="font-mono text-[#1d231e] mt-0.5">
                  {formatTimeInZone(lightboxItem.uploadedAt, userTz)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Condition Comparison Modal */}
      {compareOpen && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-3xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#f0f1ea] pb-3">
              <div>
                <h3 className="text-lg font-bold text-[#1d231e]">
                  Side-by-Side Condition Comparison
                </h3>
                <p className="text-xs text-[#646b65]">
                  Approved Specification vs Pre-Work Substrate vs Verified Completion &amp; Subsequent Incidents
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bundle.areaCompletions.length === 0 ? (
              <p className="text-xs text-[#646b65] py-6 text-center">
                Area completion records will appear here for baseline comparison once recorded.
              </p>
            ) : (
              <div className="space-y-4">
                {bundle.areaCompletions.map((area) => {
                  const st = computeAreaStageLabel(area);
                  const matchingSpec = bundle.specifications.find(
                    (s) => s.id === area.specification_id || s.area_label === area.area_location
                  );
                  const matchingPrework = bundle.preworkInspections.find(
                    (p) => p.area_label === area.area_location
                  );
                  const incidents = bundle.damageIncidents.filter(
                    (d) => d.area_completion_id === area.id
                  );

                  return (
                    <div
                      key={area.id}
                      className="rounded-[12px] border border-[#e5e7dd] p-4 space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-sm text-[#1d231e]">{area.area_location}</strong>
                        <StatusText label={st.label} tone={st.tone} />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="p-3 rounded-[9px] bg-[#f8f8f4] border border-[#e5e7dd]">
                          <p className="font-semibold text-[#22372a]">1. Pre-Work Substrate</p>
                          <p className="text-[#4c564f] mt-1">
                            {matchingPrework
                              ? `${matchingPrework.substrate_condition} (${matchingPrework.clearance_to_proceed ? 'QC Cleared' : 'Hold'})`
                              : 'No defect hold recorded'}
                          </p>
                        </div>
                        <div className="p-3 rounded-[9px] bg-[#f8f8f4] border border-[#e5e7dd]">
                          <p className="font-semibold text-[#22372a]">2. Verified Finish Spec</p>
                          <p className="text-[#4c564f] mt-1">
                            {matchingSpec
                              ? `${matchingSpec.spec_code} v${matchingSpec.version_number} · ${matchingSpec.material_product}`
                              : area.work_performed}
                          </p>
                        </div>
                        <div className="p-3 rounded-[9px] bg-[#f8f8f4] border border-[#e5e7dd]">
                          <p className="font-semibold text-[#22372a]">3. Post-Completion Incidents</p>
                          <p className="text-[#4c564f] mt-1">
                            {incidents.length === 0
                              ? 'None logged against verified record'
                              : `${incidents.length} subsequent incident(s) linked`}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
