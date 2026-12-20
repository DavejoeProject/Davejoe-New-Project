import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { ChatProvider, useOptionalChat } from './context/ChatContext';
import { FloatingChatWidget } from './components/chat/FloatingChatWidget';
import { ROLE_CONFIGS } from './services/authService';
import { LoginPage } from './components/LoginPage';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ManagementRouteGuard } from './components/ManagementRouteGuard';
import { SupervisorRouteGuard } from './components/SupervisorRouteGuard';
import { ArtisanRouteGuard } from './components/ArtisanRouteGuard';
import { AdminRouteGuard } from './components/AdminRouteGuard';
import { ExecutiveRouteGuard } from './components/ExecutiveRouteGuard';
import { AccessDenied } from './components/AccessDenied';
import { CeoDashboard } from './components/dashboard/CeoDashboard';
import { EstimationStandaloneRoute } from './components/estimation/EstimationStandaloneRoute';
import { SupervisorDashboard } from './components/supervisor/SupervisorDashboard';
import { ArtisanDashboard } from './components/artisan/ArtisanDashboard';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { ExecutiveDashboard } from './components/executive/ExecutiveDashboard';
import { SocialMediaDashboard } from './components/social-media/SocialMediaDashboard';
import { TechnicalDashboard } from './components/technical/TechnicalDashboard';
import { ProcurementDashboard } from './components/procurement/ProcurementDashboard';
import { AccountsDashboard } from './components/accounts/AccountsDashboard';
import { AttendanceRegister } from './components/attendance/AttendanceRegister';
import { ClientPortalDashboard } from './components/client-portal/ClientPortalDashboard';
import { ClientInvitationAcceptPage } from './components/client-portal/ClientInvitationAcceptPage';
import { ClientPortalEntryPage } from './components/client-portal/ClientPortalEntryPage';
import { ClientPortalRouteGuard } from './components/client-portal/ClientPortalRouteGuard';
import { CrmRouteGuard, CrmOperationsRouteGuard } from './components/crm/CrmRouteGuard';
import { CrmWorkspace } from './components/crm/CrmWorkspace';
import { MarketingRouteGuard } from './components/crm/MarketingRouteGuard';
import { MyMarketingWorkspace } from './components/crm/MyMarketingWorkspace';
import { CrmOperationsWorkspace } from './components/crm/CrmOperationsWorkspace';
import { FactoryInventoryCsDashboard } from './components/rehab/inventory/FactoryInventoryCsDashboard';
import { MachineOperatorDashboard } from './components/rehab/operator/MachineOperatorDashboard';
import { useAuth } from './hooks/useAuth';
import { PWAInstallPrompt } from './components/pwa/PWAInstallPrompt';
import { PWAUpdateToast } from './components/pwa/PWAUpdateToast';
import { PWAOfflineIndicator } from './components/pwa/PWAOfflineIndicator';
import { UserX, LogOut } from 'lucide-react';

const RootRedirect: React.FC = () => {
  const { user, profile, currentRoleKey, hasCompanyAccess, hasPermission, isInitialized, isLoading, logout } = useAuth();

  if (isLoading || !isInitialized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8faf9] gap-3">
        <div className="w-10 h-10 border-3 border-[#18b892]/20 border-t-[#18b892] rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 tracking-wide">
          Loading your workspace...
        </p>
      </div>
    );
  }

  if (user) {
    // Guard against pending, suspended, or inactive status on root redirect
    if (!profile?.status || profile.status.toLowerCase().trim() !== 'active') {
      const status = profile?.status?.toLowerCase() || 'pending';
      const isSuspended = status === 'suspended';
      const isPending = status === 'pending';
      const isInactive = status === 'inactive';

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#f8faf9] px-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center">
            <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4 ${
              isSuspended
                ? 'bg-red-50 text-red-600'
                : isPending
                ? 'bg-amber-50 text-amber-600'
                : 'bg-slate-100 text-slate-600'
            }`}>
              <UserX className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-2">
              {isSuspended
                ? 'Account Suspended'
                : isPending
                ? 'Account Pending Activation'
                : isInactive
                ? 'Account Inactive'
                : 'Account Unverified'}
            </h2>
            <p className="text-sm text-slate-600 mb-6 leading-relaxed">
              {isSuspended
                ? 'Your account has been temporarily suspended by Davejoe Management. You cannot access workspaces or execute operations. Please contact Management or Executive Director.'
                : isPending
                ? 'Your account has been registered and is awaiting administrator verification and activation. Please contact Management or Executive Director.'
                : isInactive
                ? 'Your account has been deactivated. Please contact Management or Executive Director to restore your workspace access.'
                : 'Your account status is currently unverified. Please contact Management or HR to activate your access.'}
            </p>
            <button
              type="button"
              onClick={() => logout()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (currentRoleKey === 'admin') {
      return <Navigate to="/admin" replace />;
    }
    if (currentRoleKey === 'management') {
      return <Navigate to="/management" replace />;
    }
    if (currentRoleKey === 'executive_director') {
      return <Navigate to="/executive" replace />;
    }
    
    if (currentRoleKey === 'supervisor') {
      return <Navigate to="/supervisor" replace />;
    }
    if (currentRoleKey === 'artisan') {
      return <Navigate to="/artisan" replace />;
    }
    if (currentRoleKey === 'technical') {
      return <Navigate to="/technical" replace />;
    }
    if (currentRoleKey === 'procurement') {
      return <Navigate to="/procurement" replace />;
    }
    if (currentRoleKey === 'accounts') {
      return <Navigate to="/accounts" replace />;
    }
    if (currentRoleKey === 'social_media_manager') {
      return <Navigate to="/social-media" replace />;
    }
    if (currentRoleKey === 'crm_sales') {
      return hasCompanyAccess('davejoe_interiors') && hasPermission('crm.view') ? (
        <Navigate to="/crm" replace />
      ) : (
        <Navigate to="/access-denied" replace />
      );
    }
    if (currentRoleKey === 'client_partner') {
      return <Navigate to="/client-portal/dashboard" replace />;
    }
    if (currentRoleKey === 'rehab_inventory_cs') {
      return <Navigate to="/rehab/inventory-service" replace />;
    }
    if (currentRoleKey === 'rehab_machine_operator') {
      return <Navigate to="/rehab/operator" replace />;
    }
    return <Navigate to="/access-denied" replace />;
  }

  return <Navigate to="/login" replace />;
};

const ChatDeepLinkRedirect: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { user, currentRoleKey, isInitialized, isLoading } = useAuth();
  const optionalChat = useOptionalChat();

  const conversationId =
    searchParams.get('conversationId') || searchParams.get('chatConversationId');

  useEffect(() => {
    if (optionalChat?.canUseChat) {
      optionalChat.openWidget(conversationId || null);
    }
  }, [conversationId, optionalChat]);

  if (isLoading || !isInitialized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8faf9] gap-3">
        <div className="w-10 h-10 border-3 border-[#18b892]/20 border-t-[#18b892] rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 tracking-wide">
          Opening conversation...
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const targetRoute =
    currentRoleKey && ROLE_CONFIGS[currentRoleKey]
      ? ROLE_CONFIGS[currentRoleKey].route
      : '/';

  return <Navigate to={targetRoute} replace />;
};

export default function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <BrowserRouter>
        <ChatProvider>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/chat" element={<ChatDeepLinkRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/access-denied" element={<AccessDenied />} />
          <Route
            path="/estimation"
            element={
              <ProtectedRoute requiredCompany="davejoe_interiors" requiredPermission="estimation.view">
                <EstimationStandaloneRoute />
              </ProtectedRoute>
            }
          />

          {/* Company-scoped CRM workspace; guarded by granular CRM permission */}
          <Route path="/crm" element={<CrmRouteGuard><CrmWorkspace /></CrmRouteGuard>} />

          {/* Employee-facing field marketing and personal referral workspace */}
          <Route path="/my-marketing" element={<MarketingRouteGuard><MyMarketingWorkspace /></MarketingRouteGuard>} />

          {/* Management CRM operations queue; requires CRM operations, reports, verification, or duplicate-review permission */}
          <Route path="/crm/operations" element={<CrmOperationsRouteGuard><CrmOperationsWorkspace /></CrmOperationsRouteGuard>} />

          {/* Dedicated Client / Project Partner Portal Entry & Session-Isolated Dashboard */}
          <Route path="/client-portal" element={<ClientPortalEntryPage />} />
          <Route
            path="/client-portal/dashboard"
            element={
              <ClientPortalRouteGuard>
                <ClientPortalDashboard />
              </ClientPortalRouteGuard>
            }
          />
          <Route
            path="/client-portal/projects/:projectId"
            element={
              <ClientPortalRouteGuard>
                <ClientPortalDashboard />
              </ClientPortalRouteGuard>
            }
          />
          <Route
            path="/client-portal/*"
            element={
              <ClientPortalRouteGuard>
                <ClientPortalDashboard />
              </ClientPortalRouteGuard>
            }
          />

          {/* Backward-Compatible Client Portal & Invitation Routes */}
          <Route path="/client/invite/:token" element={<ClientInvitationAcceptPage />} />
          <Route
            path="/client"
            element={
              <ClientPortalRouteGuard>
                <ClientPortalDashboard />
              </ClientPortalRouteGuard>
            }
          />
          <Route
            path="/client/*"
            element={
              <ClientPortalRouteGuard>
                <ClientPortalDashboard />
              </ClientPortalRouteGuard>
            }
          />

          {/* Protected Executive Director Command Centre: database role 'executive_director' (parity with /management) */}
          <Route
            path="/executive"
            element={
              <ExecutiveRouteGuard>
                <ExecutiveDashboard initialModule="overview" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/communication-centre"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="communication-centre" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/users"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="users" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/roles-permissions"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="roles-permissions" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/planning"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="planning" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/planning/:projectionId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="planning" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/projects"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="all-projects" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/projects/:projectId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="all-projects" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/work-packages"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="work-packages" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce-directory"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce-directory" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/vendors-partners"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="vendors-partners" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/client-partners"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-partners" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/client-partners/*"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-partners" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/client-portal"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-portal" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/clients"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-portal" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/evidence-register"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="evidence-register" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/qc-verification"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="qc-verification" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/rehab-qc"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="rehab-qc" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/client-release"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-release" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/client-submissions"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="client-submissions" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/performance"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce-performance" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/attendance"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="attendance" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/productivity"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="productivity" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/overtime"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="overtime" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/conduct"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="conduct" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/workforce/:workforceId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/performance"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce-performance" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/attendance"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="attendance" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/productivity"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="productivity" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/overtime"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="overtime" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/conduct"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="conduct" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/staff/:staffId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/attendance"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="attendance" />
              </ExecutiveRouteGuard>
            }
          />

          {/* Executive Materials Module Routes */}
          <Route
            path="/executive/materials"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="materials" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/directory"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="materials-directory" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/requests"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="material-requests" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/requests/:requestId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="material-requests" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/procurement"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="procurement" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/procurement/:purchaseOrderId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="procurement" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/deliveries"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="deliveries" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/deliveries/:deliveryId"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="deliveries" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/stock"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="stock" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/losses-returns"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="losses-returns" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/materials/reconciliation"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="reconciliation" />
              </ExecutiveRouteGuard>
            }
          />

          {/* Executive Financial Control Routes */}
          <Route
            path="/executive/financial-control"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="project-costs" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/financial-control/projects"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="project-costs" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/financial-control/budget"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="budget-vs-actual" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/financial-control/procurement"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="procurement-costs" />
              </ExecutiveRouteGuard>
            }
          />

          {/* Executive Reports & Operations Routes */}
          <Route
            path="/executive/reports"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="management-reports" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/reports/management"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="management-reports" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/reports/projects"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="project-reports" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/reports/workforce"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="workforce-reports" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/reports/materials"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="material-reports" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/estimation"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="estimation" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/service-requests"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="service-requests" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/inventory"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="inventory" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/remnants"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="remnants" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/tools"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="tools" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/tasks"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="tasks" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/settings"
            element={
              <ExecutiveRouteGuard>
                <CeoDashboard initialModule="settings" />
              </ExecutiveRouteGuard>
            }
          />
          <Route
            path="/executive/*"
            element={
              <ExecutiveRouteGuard>
                <ExecutiveDashboard initialModule="overview" />
              </ExecutiveRouteGuard>
            }
          />

          {/* Protected Administration Command Centre: database role 'admin' */}
          <Route
            path="/admin"
            element={
              <AdminRouteGuard>
                <AdminDashboard />
              </AdminRouteGuard>
            }
          />
          <Route
            path="/admin/*"
            element={
              <AdminRouteGuard>
                <AdminDashboard />
              </AdminRouteGuard>
            }
          />

          {/* Protected CEO / Management Command Centre: ONLY database role 'management' */}
          <Route
            path="/management"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="overview" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/communication-centre"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="communication-centre" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/users"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="users" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/roles-permissions"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="roles-permissions" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/planning"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="planning" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/planning/:projectionId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="planning" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/projects"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="all-projects" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/projects/:projectId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="all-projects" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/work-packages"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="work-packages" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce-directory"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce-directory" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/vendors-partners"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="vendors-partners" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/client-partners"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-partners" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/client-partners/*"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-partners" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/client-portal"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-portal" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/clients"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-portal" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/evidence-register"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="evidence-register" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/qc-verification"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="qc-verification" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/rehab-qc"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="rehab-qc" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/client-release"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-release" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/client-submissions"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="client-submissions" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/performance"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce-performance" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/attendance"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="attendance" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/productivity"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="productivity" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/overtime"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="overtime" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/conduct"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="conduct" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/workforce/:workforceId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/performance"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce-performance" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/attendance"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="attendance" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/productivity"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="productivity" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/overtime"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="overtime" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/conduct"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="conduct" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/staff/:staffId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce" />
              </ManagementRouteGuard>
            }
          />

          {/* Materials Module Foundation Routes */}
          <Route
            path="/management/materials"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="materials" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/directory"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="materials-directory" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/requests"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="material-requests" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/requests/:requestId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="material-requests" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/procurement"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="procurement" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/procurement/:purchaseOrderId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="procurement" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/deliveries"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="deliveries" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/deliveries/:deliveryId"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="deliveries" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/stock"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="stock" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/losses-returns"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="losses-returns" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/materials/reconciliation"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="reconciliation" />
              </ManagementRouteGuard>
            }
          />

          {/* Financial Control Routes */}
          <Route
            path="/management/financial-control"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="project-costs" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/financial-control/projects"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="project-costs" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/financial-control/budget"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="budget-vs-actual" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/financial-control/procurement"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="procurement-costs" />
              </ManagementRouteGuard>
            }
          />

          {/* Management Reports Routes */}
          <Route
            path="/management/reports"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="management-reports" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/reports/management"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="management-reports" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/reports/projects"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="project-reports" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/reports/workforce"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="workforce-reports" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/reports/materials"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="material-reports" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/estimation"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="estimation" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/service-requests"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="service-requests" />
              </ManagementRouteGuard>
            }
          />
          <Route
            path="/management/inventory"
            element={
              <ManagementRouteGuard>
                <CeoDashboard initialModule="inventory" />
              </ManagementRouteGuard>
            }
          />

          {/* Phase 9.2: Technical Inspection & Quality Control Workspace */}
          <Route
            path="/technical"
            element={
              <ProtectedRoute allowedRoles={['technical', 'management', 'executive_director']}>
                <TechnicalDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/technical/*"
            element={
              <ProtectedRoute allowedRoles={['technical', 'management', 'executive_director']}>
                <TechnicalDashboard />
              </ProtectedRoute>
            }
          />
          {/* Phase 9.1: Site Supervisor Operational Workspace */}
          <Route
            path="/supervisor"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/projects"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/projects/:projectId"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/project/:projectId"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/attendance"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/productivity"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/materials"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/inspections"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/reports"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/issues"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />
          <Route
            path="/supervisor/*"
            element={
              <SupervisorRouteGuard>
                <SupervisorDashboard />
              </SupervisorRouteGuard>
            }
          />

          {/* Phase 9.2: Dedicated Attendance Register (Supervisor, Management & Executive Director) */}
          <Route
            path="/attendance"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'supervisor']}>
                <AttendanceRegister />
              </ProtectedRoute>
            }
          />
          <Route
            path="/attendance/today"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'supervisor']}>
                <AttendanceRegister initialTab="today" />
              </ProtectedRoute>
            }
          />

          {/* Phase 9.3: Artisan / Workforce Operational Portal */}
          <Route
            path="/artisan"
            element={
              <ArtisanRouteGuard>
                <ArtisanDashboard />
              </ArtisanRouteGuard>
            }
          />
<Route
  path="/social-media"
  element={
    <ProtectedRoute allowedRoles={['social_media_manager', 'management', 'executive_director']}>
      <SocialMediaDashboard />
    </ProtectedRoute>
  }
/>
<Route
  path="/social-media/*"
  element={
    <ProtectedRoute allowedRoles={['social_media_manager', 'management', 'executive_director']}>
      <SocialMediaDashboard />
    </ProtectedRoute>
  }
/>
          {/* Procurement & Logistics Management */}
          <Route
            path="/procurement"
            element={
              <ProtectedRoute allowedRoles={['procurement', 'management', 'executive_director']}>
                <ProcurementDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/procurement/*"
            element={
              <ProtectedRoute allowedRoles={['procurement', 'management', 'executive_director']}>
                <ProcurementDashboard />
              </ProtectedRoute>
            }
          />

          {/* Financial & Accounts Management */}
          <Route
            path="/accounts"
            element={
              <ProtectedRoute allowedRoles={['accounts', 'management', 'executive_director']}>
                <AccountsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/accounts/*"
            element={
              <ProtectedRoute allowedRoles={['accounts', 'management', 'executive_director']}>
                <AccountsDashboard />
              </ProtectedRoute>
            }
          />

          {/* Top-Level Shortcut Routes */}
          <Route
            path="/staff"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor']}>
                <AdminDashboard initialTab="staff" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/staff/*"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor']}>
                <AdminDashboard initialTab="staff" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/inventory"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'procurement']}>
                <CeoDashboard initialModule="inventory" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/inventory/*"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'procurement']}>
                <CeoDashboard initialModule="inventory" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/service-requests"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor']}>
                <CeoDashboard initialModule="service-requests" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/service-requests/*"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor']}>
                <CeoDashboard initialModule="service-requests" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/materials"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor', 'procurement']}>
                <CeoDashboard initialModule="materials" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/materials/*"
            element={
              <ProtectedRoute allowedRoles={['management', 'executive_director', 'admin', 'supervisor', 'procurement']}>
                <CeoDashboard initialModule="materials" />
              </ProtectedRoute>
            }
          />

          {/* Rehab Global Resources Ltd Operational Workspaces */}
          <Route
            path="/rehab/inventory-service"
            element={
              <ProtectedRoute
                allowedRoles={['rehab_inventory_cs', 'management', 'executive_director']}
                requiredCompany="rehab_global"
                requiredPermission="rehab.dashboard.inventory_cs"
              >
                <FactoryInventoryCsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rehab/inventory-service/*"
            element={
              <ProtectedRoute
                allowedRoles={['rehab_inventory_cs', 'management', 'executive_director']}
                requiredCompany="rehab_global"
                requiredPermission="rehab.dashboard.inventory_cs"
              >
                <FactoryInventoryCsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rehab/operator"
            element={
              <ProtectedRoute
                allowedRoles={['rehab_machine_operator', 'management', 'executive_director']}
                requiredCompany="rehab_global"
                requiredPermission="rehab.dashboard.operator"
              >
                <MachineOperatorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rehab/operator/*"
            element={
              <ProtectedRoute
                allowedRoles={['rehab_machine_operator', 'management', 'executive_director']}
                requiredCompany="rehab_global"
                requiredPermission="rehab.dashboard.operator"
              >
                <MachineOperatorDashboard />
              </ProtectedRoute>
            }
          />

          {/* Unknown routes redirect */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        {/* Global Live Chat Widget for active authenticated users */}
        <FloatingChatWidget />

        {/* Progressive Web App Support: Install Prompt, Service Worker Update Toast, Offline Status */}
        <PWAInstallPrompt />
        <PWAUpdateToast />
        <PWAOfflineIndicator />
        </ChatProvider>
        </BrowserRouter>
      </NotificationProvider>
    </AuthProvider>
  );
}
