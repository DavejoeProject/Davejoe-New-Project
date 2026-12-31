import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Building2, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import {
  ClientAccount,
  ClientPortalService,
  ClientProjectAccess,
  PortalProjectSummary,
  ProjectPortalBundle,
} from '../../services/clientPortalService';
import {
  ClientPortalWorkflowService,
  ExtendedPortalWorkflowBundle,
} from '../../services/clientPortalWorkflowService';
import {
  CorporateAuthorityService,
  CorporatePortfolioSummary,
  EffectiveAuthorityEvaluation,
} from '../../services/corporateAuthorityService';
import { AppNotification } from '../../services/notificationService';
import { resolveClientDashboardProfile } from '../../lib/clientDesignation';
import { sanitizeClientPortalError } from '../../lib/portalSecurity';
import { PortalShell } from './portal/PortalShell';
import {
  PortalCommonContext,
  PortalNavSection,
  isCommercialDeliveryModel,
} from './portal/portalTypes';
import {
  PortalCommercialDashboardView,
  PortalJourneyView,
  PortalPortfolioView,
  PortalProjectOverviewView,
} from './portal/PortalOverviewViews';
import {
  PortalBriefAndSelectionsView,
  PortalMediaGalleryView,
  PortalScheduleAndUpdatesView,
  PortalWorkPackagesView,
} from './portal/PortalProjectInfoViews';
import {
  PortalFinanceView,
  PortalQuotationContractView,
  PortalVariationsView,
} from './portal/PortalAgreementsViews';
import {
  PortalAccountPreferencesModal,
  PortalAftercareCareView,
  PortalCompletionsHandoverView,
  PortalCoordinationView,
  PortalFilesRecordsView,
  PortalMessagesVisitsView,
  PortalRequestsComplaintsView,
  PortalTeamAuthorityView,
} from './portal/PortalCommunicationCompletionViews';
import {
  PortalMySubmissionsView,
  PortalReportConcernView,
  PortalVerifiedEvidenceView,
} from './portal/PortalEvidenceViews';
import { PortalSharedItemsView } from './portal/PortalSharedItemsView';

const EMPTY_EXTENDED_BUNDLE: ExtendedPortalWorkflowBundle = {
  governance: null,
  invoices: [],
  payments: [],
  progressClaims: [],
  messages: [],
  walkthroughs: [],
  rfis: [],
  siteInstructions: [],
  feedback: [],
  referrals: [],
  migrationPending: false,
};

export const ClientPortalDashboard: React.FC = () => {
  const { user, profile, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unauthorizedProjectBlocked, setUnauthorizedProjectBlocked] = useState(false);

  const [accessRecords, setAccessRecords] = useState<ClientProjectAccess[]>([]);
  const [clientAccount, setClientAccount] = useState<ClientAccount | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [bundle, setBundle] = useState<ProjectPortalBundle | null>(null);
  const [extendedBundle, setExtendedBundle] =
    useState<ExtendedPortalWorkflowBundle>(EMPTY_EXTENDED_BUNDLE);
  const [portfolioSummary, setPortfolioSummary] = useState<CorporatePortfolioSummary | null>(null);
  const [effectiveAuthority, setEffectiveAuthority] =
    useState<EffectiveAuthorityEvaluation | null>(null);

  const [activeSection, setActiveSection] = useState<PortalNavSection>('overview');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const initializedHomeForProjectRef = useRef<string | null>(null);

  const actorName = useMemo(() => {
    return (
      profile?.display_name ||
      [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
      user?.email ||
      'Authorized Client Representative'
    );
  }, [profile, user]);

  const activeAccess = useMemo(
    () => accessRecords.find((r) => r.project_id === selectedProjectId) || null,
    [accessRecords, selectedProjectId]
  );

  const authorizedProjects = useMemo<PortalProjectSummary[]>(() => {
    return accessRecords
      .map((r) => r.project)
      .filter((p): p is PortalProjectSummary => Boolean(p));
  }, [accessRecords]);

  // Extract optional deep-linked projectId from /client-portal/projects/:projectId, /client/projects/:projectId, or ?projectId=...
  const requestedUrlProjectId = useMemo(() => {
    const pathMatch = location.pathname.match(/^\/client(?:-portal)?\/projects\/([^/?#]+)/);
    if (pathMatch && pathMatch[1]) {
      return decodeURIComponent(pathMatch[1]).trim();
    }
    const params = new URLSearchParams(location.search);
    const qId = params.get('projectId');
    return qId ? qId.trim() : null;
  }, [location.pathname, location.search]);

  const loadPortalContext = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      setUnauthorizedProjectBlocked(false);
      try {
        const ctx = await ClientPortalService.getMyClientPortalContext(user.id);
        const records = ctx.accessRecords;

        setAccessRecords(records);
        setClientAccount(ctx.account || records[0]?.client || null);

        if (requestedUrlProjectId) {
          const matched = records.find((r) => r.project_id === requestedUrlProjectId);
          if (!matched) {
            setUnauthorizedProjectBlocked(true);
            setSelectedProjectId('');
            setBundle(null);
            return;
          }
          setUnauthorizedProjectBlocked(false);
          setSelectedProjectId(matched.project_id);
          return;
        }

        setSelectedProjectId((prev) => {
          if (prev && records.some((r) => r.project_id === prev)) {
            return prev;
          }
          return records.length > 0 ? records[0].project_id : '';
        });

        if (records.length === 0) {
          setBundle(null);
        }
      } catch (err) {
        if (!silent) {
          setError(sanitizeClientPortalError(err, 'Unable to load your authorized projects.'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user, requestedUrlProjectId]
  );

  // Load strictly authorized projects for this authenticated client contact
  useEffect(() => {
    void loadPortalContext();
  }, [loadPortalContext]);

  // Real-time synchronization for newly assigned, updated, or revoked project access
  useEffect(() => {
    if (!user?.id) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleContextSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void loadPortalContext({ silent: true });
      }, 250);
    };

    const accessChannel = supabase
      .channel(`client-portal-access-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'client_project_access',
          filter: `user_id=eq.${user.id}`,
        },
        scheduleContextSync
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'client_contacts',
          filter: `user_id=eq.${user.id}`,
        },
        scheduleContextSync
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(accessChannel);
    };
  }, [user?.id, loadPortalContext]);

  const refreshBundle = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!selectedProjectId) {
        setBundle(null);
        setExtendedBundle(EMPTY_EXTENDED_BUNDLE);
        return;
      }
      const silent = Boolean(options?.silent);
      const selectedProject = authorizedProjects.find((project) => project.id === selectedProjectId);
      if (
        !activeAccess ||
        !selectedProject ||
        activeAccess.project_id !== selectedProjectId ||
        activeAccess.client_id !== selectedProject.client_id
      ) {
        setBundle(null);
        setExtendedBundle(EMPTY_EXTENDED_BUNDLE);
        setEffectiveAuthority(null);
        setUnauthorizedProjectBlocked(true);
        if (!silent) setError('This project is not assigned to your authorized client account.');
        return;
      }
      if (!silent) {
        setBundleLoading(true);
        setError(null);
      }
      try {
        const [data, authEval] = await Promise.all([
          ClientPortalService.getProjectPortalBundle(selectedProjectId, {
            isClientView: true,
            access: activeAccess,
          }),
          user
            ? CorporateAuthorityService.evaluateEffectiveAuthority(activeAccess, user.id).catch(
                () => null
              )
            : Promise.resolve(null),
        ]);

        if (data.project.client_id !== activeAccess.client_id) {
          throw new Error('The returned project does not match your authorized client account.');
        }

        const ext = await ClientPortalWorkflowService.loadExtendedBundle(
          selectedProjectId,
          activeAccess.client_id,
          activeAccess,
          data.project.project_delivery_model
        ).catch((extErr) => ({
          ...EMPTY_EXTENDED_BUNDLE,
          governanceError: sanitizeClientPortalError(
            extErr,
            'Unable to verify server mobilisation governance state.'
          ),
          financialError: sanitizeClientPortalError(
            extErr,
            'Unable to load project financial records.'
          ),
        }));

        setBundle(data);
        setExtendedBundle(ext);
        setEffectiveAuthority(authEval);
        setUnauthorizedProjectBlocked(false);
      } catch (err) {
        setBundle(null);
        setExtendedBundle(EMPTY_EXTENDED_BUNDLE);
        setEffectiveAuthority(null);
        if (!silent) {
          setError(sanitizeClientPortalError(err, 'Unable to load project details.'));
        }
      } finally {
        if (!silent) setBundleLoading(false);
      }
    },
    [selectedProjectId, activeAccess, authorizedProjects, user]
  );

  // Never display the previous project's records while another authorized project is loading.
  useEffect(() => {
    setBundle(null);
    setExtendedBundle(EMPTY_EXTENDED_BUNDLE);
    setEffectiveAuthority(null);
  }, [selectedProjectId]);

  useEffect(() => {
    void refreshBundle();
  }, [refreshBundle]);

  // Project-scoped real-time synchronization for progress, work packages, specs, released evidence, and client deliverables
  useEffect(() => {
    if (!selectedProjectId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleBundleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void refreshBundle({ silent: true });
      }, 300);
    };

    const projectTables = [
      'project_work_packages',
      'project_progress_updates',
      'project_specifications',
      'evidence_client_releases',
      'project_area_completions',
      'prework_surface_inspections',
      'client_quotations_contracts',
      'project_variations',
      'client_requests_complaints',
      'client_weekly_summaries',
      'client_invoices',
      'client_payment_submissions',
      'client_project_messages',
      'client_project_publications',
      'client_project_publication_responses',
    ];

    let channel = supabase
      .channel(`client-portal-project-${selectedProjectId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'projects',
          filter: `id=eq.${selectedProjectId}`,
        },
        () => {
          scheduleBundleRefresh();
          void loadPortalContext({ silent: true });
        }
      );

    for (const table of projectTables) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter: `project_id=eq.${selectedProjectId}`,
        },
        scheduleBundleRefresh
      );
    }

    channel.subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
    };
  }, [selectedProjectId, refreshBundle, loadPortalContext]);

  // Load multi-project corporate portfolio rollup when client has multiple projects or portfolio access
  useEffect(() => {
    let active = true;
    async function loadPortfolio() {
      if (!user || accessRecords.length === 0) return;
      const shouldLoad =
        accessRecords.length > 1 || Boolean(effectiveAuthority?.corporatePortfolioAccess);
      if (!shouldLoad) return;
      try {
        const pf = await CorporateAuthorityService.getCorporatePortfolioSummary(
          activeAccess?.client_id || null
        );
        if (active) setPortfolioSummary(pf);
      } catch {
        // Non-blocking fallback
      }
    }
    void loadPortfolio();
    return () => {
      active = false;
    };
  }, [
    user,
    accessRecords.length,
    effectiveAuthority?.corporatePortfolioAccess,
    activeAccess?.client_id,
  ]);

  const dashboardProfile = useMemo(
    () =>
      resolveClientDashboardProfile(
        activeAccess,
        effectiveAuthority,
        accessRecords.length
      ),
    [activeAccess, effectiveAuthority, accessRecords.length]
  );

  // Choose role/model-appropriate landing view when switching projects
  useEffect(() => {
    if (!bundle) return;
    if (initializedHomeForProjectRef.current === bundle.project.id) return;
    initializedHomeForProjectRef.current = bundle.project.id;

    const cap = dashboardProfile.capabilities;
    if (
      isCommercialDeliveryModel(bundle.project.project_delivery_model) &&
      (cap.canViewCommercial || cap.canViewFinancials)
    ) {
      setActiveSection('commercial');
    } else {
      setActiveSection('overview');
    }
  }, [bundle, dashboardProfile.capabilities]);

  // Enforce visible-section boundaries on project switches
  useEffect(() => {
    const cap = dashboardProfile.capabilities;
    const canPortfolio = cap.hasCorporatePortfolioAccess || accessRecords.length > 1;
    const isCorp = isCommercialDeliveryModel(bundle?.project.project_delivery_model);
    const canCommercialDash = isCorp && (cap.canViewCommercial || cap.canViewFinancials);
    const canFinance =
      cap.canViewFinancials && (!cap.hideSubcontractPricing || cap.canApprovePayments || !isCorp);

    if (activeSection === 'portfolio' && !canPortfolio) {
      setActiveSection('overview');
    } else if (activeSection === 'commercial' && !canCommercialDash) {
      setActiveSection('overview');
    } else if (activeSection === 'quotations' && !cap.canViewCommercial) {
      setActiveSection('overview');
    } else if (activeSection === 'finance' && !canFinance) {
      setActiveSection('overview');
    }
  }, [activeSection, dashboardProfile.capabilities, accessRecords.length, bundle?.project.project_delivery_model]);

  const showSuccess = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 5500);
  }, []);

  const showError = useCallback((msg: string) => {
    setError(msg);
  }, []);

  const handleSelectProject = useCallback(
    async (projectId: string) => {
      if (!accessRecords.some((r) => r.project_id === projectId)) return;
      setUnauthorizedProjectBlocked(false);
      initializedHomeForProjectRef.current = null;
      setSelectedProjectId(projectId);
      navigate(`/client-portal/projects/${projectId}`, { replace: true });
    },
    [accessRecords, navigate]
  );

  const handleClientSignOut = useCallback(async () => {
    setAccessRecords([]);
    setClientAccount(null);
    setSelectedProjectId('');
    setBundle(null);
    setExtendedBundle(EMPTY_EXTENDED_BUNDLE);
    setPortfolioSummary(null);
    setEffectiveAuthority(null);
    await logout();
    navigate('/client-portal', { replace: true });
  }, [logout, navigate]);

  const handleBrandClick = useCallback(() => {
    const cap = dashboardProfile.capabilities;
    if (
      isCommercialDeliveryModel(bundle?.project.project_delivery_model) &&
      (cap.canViewCommercial || cap.canViewFinancials)
    ) {
      setActiveSection('commercial');
    } else {
      setActiveSection('overview');
    }
  }, [bundle?.project.project_delivery_model, dashboardProfile.capabilities]);

  const handleNavigateNotification = useCallback(
    (notification: AppNotification): boolean => {
      if (
        notification.project_id &&
        accessRecords.some((r) => r.project_id === notification.project_id)
      ) {
        setSelectedProjectId(notification.project_id);
      }
      const mod = notification.source_module;
      const cap = dashboardProfile.capabilities;
      if (mod === 'work_packages') setActiveSection('work_packages');
      else if (mod === 'quotations' && cap.canViewCommercial) setActiveSection('quotations');
      else if (
        mod === 'finance' ||
        notification.related_table === 'client_invoices' ||
        notification.related_table === 'client_payment_submissions'
      ) {
        setActiveSection(cap.canViewFinancials ? 'finance' : 'journey');
      } else if (notification.related_table === 'projects') {
        setActiveSection('journey');
      } else if (mod === 'specifications') setActiveSection('brief');
      else if (
        mod === 'client_portal' &&
        notification.related_table === 'evidence_client_releases'
      ) {
        setActiveSection('verified_evidence');
      } else if (
        (mod === 'requests_complaints' || mod === 'client_portal') &&
        notification.related_table === 'client_submitted_evidence'
      ) {
        setActiveSection('my_submissions');
      }
      else if (mod === 'technical_qc') setActiveSection('schedule');
      else if (mod === 'completions') setActiveSection('completions');
      else if (mod === 'variations') setActiveSection('variations');
      else if (mod === 'requests_complaints') setActiveSection('requests');
      else setActiveSection('overview');
      return true;
    },
    [accessRecords, dashboardProfile.capabilities]
  );

  const pendingVariationsCount = useMemo(
    () =>
      bundle
        ? bundle.variations.filter((v) => v.workflow_stage === 'awaiting_client_approval').length
        : 0,
    [bundle]
  );

  const openRequestsCount = useMemo(
    () =>
      bundle
        ? bundle.requestsComplaints.filter(
            (r) => r.status !== 'resolved' && r.status !== 'closed'
          ).length
        : 0,
    [bundle]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8f8f4] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#18b892]" />
        <p className="text-xs font-medium text-[#646b65]">
          Loading Davejoe Interiors Client &amp; Partner Portal...
        </p>
      </div>
    );
  }

  const commonCtx: PortalCommonContext | null = bundle
    ? {
        bundle,
        extended: extendedBundle,
        projects: authorizedProjects,
        accessList: accessRecords,
        activeAccess,
        dashboardProfile,
        effectiveAuthority,
        corporateSummary: portfolioSummary,
        clientAccount,
        actorName,
        actorEmail: user?.email || '',
        userId: user?.id || '',
        submittingAction: bundleLoading,
        onNavigate: setActiveSection,
        onSelectProject: handleSelectProject,
        onRefresh: refreshBundle,
        onSuccess: showSuccess,
        onError: showError,
      }
    : null;

  const renderSection = () => {
    if (!commonCtx) return null;
    switch (activeSection) {
      case 'commercial':
        return <PortalCommercialDashboardView ctx={commonCtx} />;
      case 'portfolio':
        return <PortalPortfolioView ctx={commonCtx} />;
      case 'journey':
        return <PortalJourneyView ctx={commonCtx} />;
      case 'work_packages':
        return <PortalWorkPackagesView ctx={commonCtx} />;
      case 'shared_items':
        return <PortalSharedItemsView ctx={commonCtx} />;
      case 'brief':
      case 'specifications':
      case 'prework':
        return <PortalBriefAndSelectionsView ctx={commonCtx} />;
      case 'schedule':
      case 'progress':
        return <PortalScheduleAndUpdatesView ctx={commonCtx} />;
      case 'verified_evidence':
        return <PortalVerifiedEvidenceView ctx={commonCtx} />;
      case 'media':
        return <PortalMediaGalleryView ctx={commonCtx} />;
      case 'quotations':
        return <PortalQuotationContractView ctx={commonCtx} />;
      case 'variations':
        return <PortalVariationsView ctx={commonCtx} />;
      case 'finance':
        return <PortalFinanceView ctx={commonCtx} />;
      case 'requests':
        return <PortalRequestsComplaintsView ctx={commonCtx} />;
      case 'report_concern':
        return <PortalReportConcernView ctx={commonCtx} />;
      case 'my_submissions':
        return <PortalMySubmissionsView ctx={commonCtx} />;
      case 'messages':
        return <PortalMessagesVisitsView ctx={commonCtx} />;
      case 'coordination':
        return <PortalCoordinationView ctx={commonCtx} />;
      case 'completions':
        return <PortalCompletionsHandoverView ctx={commonCtx} />;
      case 'care':
        return <PortalAftercareCareView ctx={commonCtx} />;
      case 'files':
        return <PortalFilesRecordsView ctx={commonCtx} />;
      case 'team':
        return <PortalTeamAuthorityView ctx={commonCtx} />;
      case 'overview':
      default:
        return <PortalProjectOverviewView ctx={commonCtx} />;
    }
  };

  return (
    <PortalShell
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      projects={authorizedProjects}
      selectedProjectId={selectedProjectId}
      selectedProject={bundle?.project || activeAccess?.project}
      onSelectProject={handleSelectProject}
      dashboardProfile={dashboardProfile}
      activeAccess={activeAccess}
      extended={extendedBundle}
      pendingVariationsCount={pendingVariationsCount}
      openRequestsCount={openRequestsCount}
      actorName={actorName}
      actorEmail={user?.email || ''}
      canAccessPortfolio={
        dashboardProfile.capabilities.hasCorporatePortfolioAccess || accessRecords.length > 1
      }
      onOpenProfileModal={() => setProfileModalOpen(true)}
      onSignOut={handleClientSignOut}
      onBrandClick={handleBrandClick}
      onNavigateNotification={handleNavigateNotification}
    >
      <div className="space-y-5">
        {error && (
          <div className="p-3.5 rounded-[12px] bg-[#fdf5f4] border border-[#e3c7c3] text-xs text-[#883e35] flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="font-semibold hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-[12px] bg-[#f1f8f4] border border-[#c8e0d2] text-xs text-[#22372a] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#18b892]" />
            <span>{notice}</span>
          </div>
        )}

        {unauthorizedProjectBlocked ? (
          <div className="bg-white rounded-[18px] border border-[#e3c7c3] p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#fdf5f4] text-[#883e35] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e]">
              Project Access Restricted
            </h2>
            <p className="text-xs sm:text-sm text-[#646b65] max-w-md mx-auto leading-relaxed">
              You are not authorized to view the requested project. Your Client Portal displays only projects explicitly assigned to your contact by Davejoe Interiors Management.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setUnauthorizedProjectBlocked(false);
                  navigate('/client-portal/dashboard', { replace: true });
                  if (accessRecords.length > 0) {
                    setSelectedProjectId(accessRecords[0].project_id);
                  }
                }}
                className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer"
              >
                Return to Authorized Projects
              </button>
            </div>
          </div>
        ) : accessRecords.length === 0 ? (
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] p-12 text-center space-y-3">
            <Building2 className="w-10 h-10 text-[#a0a79d] mx-auto" />
            <h2 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e]">
              No Projects Assigned Yet
            </h2>
            <p className="text-xs sm:text-sm text-[#646b65] max-w-md mx-auto">
              Your client account is active, but no active project workspace has been assigned yet. Contact your Davejoe Interiors representative to enable project access.
            </p>
          </div>
        ) : bundleLoading && !bundle ? (
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] p-12 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
            <p className="text-xs text-[#646b65]">Loading project workspace...</p>
          </div>
        ) : (
          renderSection()
        )}
      </div>

      {commonCtx && (
        <PortalAccountPreferencesModal
          open={profileModalOpen}
          onClose={() => setProfileModalOpen(false)}
          ctx={commonCtx}
        />
      )}
    </PortalShell>
  );
};
