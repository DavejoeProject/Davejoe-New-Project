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

interface CeoDashboardProps {
  initialModule?: DashboardNavKey;
}

export const CeoDashboard: React.FC<CeoDashboardProps> = ({ initialModule = 'overview' }) => {
  const { user, profile, logout, hasAnyPermission } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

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
    if (
      location.pathname === '/management/client-portal' ||
      location.pathname.startsWith('/management/client-portal/') ||
      location.pathname === '/management/clients' ||
      location.pathname.startsWith('/management/clients/')
    ) {
      return 'client-portal';
    }
    if (location.pathname === '/management/service-requests' || location.pathname.startsWith('/management/service-requests/')) {
      return 'service-requests';
    }
    if (location.pathname === '/management/inventory' || location.pathname.startsWith('/management/inventory/')) {
      return 'inventory';
    }
    if (location.pathname === '/management/planning' || location.pathname.startsWith('/management/planning/')) {
      return 'planning';
    }
    if (location.pathname === '/management/client-release' || location.pathname.startsWith('/management/client-release/')) {
      return 'client-release';
    }
    if (location.pathname === '/management/client-submissions' || location.pathname.startsWith('/management/client-submissions/')) {
      return 'client-submissions';
    }
    if (location.pathname === '/management/evidence-register' || location.pathname.startsWith('/management/evidence-register/')) {
      return 'evidence-register';
    }
    if (location.pathname === '/management/qc-verification' || location.pathname.startsWith('/management/qc-verification/')) {
      return 'qc-verification';
    }
    if (location.pathname === '/management/work-packages' || location.pathname.startsWith('/management/work-packages/')) {
      return 'work-packages';
    }
    if (location.pathname === '/management/projects' || location.pathname.startsWith('/management/projects/')) {
      return 'all-projects';
    }
    if (
      location.pathname === '/management/workforce-directory' ||
      location.pathname.startsWith('/management/workforce-directory/')
    ) {
      return 'workforce-directory';
    }
    if (
      location.pathname === '/management/vendors-partners' ||
      location.pathname.startsWith('/management/vendors-partners/')
    ) {
      return 'vendors-partners';
    }
    // Workforce routes
    if (location.pathname === '/management/workforce/performance') {
      return 'workforce-performance';
    }
    if (location.pathname === '/management/workforce/attendance') {
      return 'attendance';
    }
    if (location.pathname === '/management/workforce/productivity') {
      return 'productivity';
    }
    if (location.pathname === '/management/workforce/overtime') {
      return 'overtime';
    }
    if (location.pathname === '/management/workforce/conduct') {
      return 'conduct';
    }
    if (location.pathname === '/management/workforce' || location.pathname.startsWith('/management/workforce/')) {
      return 'workforce';
    }
    // Materials routes
    if (location.pathname === '/management/materials/directory') {
      return 'materials-directory';
    }
    if (location.pathname === '/management/materials/requests' || location.pathname.startsWith('/management/materials/requests/')) {
      return 'material-requests';
    }
    if (location.pathname === '/management/materials/procurement' || location.pathname.startsWith('/management/materials/procurement/')) {
      return 'procurement';
    }
    if (location.pathname === '/management/materials/deliveries' || location.pathname.startsWith('/management/materials/deliveries/')) {
      return 'deliveries';
    }
    if (location.pathname === '/management/materials/stock') {
      return 'stock';
    }
    if (location.pathname === '/management/materials/losses-returns') {
      return 'losses-returns';
    }
    if (location.pathname === '/management/materials/reconciliation') {
      return 'reconciliation';
    }
    if (location.pathname === '/management/materials' || location.pathname.startsWith('/management/materials/')) {
      return 'materials';
    }
    // Financial Control routes
    if (location.pathname === '/management/financial-control/budget') {
      return 'budget-vs-actual';
    }
    if (location.pathname === '/management/financial-control/procurement') {
      return 'procurement-costs';
    }
    if (
      location.pathname === '/management/financial-control' ||
      location.pathname === '/management/financial-control/projects' ||
      location.pathname.startsWith('/management/financial-control/')
    ) {
      return 'project-costs';
    }
    // Reports routes
    if (location.pathname === '/management/reports/projects') {
      return 'project-reports';
    }
    if (location.pathname === '/management/reports/workforce') {
      return 'workforce-reports';
    }
    if (location.pathname === '/management/reports/materials') {
      return 'material-reports';
    }
    if (
      location.pathname === '/management/reports' ||
      location.pathname === '/management/reports/management' ||
      location.pathname.startsWith('/management/reports/')
    ) {
      return 'management-reports';
    }
    // Executive Governance & Administration routes
    if (location.pathname === '/management/users') {
      return 'users';
    }
    if (
      location.pathname === '/management/roles' ||
      location.pathname === '/management/roles-permissions'
    ) {
      return 'roles-permissions';
    }
    if (location.pathname === '/management/settings') {
      return 'settings';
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

  // Sync route on location change
  useEffect(() => {
    if (
      location.pathname === '/management/client-partners' ||
      location.pathname.startsWith('/management/client-partners/')
    ) {
      setCurrentModule('client-partners');
    } else if (
      location.pathname === '/management/client-portal' ||
      location.pathname.startsWith('/management/client-portal/') ||
      location.pathname === '/management/clients' ||
      location.pathname.startsWith('/management/clients/')
    ) {
      setCurrentModule('client-portal');
    } else if (location.pathname === '/management/client-release' || location.pathname.startsWith('/management/client-release/')) {
      setCurrentModule('client-release');
    } else if (location.pathname === '/management/client-submissions' || location.pathname.startsWith('/management/client-submissions/')) {
      setCurrentModule('client-submissions');
    } else if (location.pathname === '/management/evidence-register' || location.pathname.startsWith('/management/evidence-register/')) {
      setCurrentModule('evidence-register');
    } else if (location.pathname === '/management/qc-verification' || location.pathname.startsWith('/management/qc-verification/')) {
      setCurrentModule('qc-verification');
    } else if (location.pathname === '/management/planning' || location.pathname.startsWith('/management/planning/')) {
      setCurrentModule('planning');
    } else if (location.pathname === '/management/work-packages' || location.pathname.startsWith('/management/work-packages/')) {
      setCurrentModule('work-packages');
    } else if (location.pathname === '/management/projects' || location.pathname.startsWith('/management/projects/')) {
      setCurrentModule('all-projects');
    } else if (
      location.pathname === '/management/workforce-directory' ||
      location.pathname.startsWith('/management/workforce-directory/')
    ) {
      setCurrentModule('workforce-directory');
    } else if (
      location.pathname === '/management/vendors-partners' ||
      location.pathname.startsWith('/management/vendors-partners/')
    ) {
      setCurrentModule('vendors-partners');
    } else if (location.pathname === '/management/workforce/performance') {
      setCurrentModule('workforce-performance');
    } else if (location.pathname === '/management/workforce/attendance') {
      setCurrentModule('attendance');
    } else if (location.pathname === '/management/workforce/productivity') {
      setCurrentModule('productivity');
    } else if (location.pathname === '/management/workforce/overtime') {
      setCurrentModule('overtime');
    } else if (location.pathname === '/management/workforce/conduct') {
      setCurrentModule('conduct');
    } else if (location.pathname === '/management/workforce' || location.pathname.startsWith('/management/workforce/')) {
      setCurrentModule('workforce');
    } else if (location.pathname === '/management/materials/directory') {
      setCurrentModule('materials-directory');
    } else if (location.pathname === '/management/materials/requests' || location.pathname.startsWith('/management/materials/requests/')) {
      setCurrentModule('material-requests');
    } else if (location.pathname === '/management/materials/procurement' || location.pathname.startsWith('/management/materials/procurement/')) {
      setCurrentModule('procurement');
    } else if (location.pathname === '/management/materials/deliveries' || location.pathname.startsWith('/management/materials/deliveries/')) {
      setCurrentModule('deliveries');
    } else if (location.pathname === '/management/materials/stock') {
      setCurrentModule('stock');
    } else if (location.pathname === '/management/materials/losses-returns') {
      setCurrentModule('losses-returns');
    } else if (location.pathname === '/management/materials/reconciliation') {
      setCurrentModule('reconciliation');
    } else if (location.pathname === '/management/materials' || location.pathname.startsWith('/management/materials/')) {
      setCurrentModule('materials');
    } else if (location.pathname === '/management/financial-control/budget') {
      setCurrentModule('budget-vs-actual');
    } else if (location.pathname === '/management/financial-control/procurement') {
      setCurrentModule('procurement-costs');
    } else if (
      location.pathname === '/management/financial-control' ||
      location.pathname === '/management/financial-control/projects' ||
      location.pathname.startsWith('/management/financial-control/')
    ) {
      setCurrentModule('project-costs');
    } else if (location.pathname === '/management/reports/projects') {
      setCurrentModule('project-reports');
    } else if (location.pathname === '/management/reports/workforce') {
      setCurrentModule('workforce-reports');
    } else if (location.pathname === '/management/reports/materials') {
      setCurrentModule('material-reports');
    } else if (
      location.pathname === '/management/reports' ||
      location.pathname === '/management/reports/management' ||
      location.pathname.startsWith('/management/reports/')
    ) {
      setCurrentModule('management-reports');
    } else if (location.pathname === '/management/users') {
      setCurrentModule('users');
    } else if (
      location.pathname === '/management/roles' ||
      location.pathname === '/management/roles-permissions'
    ) {
      setCurrentModule('roles-permissions');
    } else if (location.pathname === '/management/settings') {
      setCurrentModule('settings');
    } else if (location.pathname === '/management' || location.pathname === '/management/') {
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
    if (mod === 'client-partners') {
      if (location.pathname !== '/management/client-partners') {
        navigate('/management/client-partners');
      }
    } else if (mod === 'client-portal') {
      if (location.pathname !== '/management/client-portal') {
        navigate('/management/client-portal');
      }
    } else if (mod === 'service-requests') {
      if (location.pathname !== '/management/service-requests') {
        navigate('/management/service-requests');
      }
    } else if (mod === 'inventory') {
      if (location.pathname !== '/management/inventory') {
        navigate('/management/inventory');
      }
    } else if (mod === 'planning') {
      if (location.pathname !== '/management/planning') {
        navigate('/management/planning');
      }
    } else if (mod === 'client-release') {
      if (location.pathname !== '/management/client-release') {
        navigate('/management/client-release');
      }
    } else if (mod === 'client-submissions') {
      if (location.pathname !== '/management/client-submissions') {
        navigate('/management/client-submissions');
      }
    } else if (mod === 'evidence-register') {
      if (location.pathname !== '/management/evidence-register') {
        navigate('/management/evidence-register');
      }
    } else if (mod === 'qc-verification') {
      if (location.pathname !== '/management/qc-verification') {
        navigate('/management/qc-verification');
      }
    } else if (mod === 'work-packages') {
      if (location.pathname !== '/management/work-packages') {
        navigate('/management/work-packages');
      }
    } else if (mod === 'all-projects') {
      if (location.pathname !== '/management/projects') {
        navigate('/management/projects');
      }
    } else if (mod === 'workforce') {
      if (location.pathname !== '/management/workforce') {
        navigate('/management/workforce');
      }
    } else if (mod === 'workforce-directory') {
      if (location.pathname !== '/management/workforce-directory') {
        navigate('/management/workforce-directory');
      }
    } else if (mod === 'vendors-partners') {
      if (location.pathname !== '/management/vendors-partners') {
        navigate('/management/vendors-partners');
      }
    } else if (mod === 'workforce-performance') {
      if (location.pathname !== '/management/workforce/performance') {
        navigate('/management/workforce/performance');
      }
    } else if (mod === 'attendance') {
      if (location.pathname !== '/management/workforce/attendance') {
        navigate('/management/workforce/attendance');
      }
    } else if (mod === 'productivity') {
      if (location.pathname !== '/management/workforce/productivity') {
        navigate('/management/workforce/productivity');
      }
    } else if (mod === 'overtime') {
      if (location.pathname !== '/management/workforce/overtime') {
        navigate('/management/workforce/overtime');
      }
    } else if (mod === 'conduct') {
      if (location.pathname !== '/management/workforce/conduct') {
        navigate('/management/workforce/conduct');
      }
    } else if (mod === 'materials') {
      if (location.pathname !== '/management/materials') {
        navigate('/management/materials');
      }
    } else if (mod === 'materials-directory') {
      if (location.pathname !== '/management/materials/directory') {
        navigate('/management/materials/directory');
      }
    } else if (mod === 'material-requests') {
      if (location.pathname !== '/management/materials/requests') {
        navigate('/management/materials/requests');
      }
    } else if (mod === 'procurement') {
      if (location.pathname !== '/management/materials/procurement') {
        navigate('/management/materials/procurement');
      }
    } else if (mod === 'deliveries') {
      if (location.pathname !== '/management/materials/deliveries') {
        navigate('/management/materials/deliveries');
      }
    } else if (mod === 'stock') {
      if (location.pathname !== '/management/materials/stock') {
        navigate('/management/materials/stock');
      }
    } else if (mod === 'losses-returns') {
      if (location.pathname !== '/management/materials/losses-returns') {
        navigate('/management/materials/losses-returns');
      }
    } else if (mod === 'reconciliation') {
      if (location.pathname !== '/management/materials/reconciliation') {
        navigate('/management/materials/reconciliation');
      }
    } else if (mod === 'project-costs') {
      if (location.pathname !== '/management/financial-control/projects') {
        navigate('/management/financial-control/projects');
      }
    } else if (mod === 'budget-vs-actual') {
      if (location.pathname !== '/management/financial-control/budget') {
        navigate('/management/financial-control/budget');
      }
    } else if (mod === 'procurement-costs') {
      if (location.pathname !== '/management/financial-control/procurement') {
        navigate('/management/financial-control/procurement');
      }
    } else if (mod === 'management-reports') {
      if (location.pathname !== '/management/reports/management') {
        navigate('/management/reports/management');
      }
    } else if (mod === 'project-reports') {
      if (location.pathname !== '/management/reports/projects') {
        navigate('/management/reports/projects');
      }
    } else if (mod === 'workforce-reports') {
      if (location.pathname !== '/management/reports/workforce') {
        navigate('/management/reports/workforce');
      }
    } else if (mod === 'material-reports') {
      if (location.pathname !== '/management/reports/materials') {
        navigate('/management/reports/materials');
      }
    } else if (mod === 'users') {
      if (location.pathname !== '/management/users') {
        navigate('/management/users');
      }
    } else if (mod === 'roles-permissions') {
      if (location.pathname !== '/management/roles-permissions') {
        navigate('/management/roles-permissions');
      }
    } else if (mod === 'settings') {
      if (location.pathname !== '/management/settings') {
        navigate('/management/settings');
      }
    } else if (mod === 'overview') {
      if (location.pathname !== '/management') {
        navigate('/management');
      }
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
        ? `/management/work-packages?projectId=${notification.project_id}`
        : '/management/work-packages';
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
      navigate(`/management/projects/${notification.project_id}`);
      return true;
    }
    return false;
  };

  const userName =
    profile?.display_name ||
    profile?.first_name ||
    user?.user_metadata?.full_name ||
    'Mayowa';

  const userRole = 'Management / CEO';
  const userEmail = user?.email || profile?.email || 'olaoluwapoadewuyi@gmail.com';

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
                  onBackToProjects={() => navigate('/management/projects')}
                />
              ) : isIndividualWorker && workforceId ? (
                <WorkforceControlCentre
                  workforceId={workforceId}
                  onBackToWorkforce={() => navigate('/management/workforce')}
                />
              ) : currentModule === 'overview' ? (
                <DashboardOverview
                  onSelectModule={handleSelectModule}
                  userName={userName}
                  userRole={userRole}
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
              ) : currentModule === 'client-release' ? (
                <ClientReleaseQueueModule />
              ) : currentModule === 'client-submissions' ? (
                <ClientSubmissionsReviewModule />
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
                      navigate('/management/materials/requests');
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
                      navigate('/management/materials/procurement');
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
                      navigate('/management/materials/deliveries');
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
          navigate(`/management/projects/${proj.id}`);
        }}
        onSelectModule={handleSelectModule}
      />
    </div>
  );
};

export default CeoDashboard;
