import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import {
  DashboardService,
  DashboardData,
  EMPTY_DASHBOARD_DATA,
  ProjectItem,
  AttentionItem,
} from '../../services/dashboardService';

import { Sidebar, DashboardNavKey } from './Sidebar';
import { Header } from './Header';
import { DashboardOverview } from './DashboardOverview';
import { ModuleShell } from './ModuleShell';
import { ProjectsModule } from './ProjectsModule';
import { WorkforceModule } from './WorkforceModule';
import { WorkforceControlCentre } from './WorkforceControlCentre';
import { WorkforcePerformanceModule } from './WorkforcePerformanceModule';
import { AttendanceModule } from './AttendanceModule';
import { DailyAttendanceWidget } from '../attendance/DailyAttendanceWidget';
import { ProductivityModule } from './ProductivityModule';
import { OvertimeModule } from './OvertimeModule';
import { ConductModule } from './ConductModule';
import { MaterialsLandingModule } from './MaterialsLandingModule';
import { MaterialsDirectoryModule } from './MaterialsDirectoryModule';
import { MaterialRequestsModule } from './MaterialRequestsModule';
import { MaterialRequestControlCentre } from './MaterialRequestControlCentre';
import { ProcurementModule } from './ProcurementModule';
import { PurchaseOrderControlCentre } from './PurchaseOrderControlCentre';
import { DeliveriesModule } from './DeliveriesModule';
import { DeliveryControlCentre } from './DeliveryControlCentre';
import { StockModule } from './StockModule';
import { LossesReturnsModule } from './LossesReturnsModule';
import { ReconciliationModule } from './ReconciliationModule';
import { FinancialControlModule } from './FinancialControlModule';
import { ReportsModule } from './ReportsModule';
import { MaterialsSubmoduleFoundation } from './MaterialsSubmoduleFoundation';
import {
  FileText,
  ShoppingCart,
  Truck,
  Boxes,
  RotateCcw,
  Scale,
} from 'lucide-react';
import { ProjectControlCentre } from './ProjectControlCentre';
import { GlobalSearchModal } from './GlobalSearchModal';
import { supabase } from '../../lib/supabase';
import { UserManagementView } from '../admin/UserManagementView';
import { RolesPermissionsView } from '../admin/RolesPermissionsView';
import { SystemSettingsView } from '../admin/SystemSettingsView';
import { ProjectMaterialRemnantsModule } from '../remnants/ProjectMaterialRemnantsModule';
import { ToolsEquipmentModule } from '../tools/ToolsEquipmentModule';
import { TaskInstructionsPanel } from '../tasks/TaskInstructionsPanel';
import { ProjectPlanningModule } from '../planning/ProjectPlanningModule';
import { ServiceRequestsModule } from '../admin/ServiceRequestsModule';
import { UnifiedInventoryModule } from '../inventory/UnifiedInventoryModule';
import { WorkforceDirectoryModule } from '../workforce/WorkforceDirectoryModule';
import { VendorsPartnersModule } from '../vendors/VendorsPartnersModule';
import { ClientPortalOperationsModule } from '../client-portal/ClientPortalOperationsModule';
import { ClientPartnersManagementModule } from '../client-portal/ClientPartnersManagementModule';
import { WorkPackagesWorkspaceModule } from '../client-portal/WorkPackagesWorkspaceModule';
import { EvidenceRegisterModule } from '../evidence/EvidenceRegisterModule';
import { QcVerificationQueueModule } from '../evidence/QcVerificationQueueModule';
import { ClientReleaseQueueModule } from '../evidence/ClientReleaseQueueModule';
import { ClientSubmissionsReviewModule } from '../evidence/ClientSubmissionsReviewModule';
import { AppNotification } from '../../services/notificationService';
import { AccessDenied } from '../AccessDenied';
import { getManagementBasePath } from '../../lib/routeUtils';
import { RehabFactoryQcModule } from '../rehab/qc/RehabFactoryQcModule';
import { CommunicationCentreModule } from '../chat/CommunicationCentreModule';
import { EstimationModule } from '../estimation/EstimationModule';

interface CeoDashboardProps {
  initialModule?: DashboardNavKey;
}

export const CeoDashboard: React.FC<CeoDashboardProps> = ({ initialModule = 'overview' }) => {
  const { user, profile, currentRoleKey, logout, hasAnyPermission, hasCompanyAccess } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const basePath = getManagementBasePath(location.pathname);

  const canAccessRehabQc =
    hasCompanyAccess('rehab_global') &&
    hasAnyPermission(['rehab.qc.inspect', 'rehab.qc.release']);
  const canAccessEstimation =
    hasCompanyAccess('davejoe_interiors') && hasAnyPermission(['estimation.view']);

  const normalizeWorkspacePath = (pathname: string): string => {
    if (pathname === '/executive') return '/management';
    if (pathname.startsWith('/executive/')) {
      return `/management${pathname.slice('/executive'.length)}`;
    }
    return pathname;
  };

  const canAccessWorkforceDirectory = hasAnyPermission([
    'View Workforce',
    'workforce.view',
    'Create Workforce',
    'workforce.create',
    'Update Workforce',
    'workforce.update',
    'Assign Workforce',
    'workforce.assign',
  ]);

  const canAccessVendorsPartners = hasAnyPermission([
    'View Vendors',
    'vendors.view',
    'Create Vendors',
    'vendors.create',
    'Update Vendors',
    'vendors.update',
  ]);
  const { projectId, workforceId, requestId, purchaseOrderId, deliveryId } = useParams<{
    projectId?: string;
    workforceId?: string;
    requestId?: string;
    purchaseOrderId?: string;
    deliveryId?: string;
  }>();

  const isIndividualWorker = Boolean(
    workforceId &&
      !['performance', 'attendance', 'productivity', 'overtime', 'conduct'].includes(workforceId)
  );

  const getModuleFromPath = (): DashboardNavKey => {
    const normalizedPath = normalizeWorkspacePath(location.pathname);
    if (
      normalizedPath === '/management/communication-centre' ||
      normalizedPath.startsWith('/management/communication-centre/')
    ) {
      return 'communication-centre';
    }
    if (
      normalizedPath === '/management/client-partners' ||
      normalizedPath.startsWith('/management/client-partners/')
    ) {
      return 'client-partners';
    }
    if (
      normalizedPath === '/management/client-portal' ||
      normalizedPath.startsWith('/management/client-portal/') ||
      normalizedPath === '/management/clients' ||
      normalizedPath.startsWith('/management/clients/')
    ) {
      return 'client-portal';
    }
    if (normalizedPath === '/management/estimation' || normalizedPath.startsWith('/management/estimation/')) {
      return 'estimation';
    }
    if (normalizedPath === '/management/service-requests' || normalizedPath.startsWith('/management/service-requests/')) {
      return 'service-requests';
    }
    if (normalizedPath === '/management/inventory' || normalizedPath.startsWith('/management/inventory/')) {
      return 'inventory';
    }
    if (normalizedPath === '/management/planning' || normalizedPath.startsWith('/management/planning/')) {
      return 'planning';
    }
    if (normalizedPath === '/management/client-release' || normalizedPath.startsWith('/management/client-release/')) {
      return 'client-release';
    }
    if (normalizedPath === '/management/client-submissions' || normalizedPath.startsWith('/management/client-submissions/')) {
      return 'client-submissions';
    }
    if (normalizedPath === '/management/evidence-register' || normalizedPath.startsWith('/management/evidence-register/')) {
      return 'evidence-register';
    }
    if (normalizedPath === '/management/qc-verification' || normalizedPath.startsWith('/management/qc-verification/')) {
      return 'qc-verification';
    }
    if (normalizedPath === '/management/rehab-qc' || normalizedPath.startsWith('/management/rehab-qc/')) {
      return 'rehab-qc';
    }
    if (normalizedPath === '/management/work-packages' || normalizedPath.startsWith('/management/work-packages/')) {
      return 'work-packages';
    }
    if (normalizedPath === '/management/projects' || normalizedPath.startsWith('/management/projects/')) {
      return 'all-projects';
    }
    if (
      normalizedPath === '/management/workforce-directory' ||
      normalizedPath.startsWith('/management/workforce-directory/')
    ) {
      return 'workforce-directory';
    }
    if (
      normalizedPath === '/management/vendors-partners' ||
      normalizedPath.startsWith('/management/vendors-partners/')
    ) {
      return 'vendors-partners';
    }
    // Workforce routes
    if (
      normalizedPath === '/management/workforce/performance' ||
      normalizedPath === '/management/staff/performance'
    ) {
      return 'workforce-performance';
    }
    if (
      normalizedPath === '/management/workforce/attendance' ||
      normalizedPath === '/management/staff/attendance' ||
      normalizedPath === '/management/attendance'
    ) {
      return 'attendance';
    }
    if (
      normalizedPath === '/management/workforce/productivity' ||
      normalizedPath === '/management/staff/productivity'
    ) {
      return 'productivity';
    }
    if (
      normalizedPath === '/management/workforce/overtime' ||
      normalizedPath === '/management/staff/overtime'
    ) {
      return 'overtime';
    }
    if (
      normalizedPath === '/management/workforce/conduct' ||
      normalizedPath === '/management/staff/conduct'
    ) {
      return 'conduct';
    }
    if (
      normalizedPath === '/management/workforce' ||
      normalizedPath.startsWith('/management/workforce/') ||
      normalizedPath === '/management/staff' ||
      normalizedPath.startsWith('/management/staff/')
    ) {
      return 'workforce';
    }
    // Materials routes
    if (normalizedPath === '/management/materials/directory') {
      return 'materials-directory';
    }
    if (normalizedPath === '/management/materials/requests' || normalizedPath.startsWith('/management/materials/requests/')) {
      return 'material-requests';
    }
    if (normalizedPath === '/management/materials/procurement' || normalizedPath.startsWith('/management/materials/procurement/')) {
      return 'procurement';
    }
    if (normalizedPath === '/management/materials/deliveries' || normalizedPath.startsWith('/management/materials/deliveries/')) {
      return 'deliveries';
    }
    if (normalizedPath === '/management/materials/stock') {
      return 'stock';
    }
    if (normalizedPath === '/management/materials/losses-returns') {
      return 'losses-returns';
    }
    if (normalizedPath === '/management/materials/reconciliation') {
      return 'reconciliation';
    }
    if (normalizedPath === '/management/materials' || normalizedPath.startsWith('/management/materials/')) {
      return 'materials';
    }
    // Financial Control routes
    if (normalizedPath === '/management/financial-control/budget') {
      return 'budget-vs-actual';
    }
    if (normalizedPath === '/management/financial-control/procurement') {
      return 'procurement-costs';
    }
    if (
      normalizedPath === '/management/financial-control' ||
      normalizedPath === '/management/financial-control/projects' ||
      normalizedPath.startsWith('/management/financial-control/')
    ) {
      return 'project-costs';
    }
    // Reports routes
    if (normalizedPath === '/management/reports/projects') {
      return 'project-reports';
    }
    if (normalizedPath === '/management/reports/workforce') {
      return 'workforce-reports';
    }
    if (normalizedPath === '/management/reports/materials') {
      return 'material-reports';
    }
    if (
      normalizedPath === '/management/reports' ||
      normalizedPath === '/management/reports/management' ||
      normalizedPath.startsWith('/management/reports/')
    ) {
      return 'management-reports';
    }
    // Executive Governance & Administration routes
    if (normalizedPath === '/management/users') {
      return 'users';
    }
    if (
      normalizedPath === '/management/roles' ||
      normalizedPath === '/management/roles-permissions'
    ) {
      return 'roles-permissions';
    }
    if (normalizedPath === '/management/settings') {
      return 'settings';
    }
    if (normalizedPath === '/management/tasks') {
      return 'tasks';
    }
    if (normalizedPath === '/management/remnants') {
      return 'remnants';
    }
    if (normalizedPath === '/management/tools') {
      return 'tools';
    }
    return initialModule;
  };

  const [currentModule, setCurrentModule] = useState<DashboardNavKey>(getModuleFromPath);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  // Lock body scroll on mobile when drawer is open
  useEffect(() => {
    if (mobileSidebarOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileSidebarOpen]);

  const [data, setData] = useState<DashboardData>(EMPTY_DASHBOARD_DATA);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Sync route on location change (works seamlessly across both /management/* and /executive/*)
  useEffect(() => {
    const normalizedPath = normalizeWorkspacePath(location.pathname);
    if (
      normalizedPath === '/management/communication-centre' ||
      normalizedPath.startsWith('/management/communication-centre/')
    ) {
      setCurrentModule('communication-centre');
    } else if (
      normalizedPath === '/management/client-partners' ||
      normalizedPath.startsWith('/management/client-partners/')
    ) {
      setCurrentModule('client-partners');
    } else if (
      normalizedPath === '/management/client-portal' ||
      normalizedPath.startsWith('/management/client-portal/') ||
      normalizedPath === '/management/clients' ||
      normalizedPath.startsWith('/management/clients/')
    ) {
      setCurrentModule('client-portal');
    } else if (normalizedPath === '/management/estimation' || normalizedPath.startsWith('/management/estimation/')) {
      setCurrentModule('estimation');
    } else if (normalizedPath === '/management/service-requests' || normalizedPath.startsWith('/management/service-requests/')) {
      setCurrentModule('service-requests');
    } else if (normalizedPath === '/management/inventory' || normalizedPath.startsWith('/management/inventory/')) {
      setCurrentModule('inventory');
    } else if (normalizedPath === '/management/client-release' || normalizedPath.startsWith('/management/client-release/')) {
      setCurrentModule('client-release');
    } else if (normalizedPath === '/management/client-submissions' || normalizedPath.startsWith('/management/client-submissions/')) {
      setCurrentModule('client-submissions');
    } else if (normalizedPath === '/management/evidence-register' || normalizedPath.startsWith('/management/evidence-register/')) {
      setCurrentModule('evidence-register');
    } else if (normalizedPath === '/management/qc-verification' || normalizedPath.startsWith('/management/qc-verification/')) {
      setCurrentModule('qc-verification');
    } else if (normalizedPath === '/management/rehab-qc' || normalizedPath.startsWith('/management/rehab-qc/')) {
      setCurrentModule('rehab-qc');
    } else if (normalizedPath === '/management/planning' || normalizedPath.startsWith('/management/planning/')) {
      setCurrentModule('planning');
    } else if (normalizedPath === '/management/work-packages' || normalizedPath.startsWith('/management/work-packages/')) {
      setCurrentModule('work-packages');
    } else if (normalizedPath === '/management/projects' || normalizedPath.startsWith('/management/projects/')) {
      setCurrentModule('all-projects');
    } else if (
      normalizedPath === '/management/workforce-directory' ||
      normalizedPath.startsWith('/management/workforce-directory/')
    ) {
      setCurrentModule('workforce-directory');
    } else if (
      normalizedPath === '/management/vendors-partners' ||
      normalizedPath.startsWith('/management/vendors-partners/')
    ) {
      setCurrentModule('vendors-partners');
    } else if (
      normalizedPath === '/management/workforce/performance' ||
      normalizedPath === '/management/staff/performance'
    ) {
      setCurrentModule('workforce-performance');
    } else if (
      normalizedPath === '/management/workforce/attendance' ||
      normalizedPath === '/management/staff/attendance' ||
      normalizedPath === '/management/attendance'
    ) {
      setCurrentModule('attendance');
    } else if (
      normalizedPath === '/management/workforce/productivity' ||
      normalizedPath === '/management/staff/productivity'
    ) {
      setCurrentModule('productivity');
    } else if (
      normalizedPath === '/management/workforce/overtime' ||
      normalizedPath === '/management/staff/overtime'
    ) {
      setCurrentModule('overtime');
    } else if (
      normalizedPath === '/management/workforce/conduct' ||
      normalizedPath === '/management/staff/conduct'
    ) {
      setCurrentModule('conduct');
    } else if (
      normalizedPath === '/management/workforce' ||
      normalizedPath.startsWith('/management/workforce/') ||
      normalizedPath === '/management/staff' ||
      normalizedPath.startsWith('/management/staff/')
    ) {
      setCurrentModule('workforce');
    } else if (normalizedPath === '/management/materials/directory') {
      setCurrentModule('materials-directory');
    } else if (normalizedPath === '/management/materials/requests' || normalizedPath.startsWith('/management/materials/requests/')) {
      setCurrentModule('material-requests');
    } else if (normalizedPath === '/management/materials/procurement' || normalizedPath.startsWith('/management/materials/procurement/')) {
      setCurrentModule('procurement');
    } else if (normalizedPath === '/management/materials/deliveries' || normalizedPath.startsWith('/management/materials/deliveries/')) {
      setCurrentModule('deliveries');
    } else if (normalizedPath === '/management/materials/stock') {
      setCurrentModule('stock');
    } else if (normalizedPath === '/management/materials/losses-returns') {
      setCurrentModule('losses-returns');
    } else if (normalizedPath === '/management/materials/reconciliation') {
      setCurrentModule('reconciliation');
    } else if (normalizedPath === '/management/materials' || normalizedPath.startsWith('/management/materials/')) {
      setCurrentModule('materials');
    } else if (normalizedPath === '/management/financial-control/budget') {
      setCurrentModule('budget-vs-actual');
    } else if (normalizedPath === '/management/financial-control/procurement') {
      setCurrentModule('procurement-costs');
    } else if (
      normalizedPath === '/management/financial-control' ||
      normalizedPath === '/management/financial-control/projects' ||
      normalizedPath.startsWith('/management/financial-control/')
    ) {
      setCurrentModule('project-costs');
    } else if (normalizedPath === '/management/reports/projects') {
      setCurrentModule('project-reports');
    } else if (normalizedPath === '/management/reports/workforce') {
      setCurrentModule('workforce-reports');
    } else if (normalizedPath === '/management/reports/materials') {
      setCurrentModule('material-reports');
    } else if (
      normalizedPath === '/management/reports' ||
      normalizedPath === '/management/reports/management' ||
      normalizedPath.startsWith('/management/reports/')
    ) {
      setCurrentModule('management-reports');
    } else if (normalizedPath === '/management/users') {
      setCurrentModule('users');
    } else if (
      normalizedPath === '/management/roles' ||
      normalizedPath === '/management/roles-permissions'
    ) {
      setCurrentModule('roles-permissions');
    } else if (normalizedPath === '/management/settings') {
      setCurrentModule('settings');
    } else if (normalizedPath === '/management/tasks') {
      setCurrentModule('tasks');
    } else if (normalizedPath === '/management/remnants') {
      setCurrentModule('remnants');
    } else if (normalizedPath === '/management/tools') {
      setCurrentModule('tools');
    } else if (normalizedPath === '/management' || normalizedPath === '/management/') {
      setCurrentModule(initialModule || 'overview');
    }
  }, [location.pathname, initialModule]);

  // Synchronize when initialModule prop changes
  useEffect(() => {
    if (initialModule && initialModule !== 'overview') {
      setCurrentModule(initialModule);
    }
  }, [initialModule]);

  const handleSelectModule = (mod: DashboardNavKey) => {
    setCurrentModule(mod);
    const routeByModule: Partial<Record<DashboardNavKey, string>> = {
      'communication-centre': `${basePath}/communication-centre`,
      crm: '/crm',
      'client-partners': `${basePath}/client-partners`,
      'client-portal': `${basePath}/client-portal`,
      'service-requests': `${basePath}/service-requests`,
      inventory: `${basePath}/inventory`,
      planning: `${basePath}/planning`,
      estimation: `${basePath}/estimation`,
      'client-release': `${basePath}/client-release`,
      'client-submissions': `${basePath}/client-submissions`,
      'evidence-register': `${basePath}/evidence-register`,
      'qc-verification': `${basePath}/qc-verification`,
      'rehab-qc': `${basePath}/rehab-qc`,
      'work-packages': `${basePath}/work-packages`,
      'all-projects': `${basePath}/projects`,
      workforce: `${basePath}/workforce`,
      'workforce-directory': `${basePath}/workforce-directory`,
      'vendors-partners': `${basePath}/vendors-partners`,
      'workforce-performance': `${basePath}/workforce/performance`,
      attendance: `${basePath}/workforce/attendance`,
      productivity: `${basePath}/workforce/productivity`,
      overtime: `${basePath}/workforce/overtime`,
      conduct: `${basePath}/workforce/conduct`,
      materials: `${basePath}/materials`,
      'materials-directory': `${basePath}/materials/directory`,
      'material-requests': `${basePath}/materials/requests`,
      procurement: `${basePath}/materials/procurement`,
      deliveries: `${basePath}/materials/deliveries`,
      stock: `${basePath}/materials/stock`,
      'losses-returns': `${basePath}/materials/losses-returns`,
      reconciliation: `${basePath}/materials/reconciliation`,
      'project-costs': `${basePath}/financial-control/projects`,
      'budget-vs-actual': `${basePath}/financial-control/budget`,
      'procurement-costs': `${basePath}/financial-control/procurement`,
      'management-reports': `${basePath}/reports/management`,
      'project-reports': `${basePath}/reports/projects`,
      'workforce-reports': `${basePath}/reports/workforce`,
      'material-reports': `${basePath}/reports/materials`,
      users: `${basePath}/users`,
      'roles-permissions': `${basePath}/roles-permissions`,
      settings: `${basePath}/settings`,
      tasks: `${basePath}/tasks`,
      remnants: `${basePath}/remnants`,
      tools: `${basePath}/tools`,
      overview: basePath,
    };

    const targetRoute = routeByModule[mod];
    if (targetRoute && location.pathname !== targetRoute) {
      navigate(targetRoute);
    }
  };

  // Roles list for UserManagementView & RolesPermissionsView
  const [rolesList, setRolesList] = useState<any[]>([]);

  const fetchRolesList = React.useCallback(async () => {
    try {
      const { data } = await supabase.from('roles').select('*').order('name', { ascending: true });
      setRolesList(data || []);
    } catch (err) {
      console.warn('[CeoDashboard] Error loading roles:', err);
    }
  }, []);

  useEffect(() => {
    fetchRolesList();
  }, [fetchRolesList]);

  // Overlays
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);

  // Load real database data only
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      setIsLoading(true);
      try {
        const result = await DashboardService.getDashboardData();
        if (isMounted) {
          setData(result);
        }
      } catch (err) {
        console.warn('[CeoDashboard] Error loading live database values:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
    }
  };

  const handleNavigateNotification = (notification: AppNotification): boolean => {
    const mod = notification.source_module;
    if (mod === 'work_packages') {
      const target = notification.project_id
        ? `${basePath}/work-packages?projectId=${notification.project_id}`
        : `${basePath}/work-packages`;
      setCurrentModule('work-packages');
      navigate(target);
      return true;
    }
    if (mod === 'approvals') {
      handleSelectModule('approvals');
      return true;
    }
    if (mod === 'tasks') {
      handleSelectModule('tasks');
      return true;
    }
    if (mod === 'technical_qc' && notification.related_table === 'project_evidence') {
      handleSelectModule('qc-verification');
      return true;
    }
    if (mod === 'technical_qc') {
      handleSelectModule('inspections');
      return true;
    }
    if (mod === 'overtime' || mod === 'workforce') {
      handleSelectModule('overtime');
      return true;
    }
    if (mod === 'procurement' || mod === 'materials') {
      handleSelectModule('material-requests');
      return true;
    }
    if (
      notification.related_table === 'client_invoices' ||
      notification.related_table === 'client_payment_submissions'
    ) {
      handleSelectModule('client-portal');
      return true;
    }
    if (mod === 'finance') {
      handleSelectModule('project-costs');
      return true;
    }
    if (
      mod === 'client_portal' &&
      notification.related_table === 'evidence_verification_records'
    ) {
      handleSelectModule('client-release');
      return true;
    }
    if (
      mod === 'requests_complaints' &&
      notification.related_table === 'client_submitted_evidence'
    ) {
      handleSelectModule('client-submissions');
      return true;
    }
    if (
      mod === 'client_portal' ||
      mod === 'variations' ||
      mod === 'requests_complaints' ||
      mod === 'quotations' ||
      mod === 'specifications' ||
      mod === 'completions'
    ) {
      handleSelectModule('client-portal');
      return true;
    }
    if (notification.project_id) {
      navigate(`${basePath}/projects/${notification.project_id}`);
      return true;
    }
    return false;
  };

  const userName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Executive User';

  const isExecutiveDirector = currentRoleKey === 'executive_director';
  const userRole = isExecutiveDirector
    ? 'Executive Director — Business Operations & Strategy'
    : 'Management / CEO';
  const userEmail = user?.email || profile?.email || '';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F8FAFB] text-slate-900 font-sans select-auto">
      {/* 1. Desktop Left Vertical Collapsible Sidebar */}
      <div className="hidden md:flex h-full shrink-0">
        <Sidebar
          currentModule={currentModule}
          onSelectModule={handleSelectModule}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          onLogout={handleLogout}
          userName={userName}
          userRole={userRole}
        />
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative flex-1 flex flex-col max-w-xs w-full bg-white z-50 animate-in slide-in-from-left duration-200">
            <Sidebar
              currentModule={currentModule}
              onSelectModule={(mod) => {
                handleSelectModule(mod);
                setMobileSidebarOpen(false);
              }}
              collapsed={false}
              onToggleCollapse={() => setMobileSidebarOpen(false)}
              onLogout={handleLogout}
              userName={userName}
              userRole={userRole}
              onCloseMobile={() => setMobileSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      {/* 2. Main Content Canvas */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Top Header */}
        <Header
          onOpenSearch={() => setSearchOpen(true)}
          onSelectModule={handleSelectModule}
          onNavigateNotification={handleNavigateNotification}
          onLogout={handleLogout}
          onToggleMobileSidebar={() => setMobileSidebarOpen(true)}
          userName={userName}
          userRole={userRole}
        />

        {/* Scrollable Main Workspace */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          {currentModule !== 'attendance' && (
            <div className="max-w-7xl mx-auto mb-5">
              <DailyAttendanceWidget />
            </div>
          )}
          {isLoading ? (
            /* Subtle clean skeleton loader during initial database fetch */
            <div className="space-y-6 animate-pulse max-w-7xl mx-auto">
              <div className="h-20 bg-white rounded-xl border border-slate-200/80 p-6" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-28 bg-white rounded-xl border border-slate-200/80 p-4" />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 h-80 bg-white rounded-xl border border-slate-200/80" />
                <div className="lg:col-span-5 h-80 bg-white rounded-xl border border-slate-200/80" />
              </div>
            </div>
          ) : (
            <div className="max-w-7xl mx-auto">
              {projectId ? (
                <ProjectControlCentre
                  projectId={projectId}
                  onBackToProjects={() => navigate(`${basePath}/projects`)}
                />
              ) : isIndividualWorker && workforceId ? (
                <WorkforceControlCentre
                  workforceId={workforceId}
                  onBackToWorkforce={() => navigate(`${basePath}/workforce`)}
                />
              ) : currentModule === 'overview' ? (
                <DashboardOverview
                  onSelectModule={handleSelectModule}
                  userName={userName}
                  userRole={userRole}
                />
              ) : currentModule === 'communication-centre' ? (
                <CommunicationCentreModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'work-packages' ? (
                <WorkPackagesWorkspaceModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'client-partners' ? (
                <ClientPartnersManagementModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'client-portal' ? (
                <ClientPortalOperationsModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'evidence-register' ? (
                <EvidenceRegisterModule />
              ) : currentModule === 'qc-verification' ? (
                <QcVerificationQueueModule />
              ) : currentModule === 'rehab-qc' ? (
                canAccessRehabQc ? (
                  <RehabFactoryQcModule />
                ) : (
                  <AccessDenied
                    isModuleRestricted
                    title="Rehab Factory QC Access Restricted"
                    message="You require rehab_global company access and Rehab QC inspection or release permissions to open the Factory QC queue."
                    onBack={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'client-release' ? (
                <ClientReleaseQueueModule />
              ) : currentModule === 'client-submissions' ? (
                <ClientSubmissionsReviewModule />
              ) : currentModule === 'estimation' ? (
                canAccessEstimation ? (
                  <EstimationModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                ) : (
                  <AccessDenied
                    isModuleRestricted
                    title="Estimation Access Restricted"
                    message="You need active Davejoe company access and the estimation.view permission to use the Estimation & Technical Standards workspace."
                    onBack={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'service-requests' ? (
                <ServiceRequestsModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'inventory' ? (
                <UnifiedInventoryModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'planning' ? (
                <ProjectPlanningModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'all-projects' ? (
                <ProjectsModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'workforce' ? (
                <WorkforceModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'workforce-directory' ? (
                canAccessWorkforceDirectory ? (
                  <WorkforceDirectoryModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                ) : (
                  <AccessDenied
                    isModuleRestricted
                    title="Workforce Directory Access Restricted"
                    message="You do not hold the required database permission (View Workforce) to access the Contract Workforce Directory."
                    onBack={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'vendors-partners' ? (
                canAccessVendorsPartners ? (
                  <VendorsPartnersModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                ) : (
                  <AccessDenied
                    isModuleRestricted
                    title="Vendors & Partners Access Restricted"
                    message="You do not hold the required database permission (View Vendors) to access the Vendors & Partners Directory."
                    onBack={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'workforce-performance' ? (
                <WorkforcePerformanceModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'attendance' ? (
                <AttendanceModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'productivity' ? (
                <ProductivityModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'overtime' ? (
                <OvertimeModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'conduct' ? (
                <ConductModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'materials' ? (
                <MaterialsLandingModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                  onSelectSection={handleSelectModule}
                />
              ) : currentModule === 'materials-directory' ? (
                <MaterialsDirectoryModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'material-requests' ? (
                requestId ? (
                  <MaterialRequestControlCentre
                    requestId={requestId}
                    onBack={() => {
                      navigate(`${basePath}/materials/requests`);
                      handleSelectModule('material-requests');
                    }}
                  />
                ) : (
                  <MaterialRequestsModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'procurement' ? (
                purchaseOrderId ? (
                  <PurchaseOrderControlCentre
                    purchaseOrderId={purchaseOrderId}
                    onBack={() => {
                      navigate(`${basePath}/materials/procurement`);
                      handleSelectModule('procurement');
                    }}
                  />
                ) : (
                  <ProcurementModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'deliveries' ? (
                deliveryId ? (
                  <DeliveryControlCentre
                    deliveryId={deliveryId}
                    onBack={() => {
                      navigate(`${basePath}/materials/deliveries`);
                      handleSelectModule('deliveries');
                    }}
                  />
                ) : (
                  <DeliveriesModule
                    onBackToDashboard={() => handleSelectModule('overview')}
                  />
                )
              ) : currentModule === 'stock' ? (
                <StockModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'losses-returns' ? (
                <LossesReturnsModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'reconciliation' ? (
                <ReconciliationModule
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'project-costs' ? (
                <FinancialControlModule
                  initialTab="projects"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'budget-vs-actual' ? (
                <FinancialControlModule
                  initialTab="budget_vs_actual"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'procurement-costs' ? (
                <FinancialControlModule
                  initialTab="procurement"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'management-reports' ? (
                <ReportsModule
                  initialCategory="management"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'project-reports' ? (
                <ReportsModule
                  initialCategory="projects"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'workforce-reports' ? (
                <ReportsModule
                  initialCategory="workforce"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'material-reports' ? (
                <ReportsModule
                  initialCategory="materials"
                  onBackToDashboard={() => handleSelectModule('overview')}
                />
              ) : currentModule === 'users' ? (
                <UserManagementView
                  allRoles={rolesList}
                  onStatsRefresh={fetchRolesList}
                />
              ) : currentModule === 'roles-permissions' ? (
                <RolesPermissionsView
                  initialRoles={rolesList}
                  onStatsRefresh={fetchRolesList}
                />
              ) : currentModule === 'tasks' ? (
                <TaskInstructionsPanel />
              ) : currentModule === 'remnants' ? (
                <ProjectMaterialRemnantsModule />
              ) : currentModule === 'tools' ? (
                <ToolsEquipmentModule />
              ) : currentModule === 'settings' ? (
                <SystemSettingsView />
              ) : (
                <ModuleShell
                  moduleKey={currentModule}
                  onBackToOverview={() => handleSelectModule('overview')}
                  dashboardData={data}
                  userEmail={userEmail}
                  userName={userName}
                  userRole={userRole}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* 3. Global Interactive Modals & Drawers */}
      <GlobalSearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        projects={data.projects}
        onSelectProject={(proj: ProjectItem) => {
          setSelectedProject(proj);
          navigate(`${basePath}/projects/${proj.id}`);
        }}
        onSelectModule={handleSelectModule}
      />
    </div>
  );
};

export default CeoDashboard;
