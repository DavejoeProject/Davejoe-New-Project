import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Users,
  Search,
  Filter,
  Plus,
  ArrowLeft,
  RefreshCw,
  AlertCircle,
  Eye,
  Edit3,
  UserPlus,
  CheckCircle2,
  FolderKanban,
  Phone,
  Briefcase,
  Check,
  ExternalLink,
  Shield,
  Mail,
  UserCheck,
  AlertTriangle,
  FolderPlus,
  ClipboardCheck,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import {
  WorkforceService,
  PersonnelRecord,
  PersonnelDirectoryMetrics,
  ALL_NINE_ROLES,
  WorkforceMemberRecord,
  StaffReadinessIntegrityReport,
} from '../../services/workforceService';
import { AddWorkforceModal } from './AddWorkforceModal';
import { EditWorkforceModal } from './EditWorkforceModal';
import { WorkforceDetailModal } from './WorkforceDetailModal';
import { AssignWorkerModal } from './AssignWorkerModal';
import { WorkforceNavTabs } from './WorkforceNavTabs';
import { ContextualQuestionHint } from '../help/ContextualHintDock';

interface WorkforceModuleProps {
  onBackToDashboard?: () => void;
  excludeLeadershipRoles?: boolean;
}

export const WorkforceModule: React.FC<WorkforceModuleProps> = ({
  onBackToDashboard,
  excludeLeadershipRoles,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  const isManagementRoute = location.pathname.startsWith('/management');
  const isExecutiveRoute = location.pathname.startsWith('/executive');
  const shouldExcludeLeadership = excludeLeadershipRoles ?? location.pathname.startsWith('/admin');
  const baseStaffPath = isManagementRoute
    ? '/management/workforce'
    : isExecutiveRoute
    ? '/executive/workforce'
    : '/admin/workforce';

  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [metrics, setMetrics] = useState<PersonnelDirectoryMetrics>({
    totalPersonnel: 0,
    activePersonnel: 0,
    suspendedPersonnel: 0,
    assignedPersonnel: 0,
    availablePersonnel: 0,
    byRoleCount: {
      management: 0,
      executive_director: 0,
      admin: 0,
      technical: 0,
      supervisor: 0,
      procurement: 0,
      accounts: 0,
      artisan: 0,
      social_media_manager: 0,
      crm_sales: 0,
    },
  });
  const [uniqueRoles, setUniqueRoles] = useState<{ slug: string; name: string }[]>(() =>
    ALL_NINE_ROLES.filter(
      (r) => !shouldExcludeLeadership || (r.slug !== 'management' && r.slug !== 'executive_director')
    ).map((r) => ({ slug: r.slug, name: r.name }))
  );
  const [uniqueTrades, setUniqueTrades] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [schemaWarning, setSchemaWarning] = useState<string | null>(null);
  const [resolvingActionId, setResolvingActionId] = useState<string | null>(null);

  // Staff Readiness & Integrity Report
  const [integrityReport, setIntegrityReport] = useState<StaffReadinessIntegrityReport | null>(null);
  const [integrityReportError, setIntegrityReportError] = useState<string | null>(null);
  const [showIntegrityReport, setShowIntegrityReport] = useState(true);
  const [activeIntegrityTab, setActiveIntegrityTab] = useState<
    'missing_identity' | 'unassigned' | 'inactive' | 'expired' | 'future' | 'unlinked'
  >('missing_identity');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [tradeFilter, setTradeFilter] = useState<string>('all');
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'assigned' | 'available'>('all');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<WorkforceMemberRecord | null>(null);
  const [viewingMember, setViewingMember] = useState<WorkforceMemberRecord | null>(null);
  const [assigningMember, setAssigningMember] = useState<WorkforceMemberRecord | null>(null);
  const [assigningStaffCandidate, setAssigningStaffCandidate] = useState<PersonnelRecord | null>(null);
  const [provisioningCandidate, setProvisioningCandidate] = useState<{
    profileId: string;
    fullName: string;
    roleName: string;
  } | null>(null);
  const [provisionType, setProvisionType] = useState<'permanent' | 'temporary'>('permanent');
  const [isProvisioning, setIsProvisioning] = useState(false);

  // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  };

  // Complete personnel fetch
  const fetchPersonnel = useCallback(
    async (isManualRefresh: boolean = false) => {
      if (isManualRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      const [res, reportRes] = await Promise.all([
        WorkforceService.getCompletePersonnelDirectory({
          search: searchQuery,
          role: roleFilter,
          status: statusFilter,
          trade: tradeFilter,
          assignmentStatus: assignmentFilter,
          excludeLeadershipRoles: shouldExcludeLeadership,
        }),
        WorkforceService.getStaffReadinessIntegrityReport(),
      ]);

      if (res.error) {
        setErrorMessage(res.error);
      } else {
        setPersonnel(res.data);
        setMetrics(res.metrics);
        setUniqueRoles(res.uniqueRoles);
        setUniqueTrades(res.uniqueTrades);
        setSchemaWarning(res.schemaWarning || null);
      }

      if (reportRes.data) {
        setIntegrityReport(reportRes.data);
        setIntegrityReportError(null);
      } else if (reportRes.error) {
        setIntegrityReportError(reportRes.error);
      }

      setIsLoading(false);
      setIsRefreshing(false);
    },
    [searchQuery, roleFilter, statusFilter, tradeFilter, assignmentFilter, shouldExcludeLeadership]
  );

  useEffect(() => {
    fetchPersonnel();
  }, [fetchPersonnel]);

  const handleOpenAssignModal = async (person: PersonnelRecord) => {
    if (person.workforceId) {
      setResolvingActionId(`assign:${person.id}`);
      const res = await WorkforceService.getWorkforceMemberById(person.workforceId);
      setResolvingActionId(null);

      if (res.error || !res.data) {
        setErrorMessage(res.error || 'Unable to load workforce record for project assignment.');
        return;
      }

      setAssigningStaffCandidate(null);
      setAssigningMember(res.data);
      return;
    }

    if (!person.profileId) {
      setErrorMessage('Cannot assign a person without a profile or workforce ID.');
      return;
    }

    setAssigningMember(null);
    setAssigningStaffCandidate(person);
  };

  const handleOpenControlCentre = async (person: PersonnelRecord) => {
    if (person.workforceId) {
      navigate(`${baseStaffPath}/${person.workforceId}`);
      return;
    }

    if (!person.profileId) {
      setErrorMessage('Cannot open Control Centre without a profile or workforce record.');
      return;
    }

    setProvisionType('permanent');
    setProvisioningCandidate({
      profileId: person.profileId,
      fullName: person.fullName,
      roleName: person.primaryRoleName,
    });
  };

  const handleConfirmProvisionIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisioningCandidate) return;

    setIsProvisioning(true);
    const res = await WorkforceService.adminProvisionWorkforceIdentity(
      provisioningCandidate.profileId,
      provisionType
    );
    setIsProvisioning(false);

    if (res.error || !res.data) {
      setErrorMessage(res.error || 'Unable to provision workforce identity.');
      return;
    }

    const provisionedId = res.data.id;
    const candidateName = provisioningCandidate.fullName;
    setProvisioningCandidate(null);
    showToast(`Provisioned ${provisionType} workforce identity for ${candidateName}.`);
    await fetchPersonnel(true);
    navigate(`${baseStaffPath}/${provisionedId}`);
  };

  // Role badge helper
  const getRoleConfig = (slug: string) => {
    return (
      ALL_NINE_ROLES.find((r) => r.slug === slug) || {
        slug,
        name: slug.replace(/_/g, ' '),
        department: 'General',
        badgeClasses: 'bg-slate-100 text-slate-700 border-slate-200',
      }
    );
  };

  const statusBadge = (st: string) => {
    switch (st.toLowerCase()) {
      case 'active':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'suspended':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'inactive':
        return 'bg-slate-100 text-slate-600 border-slate-200';
      case 'pending':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-slate-50 text-slate-600 border-slate-200';
    }
  };

  return (
    <div className="space-y-6 pb-12 select-auto">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold animate-in slide-in-from-top-4 duration-200">
          <CheckCircle2 className="w-4 h-4 text-[#18b892]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Header & Breadcrumb */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs">
        {onBackToDashboard && (
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18b892] hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dashboard</span>
          </button>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#18b892]">
                ENTERPRISE STAFF &amp; PERSONNEL ROSTER
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#18b892]/10 text-[#18b892] flex items-center justify-center shrink-0 border border-[#18b892]/20">
                <Users className="w-5 h-5" />
              </div>
              <span>Staff Directory</span>
              <ContextualQuestionHint
                variant="icon"
                hintId="staff-workforce"
                title="How Staff Directory, Workforce Identity & Assignments work"
              />
            </h1>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
              {shouldExcludeLeadership
                ? 'All registered administrative, operational, technical, and field staff accounts across assigned roles — ready for project deployment (Management/CEO and Executive Director excluded).'
                : 'Complete operational directory across all nine roles, administrative personnel, site supervisors, artisans, and active project assignments.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => fetchPersonnel(true)}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              title="Refresh personnel from database"
            >
              <RefreshCw
                className={`w-4 h-4 text-[#18b892] shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#18b892] hover:bg-[#139c7b] text-white text-sm font-bold rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
              <span>Register Staff</span>
            </button>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <WorkforceNavTabs activeTab="directory" />

      {/* Database Migration Notice when RPC/RLS is not yet applied */}
      {schemaWarning && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-amber-900 shadow-2xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm space-y-1">
            <p className="font-bold">Database Migration Required for Full Staff Visibility</p>
            <p className="text-amber-800 leading-relaxed">{schemaWarning}</p>
          </div>
        </div>
      )}

      {/* Summary KPI Cards Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5 sm:gap-4">
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block">
            TOTAL STAFF
          </span>
          <span className="text-3xl sm:text-4xl font-bold text-slate-900 mt-1.5 block font-mono tracking-tight">
            {metrics.totalPersonnel}
          </span>
          <span className="text-xs text-slate-500 font-medium mt-0.5 block">
            {shouldExcludeLeadership ? 'Operational & admin roles' : 'Across all 9 roles'}
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block">
            ACTIVE STAFF
          </span>
          <span className="text-3xl sm:text-4xl font-bold text-emerald-700 mt-1.5 block font-mono tracking-tight">
            {metrics.activePersonnel}
          </span>
          <span className="text-xs text-emerald-600 font-medium mt-0.5 block">Verified active</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block">
            ON SITE DEPLOYED
          </span>
          <span className="text-3xl sm:text-4xl font-bold text-blue-700 mt-1.5 block font-mono tracking-tight">
            {metrics.assignedPersonnel}
          </span>
          <span className="text-xs text-blue-600 font-medium mt-0.5 block">Assigned to projects</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block">
            AVAILABLE
          </span>
          <span className="text-3xl sm:text-4xl font-bold text-[#18b892] mt-1.5 block font-mono tracking-tight">
            {metrics.availablePersonnel}
          </span>
          <span className="text-xs text-slate-500 font-medium mt-0.5 block">Ready for assignment</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs col-span-2 sm:col-span-1">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block">
            SUSPENDED
          </span>
          <span className="text-3xl sm:text-4xl font-bold text-rose-600 mt-1.5 block font-mono tracking-tight">
            {metrics.suspendedPersonnel}
          </span>
          <span className="text-xs text-rose-500 font-medium mt-0.5 block">Access revoked</span>
        </div>
      </div>

      {/* Role Distribution Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-3">
          Filter by Role ({uniqueRoles.length} {shouldExcludeLeadership ? 'Operational & Admin Roles' : 'System Roles'})
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRoleFilter('all')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              roleFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            All Roles ({metrics.totalPersonnel})
          </button>
          {uniqueRoles.map((r) => {
            const count = metrics.byRoleCount[r.slug] || 0;
            const isSelected = roleFilter === r.slug;
            return (
              <button
                key={r.slug}
                type="button"
                onClick={() => setRoleFilter(r.slug)}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer border flex items-center gap-2 whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#18b892] text-white border-[#18b892] shadow-xs'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <span>{r.name}</span>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-mono font-bold ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Staff Readiness & Data Integrity Report */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E6F4EA] text-[#18b892] flex items-center justify-center">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Staff Readiness &amp; Data Integrity Report
                </h2>
                <ContextualQuestionHint
                  variant="icon"
                  hintId="staff-workforce"
                  title="How Staff Readiness & Data Integrity verification works"
                />
              </div>
              <p className="text-xs text-slate-500">
                {integrityReport
                  ? `${integrityReport.summary.ready_staff_count} of ${integrityReport.summary.active_staff_total} active Davejoe staff ready for deployment & daily attendance (Lagos date: ${integrityReport.server_date_lagos})`
                  : 'Live operational audit of staff workforce identities, assignments, and attendance eligibility'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowIntegrityReport((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <span>{showIntegrityReport ? 'Hide Report' : 'Inspect Report'}</span>
            {showIntegrityReport ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showIntegrityReport && (
          <div className="p-5 space-y-4">
            {integrityReportError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                {integrityReportError}
              </div>
            ) : !integrityReport ? (
              <div className="text-xs text-slate-400 py-3">Loading live readiness report...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {[
                    {
                      key: 'missing_identity' as const,
                      label: 'Needs Workforce ID',
                      count: integrityReport.summary.missing_workforce_identity_count,
                      tone: 'amber',
                    },
                    {
                      key: 'unassigned' as const,
                      label: 'Unassigned Active Staff',
                      count: integrityReport.summary.active_staff_unassigned_count,
                      tone: 'amber',
                    },
                    {
                      key: 'inactive' as const,
                      label: 'Inactive Workforce',
                      count: integrityReport.summary.inactive_workforce_count,
                      tone: 'rose',
                    },
                    {
                      key: 'expired' as const,
                      label: 'Expired Active Dates',
                      count: integrityReport.summary.expired_active_assignments_count,
                      tone: 'rose',
                    },
                    {
                      key: 'future' as const,
                      label: 'Future Start Dates',
                      count: integrityReport.summary.future_assignments_count,
                      tone: 'blue',
                    },
                    {
                      key: 'unlinked' as const,
                      label: 'Unlinked / Standalone',
                      count: integrityReport.summary.duplicate_or_unlinked_workforce_count,
                      tone: 'slate',
                    },
                  ].map((item) => {
                    const isActive = activeIntegrityTab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setActiveIntegrityTab(item.key)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          isActive
                            ? 'border-[#18b892] bg-emerald-50/60 shadow-2xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-[11px] font-semibold text-slate-500 truncate">{item.label}</div>
                        <div className="text-xl font-bold font-mono text-slate-900 mt-1">{item.count}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Active Integrity List */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 max-h-60 overflow-y-auto space-y-2">
                  {activeIntegrityTab === 'missing_identity' &&
                    (integrityReport.missing_workforce_identity.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-medium py-2 px-1">
                        All active Davejoe staff logins have linked Workforce Directory identities.
                      </p>
                    ) : (
                      integrityReport.missing_workforce_identity.map((row) => (
                        <div
                          key={row.profile_id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{row.full_name}</span>
                            {row.email && <span className="text-slate-500 ml-2">{row.email}</span>}
                            <span className="ml-2 text-[11px] text-slate-500">
                              Roles: {(row.roles || []).join(', ') || 'None'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setProvisioningCandidate({
                                profileId: row.profile_id,
                                fullName: row.full_name,
                                roleName: (row.roles || [])[0] || 'Staff',
                              })
                            }
                            className="px-2.5 py-1 rounded-md bg-[#18b892] hover:bg-[#139c7b] text-white font-semibold cursor-pointer"
                          >
                            Provision Identity
                          </button>
                        </div>
                      ))
                    ))}

                  {activeIntegrityTab === 'unassigned' &&
                    (integrityReport.unassigned_active_staff.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-medium py-2 px-1">
                        All active Davejoe staff hold at least one active project assignment.
                      </p>
                    ) : (
                      integrityReport.unassigned_active_staff.map((row) => {
                        const matchingPerson = personnel.find((p) => p.profileId === row.profile_id);
                        return (
                          <div
                            key={row.profile_id}
                            className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-900">{row.full_name}</span>
                              {row.email && <span className="text-slate-500 ml-2">{row.email}</span>}
                              <span className="ml-2 text-[11px] text-slate-500">
                                {row.workforce_id ? 'Identity Ready' : 'Needs Identity'}
                              </span>
                            </div>
                            {matchingPerson && (
                              <button
                                type="button"
                                onClick={() => handleOpenAssignModal(matchingPerson)}
                                className="px-2.5 py-1 rounded-md bg-[#18b892] hover:bg-[#139c7b] text-white font-semibold cursor-pointer"
                              >
                                Assign Project
                              </button>
                            )}
                          </div>
                        );
                      })
                    ))}

                  {activeIntegrityTab === 'inactive' &&
                    (integrityReport.inactive_workforce_records.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-medium py-2 px-1">
                        No inactive or suspended workforce records detected.
                      </p>
                    ) : (
                      integrityReport.inactive_workforce_records.map((row) => (
                        <div
                          key={row.workforce_id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{row.full_name}</span>
                            <span className="ml-2 font-mono text-slate-500">{row.workforce_code}</span>
                            <span className="ml-2 text-rose-700 font-semibold capitalize">
                              Workforce: {row.workforce_status}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(`${baseStaffPath}/${row.workforce_id}`)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            Open Control Centre
                          </button>
                        </div>
                      ))
                    ))}

                  {activeIntegrityTab === 'expired' &&
                    (integrityReport.expired_active_assignments.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-medium py-2 px-1">
                        No expired active project assignments found.
                      </p>
                    ) : (
                      integrityReport.expired_active_assignments.map((row) => (
                        <div
                          key={row.assignment_id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{row.staff_name}</span>
                            <span className="ml-2 text-slate-600">{row.project_name}</span>
                            <span className="ml-2 font-mono text-rose-700">Ended: {row.end_date}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(`${baseStaffPath}/${row.workforce_member_id}`)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            Review Assignment
                          </button>
                        </div>
                      ))
                    ))}

                  {activeIntegrityTab === 'future' &&
                    (integrityReport.future_assignments.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2 px-1">
                        No upcoming future-dated project assignments queued.
                      </p>
                    ) : (
                      integrityReport.future_assignments.map((row) => (
                        <div
                          key={row.assignment_id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{row.staff_name}</span>
                            <span className="ml-2 text-slate-600">{row.project_name}</span>
                            <span className="ml-2 font-mono text-blue-700">Starts: {row.effective_start_date}</span>
                          </div>
                        </div>
                      ))
                    ))}

                  {activeIntegrityTab === 'unlinked' &&
                    (integrityReport.duplicate_or_unlinked_identities.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-medium py-2 px-1">
                        No unlinked or phone-only workforce records found.
                      </p>
                    ) : (
                      integrityReport.duplicate_or_unlinked_identities.map((row) => (
                        <div
                          key={row.workforce_id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-slate-900">{row.workforce_code}</span>
                            <span className="ml-2 text-slate-600">{row.trade}</span>
                            <span className="ml-2 text-amber-700 font-semibold">{row.issue.replace(/_/g, ' ')}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(`${baseStaffPath}/${row.workforce_id}`)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            Inspect Record
                          </button>
                        </div>
                      ))
                    ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3.5">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4.5 h-4.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by name, email, phone, trade, role, or project..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 pl-10 pr-4 bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#18b892] focus:ring-1 focus:ring-[#18b892] transition-all"
          />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Quick Status Buttons */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Status
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                statusFilter === 'active' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('suspended')}
              className={`px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                statusFilter === 'suspended' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Suspended
            </button>
          </div>

          {/* Trade Filter */}
          {uniqueTrades.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs sm:text-sm font-semibold text-slate-500 shrink-0">Trade:</span>
              <select
                value={tradeFilter}
                onChange={(e) => setTradeFilter(e.target.value)}
                className="h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-[#18b892] cursor-pointer"
              >
                <option value="all">All Trades</option>
                {uniqueTrades.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Deployment Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs sm:text-sm font-semibold text-slate-500 shrink-0">Deployment:</span>
            <select
              value={assignmentFilter}
              onChange={(e) =>
                setAssignmentFilter(e.target.value as 'all' | 'assigned' | 'available')
              }
              className="h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-[#18b892] cursor-pointer"
            >
              <option value="all">All Staff</option>
              <option value="assigned">Assigned to Project</option>
              <option value="available">Available (Unassigned)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs p-8 animate-pulse space-y-4">
          <div className="h-6 bg-slate-100 rounded w-1/4" />
          <div className="space-y-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-14 bg-slate-50 rounded-lg border border-slate-100" />
            ))}
          </div>
        </div>
      ) : errorMessage ? (
        <div className="bg-white rounded-xl border border-red-200/90 shadow-2xs p-10 text-center max-w-lg mx-auto">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mx-auto mb-3">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">Unable to load staff records.</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
            {errorMessage}
          </p>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => fetchPersonnel(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Query</span>
            </button>
          </div>
        </div>
      ) : personnel.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs p-12 text-center max-w-2xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-[#18b892] flex items-center justify-center mx-auto mb-4 border border-[#18b892]/20">
            <Users className="w-7 h-7" strokeWidth={1.8} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">No staff match current filters</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
            Try adjusting your role or status filter to see other staff across Davejoe Interiors.
          </p>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                setRoleFilter('all');
                setStatusFilter('all');
                setSearchQuery('');
                setAssignmentFilter('all');
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4 font-bold min-w-[200px]">Personnel</th>
                  <th className="py-3.5 px-3 font-bold min-w-[180px]">Role &amp; Department</th>
                  <th className="py-3.5 px-3 font-bold min-w-[150px]">Contact Details</th>
                  <th className="py-3.5 px-3 font-bold min-w-[110px]">Status</th>
                  <th className="py-3.5 px-3 font-bold min-w-[180px]">Current Deployment</th>
                  <th className="py-3.5 px-3 font-bold min-w-[130px]">Staff Code</th>
                  <th className="py-3.5 px-4 font-bold text-right min-w-[130px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {personnel.map((person) => {
                  const roleCfg = getRoleConfig(person.primaryRoleSlug);
                  const activeAssign = person.activeAssignment;
                  const rolesToShow =
                    person.assignedRoles.length > 0
                      ? person.assignedRoles
                      : [{ id: person.primaryRoleSlug, name: person.primaryRoleName || roleCfg.name, slug: person.primaryRoleSlug }];
                  const isResolvingAssign = resolvingActionId === `assign:${person.id}`;
                  const isResolvingCentre = resolvingActionId === `centre:${person.id}`;

                  return (
                    <tr
                      key={person.id}
                      className="hover:bg-slate-50/80 transition-colors group cursor-pointer"
                      onClick={() => handleOpenControlCentre(person)}
                    >
                      {/* Name & Avatar */}
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-[#18b892]/10 text-[#18b892] flex items-center justify-center font-bold text-sm shrink-0 border border-[#18b892]/25">
                            {person.fullName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 group-hover:text-[#18b892] transition-colors truncate">
                              {person.fullName}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate mt-0.5">
                              {person.email ? (
                                <span className="flex items-center gap-1.5 truncate text-slate-600">
                                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{person.email}</span>
                                </span>
                              ) : (
                                <span className="text-slate-400 italic">No email record</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role & Department */}
                      <td className="py-4 px-3">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {rolesToShow.map((assignedRole) => {
                              const cfg = getRoleConfig(assignedRole.slug);
                              return (
                                <span
                                  key={`${person.id}-${assignedRole.slug}-${assignedRole.id}`}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap ${cfg.badgeClasses}`}
                                >
                                  <Shield className="w-3.5 h-3.5 shrink-0" />
                                  <span>{assignedRole.name || cfg.name}</span>
                                </span>
                              );
                            })}
                          </div>
                          <div className="text-xs text-slate-500 font-medium">
                            {person.department} • {person.trade}
                          </div>
                        </div>
                      </td>

                      {/* Contact */}
                      <td className="py-4 px-3">
                        <div className="font-mono text-xs text-slate-700 whitespace-nowrap">
                          {person.phone ? (
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{person.phone}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic font-sans">No phone</span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-4 px-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold border capitalize whitespace-nowrap ${statusBadge(
                            person.status
                          )}`}
                        >
                          {person.status}
                        </span>
                      </td>

                      {/* Current Deployment */}
                      <td className="py-4 px-3">
                        {activeAssign ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
                              {activeAssign.projects?.project_code || 'PRJ'}
                            </span>
                            <span className="font-medium text-slate-900 truncate max-w-[150px]">
                              {activeAssign.projects?.name || 'Assigned Site'}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-block px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                            Available
                          </span>
                        )}
                      </td>

                      {/* Workforce Code */}
                      <td className="py-4 px-3">
                        {person.workforceCode ? (
                          <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 whitespace-nowrap">
                            {person.workforceCode}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 font-medium">Staff Account</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={Boolean(resolvingActionId) || person.status === 'suspended' || person.status === 'inactive'}
                            onClick={() => handleOpenAssignModal(person)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#139c7b] text-white text-xs font-bold transition-all cursor-pointer shadow-2xs disabled:opacity-50 whitespace-nowrap"
                            title="Assign this staff member to a project"
                          >
                            <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                            <span>{isResolvingAssign ? 'Preparing...' : 'Assign Project'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(resolvingActionId)}
                            onClick={() => handleOpenControlCentre(person)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer border border-slate-200 disabled:opacity-50 whitespace-nowrap"
                            title="Open Staff Control Centre"
                          >
                            <span>{isResolvingCentre ? 'Opening...' : 'Control Centre'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Table Footer Count */}
          <div className="px-4 py-3 bg-slate-50/50 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
            <span>
              Showing {personnel.length} of {metrics.totalPersonnel} total staff records
            </span>
          </div>
        </div>
      )}

      {/* Interactive Modals */}
      <AddWorkforceModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onCreated={(msg) => {
          showToast(msg);
          fetchPersonnel(true);
        }}
      />

      <EditWorkforceModal
        member={editingMember}
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        onUpdated={(msg) => {
          showToast(msg);
          fetchPersonnel(true);
        }}
      />

      <WorkforceDetailModal
        member={viewingMember}
        isOpen={Boolean(viewingMember)}
        onClose={() => setViewingMember(null)}
        onOpenEdit={(m) => setEditingMember(m)}
        onOpenAssign={(m) => setAssigningMember(m)}
      />

      <AssignWorkerModal
        member={assigningMember}
        staffCandidate={assigningStaffCandidate}
        isOpen={Boolean(assigningMember || assigningStaffCandidate)}
        onClose={() => {
          setAssigningMember(null);
          setAssigningStaffCandidate(null);
        }}
        onAssigned={(msg) => {
          showToast(msg);
          fetchPersonnel(true);
        }}
      />

      {provisioningCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs">
          <form
            onSubmit={handleConfirmProvisionIdentity}
            className="bg-white rounded-2xl border border-slate-200/90 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Provision Workforce Identity</h2>
                <p className="text-xs text-slate-500">
                  {provisioningCandidate.fullName} • {provisioningCandidate.roleName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProvisioningCandidate(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Create a strict profile-linked Workforce Directory identity so this staff account can be assigned to projects, tracked in Control Centre, and clock in for attendance.
              </p>
              <label className="block text-xs font-semibold text-slate-700">
                Engagement Type <span className="text-rose-600">*</span>
                <select
                  value={provisionType}
                  onChange={(e) => setProvisionType(e.target.value as 'permanent' | 'temporary')}
                  className="mt-1.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
                >
                  <option value="permanent">Permanent Staff</option>
                  <option value="temporary">Temporary / Contract Workforce</option>
                </select>
              </label>
            </div>
            <div className="px-6 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setProvisioningCandidate(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProvisioning}
                className="px-4 py-2 rounded-lg bg-[#18b892] hover:bg-[#139c7b] text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {isProvisioning ? 'Provisioning...' : 'Provision & Open Control Centre'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default WorkforceModule;
