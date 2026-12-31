import React, { useMemo, useState } from 'react';
import {
  MapPin,
  Clock,
  CheckCircle2,
  ArrowRight,
  Building2,
  ShieldCheck,
  AlertTriangle,
  Plus,
  X,
  Lock,
  Briefcase,
  Globe,
  Layers,
} from 'lucide-react';
import { ASSETS } from '../../../assets/projectImages';
import { StatusText } from '../ClientPortalShared';
import {
  formatCurrency,
  formatShortDate,
} from '../../../services/clientPortalService';
import { ClientPortalWorkflowService } from '../../../services/clientPortalWorkflowService';
import {
  PortalCommonContext,
  DELIVERY_MODEL_LABELS,
  buildAttentionQueue,
  computeAreaStageLabel,
  computeMobilisationView,
  computeProjectFinances,
  formatTimeInZone,
  getHeroAssetForProject,
} from './portalTypes';

// ==============================================================================
// 1. PROJECT OVERVIEW (HOME FOR RESIDENTIAL / DIASPORA / TECHNICAL)
// ==============================================================================
export const PortalProjectOverviewView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile, activeAccess, onNavigate } = ctx;
  const project = bundle.project;
  const cap = dashboardProfile.capabilities;
  const attentionItems = useMemo(
    () => buildAttentionQueue(bundle, extended, dashboardProfile),
    [bundle, extended, dashboardProfile]
  );
  const fin = useMemo(() => computeProjectFinances(bundle, extended), [bundle, extended]);
  const mobilisation = useMemo(() => computeMobilisationView(bundle, extended), [bundle, extended]);

  const qcPassedCount = bundle.areaCompletions.filter((a) => a.qc_outcome === 'pass').length;
  const releasedCount = bundle.areaCompletions.filter((a) => a.area_released).length;
  const progressPct = Math.round(Number(project.verified_progress_pct || 0));
  const userTz = activeAccess?.contact?.timezone || 'Africa/Lagos';
  const heroImg = getHeroAssetForProject(project.id, ASSETS);

  const openRequests = bundle.requestsComplaints.filter(
    (t) => t.status !== 'resolved' && t.status !== 'closed'
  ).length;

  return (
    <div className="space-y-6">
      {/* Authority Notice Banner if delegated or read-only */}
      {cap.isReadOnly && (
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white px-4 py-3 flex items-start gap-3 text-xs text-[#4c564f]">
          <Lock className="w-4 h-4 text-[#646b65] shrink-0 mt-0.5" />
          <p>
            <strong>Project Observer Access:</strong> You have verified read-only visibility across milestones, area evidence, and released weekly summaries.
          </p>
        </div>
      )}

      {/* Editorial Deep Forest Hero Card */}
      <section className="rounded-[20px] bg-gradient-to-br from-[#22372a] via-[#273e30] to-[#1e3125] text-white p-6 sm:p-8 shadow-sm overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-md bg-white/10 text-emerald-200 font-medium tracking-tight">
                {(project.project_delivery_model ? DELIVERY_MODEL_LABELS[project.project_delivery_model] : null) ||
                  'Delivery model not set'}
              </span>
              <span className="font-mono text-white/75">{project.project_code}</span>
              <span className="text-white/40">·</span>
              <span className="text-emerald-200 font-medium">
                {project.client_visible_stage || 'Stage not published'}
              </span>
            </div>

            <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-4xl font-medium tracking-tight leading-tight text-white">
              {project.name}
            </h1>

            <p className="text-sm text-white/80 max-w-2xl leading-relaxed">
              {project.description || 'No client-facing project description has been published yet.'}
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-white/75">
              {project.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#18b892]" />
                  {project.location}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Clock className="w-3.5 h-3.5 text-[#18b892]" />
                {formatShortDate(project.start_date)} → {formatShortDate(project.end_date)}
              </span>
            </div>

            {/* Verified Progress Strip */}
            <div className="pt-3 max-w-md space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/80 font-medium">Verified Project Progress</span>
                <span className="font-mono font-bold text-[#18b892] tabular-nums">
                  {progressPct}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#18b892] transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('brief')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                <PaletteCheckIcon />
                Review Brief &amp; Selections
              </button>
              <button
                type="button"
                onClick={() => onNavigate('journey')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] border border-white/25 bg-white/5 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Project Journey
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-4">
            <div className="relative rounded-[14px] overflow-hidden border border-white/15 aspect-[16/10] lg:aspect-[4/3] bg-[#19281f]">
              <img
                src={heroImg}
                alt={project.name}
                className="w-full h-full object-cover opacity-90"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#142018]/90 via-[#142018]/40 to-transparent p-3.5 flex items-end justify-between text-xs">
                <div>
                  <p className="text-white/70 text-[10px] uppercase tracking-wider font-semibold">
                    Mobilisation
                  </p>
                  <p className="font-semibold text-white">
                    {mobilisation.mobilisation_status === 'approved'
                      ? 'Approved'
                      : mobilisation.mobilisation_status === 'awaiting_mobilisation'
                        ? 'Awaiting Mobilisation'
                        : mobilisation.mobilisation_status === 'unknown'
                          ? 'Verification Required'
                          : 'Awaiting Agreement'}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-white/15 text-emerald-200 font-mono text-[11px]">
                  {qcPassedCount}/{bundle.areaCompletions.length || 0} QC Verified
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {(extended.governanceError || extended.financialError) && (
        <div className="rounded-[12px] border border-[#e3c7c3] bg-[#fdf5f4] px-4 py-3 flex items-start gap-2.5 text-xs text-[#883e35]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Live Verification Notice:</strong>{' '}
            {extended.governanceError || extended.financialError}
          </div>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs font-medium text-[#646b65]">Verified Progress</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#22372a] mt-1">
            {progressPct}%
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {qcPassedCount} QC passed · {releasedCount} area{releasedCount === 1 ? '' : 's'} released
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs font-medium text-[#646b65]">Needs Your Attention</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#805b2a] mt-1">
            {attentionItems.length}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            Pending decisions or follow-ups
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs font-medium text-[#646b65]">
            {bundle.financialSummary.permitted ? 'Verified Payments' : 'Work Packages'}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {bundle.financialSummary.permitted
              ? formatCurrency(fin.verifiedPaidTotal, fin.currency)
              : bundle.workPackages.length}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {bundle.financialSummary.permitted
              ? `Balance ${formatCurrency(fin.remainingBalance, fin.currency)}`
              : 'Registered project scopes'}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs font-medium text-[#646b65]">Open Requests &amp; Cases</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {openRequests}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {extended.walkthroughs.length} scheduled walkthrough{extended.walkthroughs.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Main Asymmetric Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Needs Attention Queue */}
        <section className="lg:col-span-7 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#f0f1ea] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">Needs Your Attention</h2>
              <p className="text-xs text-[#646b65] mt-0.5">
                Live approvals, inspections, and pending commercial items
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('journey')}
              className="text-xs font-semibold text-[#18b892] hover:text-[#149f7e] cursor-pointer"
            >
              View journey →
            </button>
          </div>

          {attentionItems.length === 0 ? (
            <div className="rounded-[12px] bg-[#f8f8f4] border border-[#e5e7dd] p-6 text-center space-y-1">
              <CheckCircle2 className="w-6 h-6 text-[#18b892] mx-auto" />
              <p className="text-sm font-semibold text-[#1d231e]">All decisions are up to date</p>
              <p className="text-xs text-[#646b65]">
                No pending client approvals or open actions on this project right now.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {attentionItems.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.section)}
                  className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-[11px] border border-[#e5e7dd] bg-[#fcfcf9] hover:bg-[#edf2e8]/60 hover:border-[#cdd4c4] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1d231e] truncate">{item.title}</p>
                    <p className="text-[11px] text-[#646b65] truncate mt-0.5">{item.detail}</p>
                  </div>
                  <StatusText
                    label="Review"
                    tone={item.tone === 'rose' ? 'rose' : item.tone === 'emerald' ? 'emerald' : 'amber'}
                  />
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Remote / Timezone & Official Contact Card */}
        <section className="lg:col-span-5 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#f0f1ea] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">Site Time &amp; Official Contact</h2>
              <p className="text-xs text-[#646b65] mt-0.5">
                Synchronized between site (WAT) and your local timezone
              </p>
            </div>
            <Globe className="w-4 h-4 text-[#18b892]" />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-[11px] bg-[#f8f8f4] border border-[#e5e7dd] p-3">
              <p className="text-[#646b65]">Site Time (Lagos)</p>
              <p className="font-mono font-semibold text-[#1d231e] mt-1">
                {formatTimeInZone(new Date().toISOString(), 'Africa/Lagos')}
              </p>
            </div>
            <div className="rounded-[11px] bg-[#f8f8f4] border border-[#e5e7dd] p-3">
              <p className="text-[#646b65]">Your Timezone</p>
              <p className="font-mono font-semibold text-[#1d231e] mt-1 truncate">
                {formatTimeInZone(new Date().toISOString(), userTz)}
              </p>
            </div>
          </div>

          <div className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-3.5 space-y-1.5 text-xs">
            <p className="font-semibold text-[#22372a]">Official Davejoe Representative</p>
            <p className="text-[#1d231e] font-medium">
              {project.official_contact_name || 'Davejoe Client Services Desk'}
            </p>
            <p className="text-[#646b65] font-mono">
              {[project.official_contact_phone, project.official_contact_email]
                .filter(Boolean)
                .join(' · ') || 'Portal Messaging & Verified Callback'}
            </p>
            <p className="text-[11px] text-[#805b2a] pt-1">
              For your protection, all scope instructions and payments must use verified company channels recorded here.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('messages')}
              className="flex-1 py-2 px-3 rounded-[9px] bg-[#22372a] hover:bg-[#1a2b21] text-white text-xs font-semibold cursor-pointer"
            >
              Messages &amp; Walkthroughs
            </button>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="py-2 px-3 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
            >
              Raise Request
            </button>
          </div>
        </section>
      </div>

      {/* Area Progress & Latest Verified Photos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">Area Completion Status</h2>
              <p className="text-xs text-[#646b65]">
                QC pass, client acknowledgement, trade release, and formal handover remain distinct states
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('completions')}
              className="text-xs font-semibold text-[#18b892] cursor-pointer"
            >
              All areas →
            </button>
          </div>

          {bundle.areaCompletions.length === 0 ? (
            <p className="text-xs text-[#646b65] py-6 text-center">
              Area inspection records will appear here once site supervisors log completed finishes.
            </p>
          ) : (
            <div className="space-y-2">
              {bundle.areaCompletions.slice(0, 5).map((area) => {
                const st = computeAreaStageLabel(area);
                return (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => onNavigate('completions')}
                    className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-[10px] border border-[#e5e7dd] hover:bg-[#f8f8f4] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1d231e] truncate">
                        {area.area_location}
                      </p>
                      <p className="text-[11px] text-[#646b65] truncate">
                        {area.completion_ref} · {area.work_performed}
                      </p>
                    </div>
                    <StatusText label={st.label} tone={st.tone} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">Latest Verified Site Photos</h2>
              <p className="text-xs text-[#646b65]">
                Signed completion photos approved for client visibility
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('media')}
              className="text-xs font-semibold text-[#18b892] cursor-pointer"
            >
              Open gallery →
            </button>
          </div>

          {bundle.verifiedPhotos.length === 0 ? (
            <p className="text-xs text-[#646b65] py-6 text-center">
              Verified completion photos will appear here once QC clears work areas.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {bundle.verifiedPhotos.slice(0, 6).map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => onNavigate('media')}
                  className="group relative rounded-[10px] overflow-hidden border border-[#e5e7dd] aspect-[4/3] bg-[#f2f3ed] cursor-pointer text-left"
                >
                  <img
                    src={photo.file_url}
                    alt={photo.title || 'Verified site photo'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-2">
                    <p className="text-[10px] font-medium text-white truncate">
                      {photo.area_location || photo.title}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

function PaletteCheckIcon() {
  return <CheckCircle2 className="w-3.5 h-3.5" />;
}

// ==============================================================================
// 2. COMMERCIAL DASHBOARD (FOR CORPORATE / SUBCONTRACT / MULTI-PARTY CLIENTS)
// ==============================================================================
export const PortalCommercialDashboardView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile, projects, onNavigate } = ctx;
  const project = bundle.project;
  const fin = useMemo(() => computeProjectFinances(bundle, extended), [bundle, extended]);
  const attention = useMemo(
    () => buildAttentionQueue(bundle, extended, dashboardProfile),
    [bundle, extended, dashboardProfile]
  );
  const heroImg = getHeroAssetForProject(project.id, ASSETS);

  const openRfis = extended.rfis.filter((r) => r.status === 'open').length;
  const releasedAreas = bundle.areaCompletions.filter((a) => a.area_released).length;
  const openDamage = bundle.damageIncidents.filter(
    (d) => d.resolution_status !== 'resolved' && d.resolution_status !== 'closed'
  ).length;

  return (
    <div className="space-y-6">
      <section className="rounded-[20px] bg-gradient-to-br from-[#22372a] via-[#263c2f] to-[#1b2c22] text-white p-6 sm:p-8 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 text-emerald-200 font-semibold">
                <Briefcase className="w-3.5 h-3.5" />
                Commercial Partner Workspace
              </span>
              <span className="font-mono text-white/75">{project.project_code}</span>
              <span className="text-white/40">·</span>
              <span className="text-white/80">
                {DELIVERY_MODEL_LABELS[project.project_delivery_model || 'direct_corporate']}
              </span>
            </div>

            <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-4xl font-medium tracking-tight">
              {project.name}
            </h1>
            <p className="text-sm text-white/80 max-w-2xl">
              Commercial governance, valuations, subcontract scope boundaries, RFIs, and verified trade-release records.
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              {dashboardProfile.capabilities.canViewCommercial && (
                <button
                  type="button"
                  onClick={() => onNavigate('quotations')}
                  className="px-4 py-2 rounded-[10px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
                >
                  Contract &amp; Scope
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('variations')}
                className="px-4 py-2 rounded-[10px] border border-white/25 bg-white/5 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
              >
                Variations ({bundle.variations.length})
              </button>
              <button
                type="button"
                onClick={() => onNavigate('coordination')}
                className="px-4 py-2 rounded-[10px] border border-white/25 bg-white/5 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
              >
                RFIs &amp; Instructions ({openRfis} open)
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-[14px] overflow-hidden border border-white/15 aspect-[16/10] bg-[#17251d]">
            <img src={heroImg} alt={project.name} className="w-full h-full object-cover opacity-90" />
          </div>
        </div>
      </section>

      {/* Commercial KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Revised Contract Commitment</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {bundle.financialSummary.permitted
              ? formatCurrency(fin.totalCommitted, fin.currency)
              : 'Restricted by Role'}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {bundle.financialSummary.permitted
              ? `Approved variations: ${formatCurrency(fin.approvedVariations, fin.currency)}`
              : 'Commercial figures hidden for your access scope'}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Verified Payments / Pending</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#22372a] mt-1">
            {bundle.financialSummary.permitted
              ? formatCurrency(fin.verifiedPaidTotal, fin.currency)
              : `${bundle.workPackages.length} Packages`}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {bundle.financialSummary.permitted
              ? `Pending reconciliation: ${formatCurrency(fin.pendingVerificationTotal, fin.currency)}`
              : 'Verified work package progress'}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Trade Releases &amp; Incidents</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {releasedAreas} / {bundle.areaCompletions.length}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {openDamage} open subsequent-damage notice{openDamage === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Authorized Commercial Projects</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {projects.length}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            {attention.length} decision{attention.length === 1 ? '' : 's'} pending
          </p>
        </div>
      </div>

      {/* Decision Queue + Subcontract / Technical Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
            <h2 className="text-base font-bold text-[#1d231e]">Commercial Decision Queue</h2>
            <span className="text-xs font-mono text-[#646b65]">{attention.length} items</span>
          </div>
          {attention.length === 0 ? (
            <p className="text-xs text-[#646b65] py-6 text-center">
              No pending commercial or technical approvals on this project.
            </p>
          ) : (
            <div className="space-y-2">
              {attention.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.section)}
                  className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-[11px] border border-[#e5e7dd] hover:bg-[#f8f8f4] cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1d231e] truncate">{item.title}</p>
                    <p className="text-[11px] text-[#646b65] truncate mt-0.5">{item.detail}</p>
                  </div>
                  <StatusText label="Open" tone={item.tone} />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
            <h2 className="text-base font-bold text-[#1d231e]">Site &amp; Programme Health</h2>
            <Layers className="w-4 h-4 text-[#18b892]" />
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between py-2 border-b border-[#f0f1ea]">
              <span className="text-[#646b65]">Verified site completion</span>
              <span className="font-mono font-bold text-[#22372a]">
                {Math.round(Number(project.verified_progress_pct || 0))}%
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#f0f1ea]">
              <span className="text-[#646b65]">Pre-work substrate holds</span>
              <span className="font-mono font-semibold text-[#805b2a]">
                {bundle.preworkInspections.filter((i) => !i.clearance_to_proceed).length} open
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#f0f1ea]">
              <span className="text-[#646b65]">Released weekly summaries</span>
              <span className="font-mono font-semibold text-[#1d231e]">
                {bundle.weeklySummaries.length}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[#646b65]">QS progress claims</span>
              <span className="font-mono font-semibold text-[#1d231e]">
                {bundle.financialSummary.permitted ? extended.progressClaims.length : 'Restricted'}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

// ==============================================================================
// 3. COMPANY / MULTI-PROJECT PORTFOLIO & LINKED NEW PROJECT ENQUIRY
// ==============================================================================
export const PortalPortfolioView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const {
    projects,
    bundle,
    corporateSummary,
    clientAccount,
    userId,
    actorName,
    activeAccess,
    dashboardProfile,
    onSelectProject,
    onNavigate,
    onSuccess,
    onError,
  } = ctx;

  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enqName, setEnqName] = useState('');
  const [enqLocation, setEnqLocation] = useState('');
  const [enqType, setEnqType] = useState('');
  const [enqScope, setEnqScope] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enqName.trim() || !enqLocation.trim() || !enqType || !enqScope.trim()) {
      onError('Enter the new project name, location, project type and scope before submitting.');
      return;
    }
    if (!bundle.project.client_id) {
      onError('Client account linkage is required before submitting a new project enquiry.');
      return;
    }
    setSubmitting(true);
    try {
      await ClientPortalWorkflowService.submitLinkedNewProjectEnquiry({
        projectId: bundle.project.id,
        clientId: bundle.project.client_id,
        userId,
        contactId: activeAccess?.client_contact_id,
        actorName,
        projectName: enqName,
        location: enqLocation,
        projectType: enqType,
        scopeSummary: enqScope,
      });
      setEnquiryOpen(false);
      setEnqName('');
      setEnqLocation('');
      setEnqType('');
      setEnqScope('');
      onSuccess(
        'Your linked New Project Enquiry has been submitted to Davejoe Client Services & Estimating.'
      );
    } catch (err: any) {
      onError(err?.message || 'Unable to submit new project enquiry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-[#646b65]">
            {clientAccount?.company_name || clientAccount?.name || 'Authorized Account Portfolio'}
          </p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Project Portfolio
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Projects authorized under your active client portal membership ({projects.length} accessible)
          </p>
        </div>

        {dashboardProfile.capabilities.canSubmitRequestsComplaints && (
          <button
            type="button"
            onClick={() => setEnquiryOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Request New Project Quote
          </button>
        )}
      </div>

      {/* Corporate Rollup Summary (from get_corporate_portfolio_summary when available) */}
      {corporateSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
            <p className="text-xs text-[#646b65]">Portfolio Projects</p>
            <p className="text-2xl font-bold font-mono text-[#1d231e] mt-1">
              {corporateSummary.project_count}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
            <p className="text-xs text-[#646b65]">Pending Approvals</p>
            <p className="text-2xl font-bold font-mono text-[#805b2a] mt-1">
              {corporateSummary.total_pending_approvals}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
            <p className="text-xs text-[#646b65]">Average Verified Progress</p>
            <p className="text-2xl font-bold font-mono text-[#22372a] mt-1">
              {Math.round(corporateSummary.average_verified_progress || 0)}%
            </p>
          </div>
          <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
            <p className="text-xs text-[#646b65]">Authorized Contract Value</p>
            <p className="text-xl font-bold font-mono text-[#1d231e] mt-1">
              {corporateSummary.projects.some((p) => p.can_view_financials)
                ? formatCurrency(corporateSummary.total_contract_value)
                : 'Restricted'}
            </p>
          </div>
        </div>
      )}

      {/* Project Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {projects.map((p) => {
          const active = p.id === bundle.project.id;
          return (
            <div
              key={p.id}
              className={`rounded-[16px] border p-5 bg-white space-y-3 transition-colors ${
                active ? 'border-[#18b892] ring-1 ring-[#18b892]/25' : 'border-[#e5e7dd]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-[#646b65]">
                    {p.project_code} · {DELIVERY_MODEL_LABELS[p.project_delivery_model || ''] || p.status}
                  </p>
                  <h2 className="text-base font-bold text-[#1d231e] mt-0.5">{p.name}</h2>
                  {p.location && (
                    <p className="text-xs text-[#646b65] mt-0.5 flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {p.location}
                    </p>
                  )}
                </div>
                <StatusText
                  label={active ? 'Active Workspace' : p.client_visible_stage || 'Authorized'}
                  tone={active ? 'emerald' : 'slate'}
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#646b65]">Verified Progress</span>
                  <span className="font-mono font-semibold text-[#22372a]">
                    {Math.round(Number(p.verified_progress_pct || 0))}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#edf2e8] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#18b892]"
                    style={{ width: `${Math.min(100, Math.max(0, Number(p.verified_progress_pct || 0)))}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#f0f1ea] text-xs">
                <span className="text-[#646b65]">
                  {p.contract_value != null
                    ? `Contract: ${formatCurrency(Number(p.contract_value))}`
                    : 'Commercial Figures Masked'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onSelectProject(p.id);
                    onNavigate('overview');
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-[#22372a] hover:text-[#18b892] cursor-pointer"
                >
                  Open Project <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Linked New Project Enquiry Modal */}
      {enquiryOpen && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitEnquiry}
            className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#18b892]" />
                <h3 className="text-base font-bold text-[#1d231e]">Request Linked New Project Quote</h3>
              </div>
              <button
                type="button"
                onClick={() => setEnquiryOpen(false)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#646b65]">
              This enquiry is linked to your existing Davejoe client record so Estimating can prepare a scoped proposal without duplicating your customer account.
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={enqName}
                  onChange={(e) => setEnqName(e.target.value)}
                  placeholder="e.g. Victoria Island Annex Painting"
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">Site Location</label>
                  <input
                    type="text"
                    required
                    value={enqLocation}
                    onChange={(e) => setEnqLocation(e.target.value)}
                    placeholder="City / Area"
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">Project Category</label>
                  <select
                    required
                    value={enqType}
                    onChange={(e) => setEnqType(e.target.value)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                  >
                    <option value="">Select project category…</option>
                    <option value="Residential">Residential</option>
                    <option value="Corporate">Corporate Office / Retail</option>
                    <option value="Subcontract">Main Contractor Subcontract</option>
                    <option value="Diaspora">Diaspora / Remote Home</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Scope Summary</label>
                <textarea
                  rows={3}
                  required
                  value={enqScope}
                  onChange={(e) => setEnqScope(e.target.value)}
                  placeholder="Describe rooms/floors, desired finish type, and target timeline..."
                  className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#f0f1ea]">
              <button
                type="button"
                onClick={() => setEnquiryOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold text-[#4c564f] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Enquiry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 4. CLIENT JOURNEY (8 LIFECYCLE STEPS + MOBILISATION READINESS)
// ==============================================================================
export const PortalJourneyView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, onNavigate } = ctx;
  const mobilisation = useMemo(() => computeMobilisationView(bundle, extended), [bundle, extended]);

  const hasAcceptedQuote = bundle.quotations.some((q) => q.status === 'accepted');
  const allSpecsApproved =
    bundle.specifications.length > 0 &&
    bundle.specifications.every((s) => s.status === 'approved' || s.status === 'superseded');
  const allSurfacesCleared =
    bundle.preworkInspections.length > 0 &&
    bundle.preworkInspections.every((i) => i.clearance_to_proceed);
  const hasProgress = bundle.progressUpdates.length > 0;
  const hasAckAreas = bundle.areaCompletions.some(
    (a) => a.client_acknowledgement_status === 'acknowledged'
  );
  const handoverSigned = mobilisation.handover_pack_status === 'signed';

  const steps: {
    num: number;
    title: string;
    detail: string;
    done: boolean;
    section: PortalCommonContext['onNavigate'] extends (s: infer S) => void ? S : never;
  }[] = [
    {
      num: 1,
      title: 'Brief & Scope Definition',
      detail: `${bundle.workPackages.length} registered work packages / rooms mapped.`,
      done: bundle.workPackages.length > 0,
      section: 'work_packages',
    },
    {
      num: 2,
      title: 'Quotation & Contract Acceptance',
      detail: hasAcceptedQuote
        ? 'Formal commercial agreement accepted with recorded authority.'
        : 'Issued quotation awaits explicit authorized acceptance.',
      done: hasAcceptedQuote,
      section: 'quotations',
    },
    {
      num: 3,
      title: 'Mobilisation Readiness',
      detail:
        mobilisation.mobilisation_status === 'approved'
          ? 'Mobilisation conditions verified and approved.'
          : mobilisation.mobilisation_status === 'unknown'
            ? 'Unable to verify server mobilisation record — refresh or contact Accounts.'
            : 'Contract, agreed deposit, and site access preconditions under review.',
      done: mobilisation.mobilisation_status === 'approved',
      section: 'finance',
    },
    {
      num: 4,
      title: 'Colour & Material Approvals',
      detail: `${bundle.specifications.filter((s) => s.status === 'approved').length} of ${bundle.specifications.length} specification(s) locked.`,
      done: allSpecsApproved,
      section: 'brief',
    },
    {
      num: 5,
      title: 'Pre-Work Substrate Clearance',
      detail: `${bundle.preworkInspections.filter((i) => i.clearance_to_proceed).length} of ${bundle.preworkInspections.length} surface(s) cleared by QC.`,
      done: allSurfacesCleared,
      section: 'brief',
    },
    {
      num: 6,
      title: '5-Stage Verified Site Execution',
      detail: `${bundle.progressUpdates.length} verified milestone updates logged.`,
      done: hasProgress,
      section: 'schedule',
    },
    {
      num: 7,
      title: 'Area Condition & Trade Release',
      detail: `${bundle.areaCompletions.filter((a) => a.client_acknowledgement_status === 'acknowledged').length} area(s) acknowledged by client.`,
      done: hasAckAreas,
      section: 'completions',
    },
    {
      num: 8,
      title: 'Handover Pack & Aftercare',
      detail: handoverSigned
        ? 'Contractual handover signed; aftercare and voluntary feedback open.'
        : 'Completion pack issued separately once all areas pass QC & client ack.',
      done: handoverSigned,
      section: handoverSigned ? 'care' : 'completions',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
          Client Journey &amp; Mobilisation Gate
        </h1>
        <p className="text-xs text-[#646b65] mt-1">
          Transparent milestone progression — commercial acceptance, technical clearance, area release, and formal handover remain strictly separate steps.
        </p>
      </div>

      {/* Mobilisation Readiness Card */}
      <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#18b892]" />
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">Mobilisation Readiness Status</h2>
              <p className="text-xs text-[#646b65]">
                Site mobilization requires accepted contract, agreed deposit verification, and area registration
              </p>
            </div>
          </div>
          <StatusText
            label={
              mobilisation.mobilisation_status === 'approved'
                ? 'Approved for Site Execution'
                : mobilisation.mobilisation_status === 'unknown'
                  ? 'Governance Unverified'
                  : mobilisation.mobilisation_status === 'awaiting_mobilisation'
                    ? 'Awaiting Accounts & Management Mobilisation'
                    : 'Awaiting Commercial Agreement'
            }
            tone={
              mobilisation.mobilisation_status === 'approved'
                ? 'emerald'
                : mobilisation.mobilisation_status === 'unknown'
                  ? 'rose'
                  : 'amber'
            }
          />
        </div>

        {(extended.governanceError || mobilisation.governance_unverified) && (
          <div className="rounded-[10px] border border-[#e5d5ba] bg-[#f7efe1] p-3 text-xs text-[#805b2a] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {extended.governanceError ||
                'Server mobilisation governance record could not be confirmed. Mobilisation remains locked until verified.'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#f0f1ea] text-xs">
          <div>
            <p className="text-[#646b65]">Agreed Deposit Schedule</p>
            <p className="font-mono font-bold text-[#1d231e] mt-0.5">
              {Math.round(Number(mobilisation.mobilisation_deposit_rate || 0.6) * 100)}%
            </p>
          </div>
          <div>
            <p className="text-[#646b65]">Mobilisation Value</p>
            <p className="font-mono font-bold text-[#1d231e] mt-0.5">
              {bundle.financialSummary.permitted && mobilisation.mobilisation_required_amount != null
                ? formatCurrency(
                    mobilisation.mobilisation_required_amount,
                    bundle.financialSummary.currency
                  )
                : 'Restricted'}
            </p>
          </div>
          <div>
            <p className="text-[#646b65]">Verified Deposit Paid</p>
            <p className="font-mono font-bold text-[#22372a] mt-0.5">
              {bundle.financialSummary.permitted && mobilisation.verified_paid_total != null
                ? formatCurrency(
                    mobilisation.verified_paid_total,
                    bundle.financialSummary.currency
                  )
                : bundle.financialSummary.permitted
                  ? formatCurrency(0, bundle.financialSummary.currency)
                  : 'Restricted'}
            </p>
          </div>
          <div>
            <p className="text-[#646b65]">Mobilisation Sign-Off</p>
            <p className="font-medium text-[#1d231e] mt-0.5">
              {mobilisation.mobilisation_approved_by_name
                ? `${mobilisation.mobilisation_approved_by_name} · ${formatShortDate(mobilisation.mobilisation_approved_at)}`
                : 'Pending verification'}
            </p>
          </div>
        </div>

        {mobilisation.mobilisation_status !== 'approved' &&
          Array.isArray(mobilisation.outstanding_conditions) &&
          mobilisation.outstanding_conditions.length > 0 && (
            <div className="rounded-[10px] border border-[#e5e7dd] bg-[#fcfcf9] p-3 text-xs space-y-1">
              <p className="font-semibold text-[#1d231e]">Outstanding Mobilisation Conditions</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[#4c564f]">
                {mobilisation.outstanding_conditions.map((cond, idx) => (
                  <li key={idx}>{cond}</li>
                ))}
              </ul>
            </div>
          )}
      </section>

      {/* 8-Step Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {steps.map((st) => (
          <button
            key={st.num}
            type="button"
            onClick={() => onNavigate(st.section)}
            className={`text-left rounded-[14px] border p-4 space-y-2 transition-colors cursor-pointer ${
              st.done
                ? 'bg-white border-[#cddcc8] hover:border-[#18b892]'
                : 'bg-[#fcfcf9] border-[#e5e7dd] hover:bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`w-6 h-6 rounded-full text-xs font-mono font-bold flex items-center justify-center ${
                  st.done ? 'bg-[#18b892] text-white' : 'bg-[#edf2e8] text-[#22372a]'
                }`}
              >
                {st.num}
              </span>
              <StatusText label={st.done ? 'Complete' : 'In Progress'} tone={st.done ? 'emerald' : 'slate'} />
            </div>
            <h3 className="text-sm font-bold text-[#1d231e]">{st.title}</h3>
            <p className="text-xs text-[#646b65] leading-relaxed">{st.detail}</p>
          </button>
        ))}
      </div>

      {bundle.preworkInspections.some((i) => !i.clearance_to_proceed) && (
        <div className="rounded-[14px] border border-[#e5d5ba] bg-[#f7efe1] p-4 flex items-start gap-3 text-xs text-[#805b2a]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            <strong>Active Pre-Work Surface Notice:</strong> One or more project areas currently hold a Technical / QC pre-work observation. Visit{' '}
            <button
              type="button"
              onClick={() => onNavigate('brief')}
              className="underline font-semibold cursor-pointer"
            >
              Brief &amp; Selections
            </button>{' '}
            to review details.
          </p>
        </div>
      )}
    </div>
  );
};
