import React from 'react';
import {
  LayoutDashboard,
  CheckSquare,
  AlertTriangle,
  FolderKanban,
  TrendingUp,
  Flag,
  ClipboardCheck,
  Users,
  CalendarCheck,
  Activity,
  Clock,
  ShieldAlert,
  Package,
  FileText,
  ShoppingCart,
  Truck,
  Boxes,
  RotateCcw,
  Scale,
  CircleDollarSign,
  BarChart2,
  Receipt,
  FileBarChart,
  FileSpreadsheet,
  ScrollText,
  Briefcase,
  UserCog,
  ShieldCheck,
  Settings,
  User,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Wrench,
  ClipboardList,
  Calculator,
  FileQuestion,
  HardHat,
  Handshake,
  Building2,
  Layers,
  UserCheck,
  Camera,
  Send,
  Inbox,
  Factory,
  FlaskConical,
  Gauge,
  MessageSquareText,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { BRAND_ASSETS } from '../../config/branding';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../context/NotificationContext';
import { MenuAlertBadge } from '../common/NotificationBell';

export type DashboardNavKey =
  // COMMAND CENTRE
  | 'overview'
  | 'approvals'
  | 'alerts'
  | 'communication-centre'
  // COMMERCIAL & SERVICE REQUESTS
  | 'service-requests'
  | 'client-portal'
  | 'client-partners'
  | 'client-release'
  | 'client-submissions'
  // BUSINESS DEVELOPMENT
  | 'crm'
  // PROJECT PLANNING & PROJECTIONS
  | 'planning'
  | 'estimation'
  // PROJECTS
  | 'all-projects'
  | 'work-packages'
  | 'evidence-register'
  | 'qc-verification'
  | 'project-performance'
  | 'milestones'
  | 'inspections'
  | 'tasks'
  // WORKFORCE
  | 'workforce'
  | 'workforce-directory'
  | 'vendors-partners'
  | 'workforce-performance'
  | 'attendance'
  | 'productivity'
  | 'overtime'
  | 'conduct'
  // MATERIALS & TOOLS
  | 'materials'
  | 'inventory'
  | 'materials-directory'
  | 'material-requests'
  | 'procurement'
  | 'deliveries'
  | 'stock'
  | 'losses-returns'
  | 'reconciliation'
  | 'remnants'
  | 'tools'
  // FINANCIAL CONTROL
  | 'project-costs'
  | 'budget-vs-actual'
  | 'procurement-costs'
  // REPORTS
  | 'project-reports'
  | 'workforce-reports'
  | 'material-reports'
  | 'management-reports'
  // ADMINISTRATION
  | 'users'
  | 'roles-permissions'
  | 'settings'
  // REHAB GLOBAL
  | 'rehab-qc'
  // OTHER
  | 'profile';

export interface NavItemConfig {
  key: DashboardNavKey;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

export interface NavSectionConfig {
  title: string;
  items: NavItemConfig[];
}

export const SIDEBAR_SECTIONS: NavSectionConfig[] = [
  {
    title: 'COMMAND CENTRE',
    items: [
      { key: 'overview', label: 'Overview', icon: LayoutDashboard },
      { key: 'approvals', label: 'Approvals', icon: CheckSquare },
      { key: 'alerts', label: 'Alerts', icon: AlertTriangle },
      { key: 'communication-centre', label: 'Communication Centre', icon: MessageSquareText },
    ],
  },
  {
    title: 'COMMERCIAL & INTAKE',
    items: [
      { key: 'client-partners', label: 'Client/Project Partners', icon: UserCheck },
      { key: 'client-portal', label: 'Client Portal & Protection', icon: Building2 },
      { key: 'client-release', label: 'Client Release Queue', icon: Send },
      { key: 'client-submissions', label: 'Client Evidence Submissions', icon: Inbox },
      { key: 'service-requests', label: 'Service Requests', icon: FileQuestion },
    ],
  },
  {
    title: 'BUSINESS DEVELOPMENT',
    items: [{ key: 'crm', label: 'CRM & Sales', icon: Briefcase }],
  },
  {
    title: 'PROJECT PLANNING',
    items: [
      { key: 'planning', label: 'Planning & Projections', icon: Calculator },
      { key: 'estimation', label: 'Estimation & Technical Standards', icon: FlaskConical },
    ],
  },
  {
    title: 'PROJECTS',
    items: [
      { key: 'all-projects', label: 'All Projects', icon: FolderKanban },
      { key: 'work-packages', label: 'Work Packages', icon: Layers },
      { key: 'evidence-register', label: 'Evidence Register', icon: Camera },
      { key: 'qc-verification', label: 'QC Verification', icon: ShieldCheck },
      { key: 'project-performance', label: 'Project Performance', icon: TrendingUp },
      { key: 'milestones', label: 'Milestones', icon: Flag },
      { key: 'inspections', label: 'Inspections', icon: ClipboardCheck },
      { key: 'tasks', label: 'Task Specifications', icon: ClipboardList },
    ],
  },
  {
    title: 'STAFF',
    items: [
      { key: 'workforce', label: 'Staff', icon: Users },
      { key: 'workforce-directory', label: 'Workforce', icon: HardHat },
      { key: 'vendors-partners', label: 'Vendors & Partners', icon: Handshake },
      { key: 'workforce-performance', label: 'Performance', icon: TrendingUp },
      { key: 'attendance', label: 'Attendance', icon: CalendarCheck },
      { key: 'productivity', label: 'Productivity', icon: Activity },
      { key: 'overtime', label: 'Overtime', icon: Clock },
      { key: 'conduct', label: 'Conduct', icon: ShieldAlert },
    ],
  },
  {
    title: 'MATERIALS & ASSETS',
    items: [
      { key: 'inventory', label: 'Commercial Inventory', icon: Boxes },
      { key: 'materials', label: 'Materials Overview', icon: Package },
      { key: 'material-requests', label: 'Material Requests', icon: FileText },
      { key: 'procurement', label: 'Procurement', icon: ShoppingCart },
      { key: 'deliveries', label: 'Deliveries', icon: Truck },
      { key: 'stock', label: 'Stock', icon: Boxes },
      { key: 'losses-returns', label: 'Losses & Returns', icon: RotateCcw },
      { key: 'reconciliation', label: 'Reconciliation', icon: Scale },
      { key: 'remnants', label: 'Site Remnants', icon: RotateCcw },
      { key: 'tools', label: 'Tools & Equipment', icon: Wrench },
    ],
  },
  {
    title: 'FINANCIAL CONTROL',
    items: [
      { key: 'project-costs', label: 'Project Costs', icon: CircleDollarSign },
      { key: 'budget-vs-actual', label: 'Budget vs Actual', icon: BarChart2 },
      { key: 'procurement-costs', label: 'Procurement Costs', icon: Receipt },
    ],
  },
  {
    title: 'REPORTS',
    items: [
      { key: 'project-reports', label: 'Project Reports', icon: FileBarChart },
      { key: 'workforce-reports', label: 'Staff Reports', icon: FileSpreadsheet },
      { key: 'material-reports', label: 'Material Reports', icon: ScrollText },
      { key: 'management-reports', label: 'Management Reports', icon: Briefcase },
    ],
  },
  {
    title: 'GOVERNANCE & ROLES',
    items: [
      { key: 'users', label: 'Users & Personnel', icon: UserCog },
      { key: 'roles-permissions', label: 'Roles & Permissions', icon: ShieldCheck },
      { key: 'settings', label: 'System Settings', icon: Settings },
    ],
  },
];

interface SidebarProps {
  currentModule: DashboardNavKey;
  onSelectModule: (module: DashboardNavKey) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onLogout: () => void;
  userName?: string;
  userRole?: string;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentModule,
  onSelectModule,
  collapsed,
  onToggleCollapse,
  onLogout,
  userName = 'Executive User',
  userRole = 'Executive Leadership',
  onCloseMobile,
}) => {
  const { currentRoleKey, hasAnyPermission, hasCompanyAccess, hasPermission } = useAuth();
  const navigate = useNavigate();
  const { getModuleUnreadCount } = useNotifications();
  const avatarInitial = (userName?.trim()?.[0] || 'U').toUpperCase();

  const getSidebarItemUnreadCount = React.useCallback(
    (key: DashboardNavKey): number => {
      switch (key) {
        case 'approvals':
          return getModuleUnreadCount(['approvals']);
        case 'work-packages':
          return getModuleUnreadCount(['work_packages']);
        case 'all-projects':
          return getModuleUnreadCount(['projects']);
        case 'inspections':
        case 'qc-verification':
          return getModuleUnreadCount(['technical_qc']);
        case 'tasks':
          return getModuleUnreadCount(['tasks']);
        case 'client-release':
          return getModuleUnreadCount(['client_portal', 'completions']);
        case 'client-submissions':
          return getModuleUnreadCount(['requests_complaints']);
        case 'client-portal':
          return getModuleUnreadCount([
            'client_portal',
            'quotations',
            'specifications',
            'variations',
            'completions',
            'requests_complaints',
          ]);
        case 'overtime':
          return getModuleUnreadCount(['overtime', 'workforce']);
        case 'material-requests':
          return getModuleUnreadCount(['materials']);
        case 'procurement':
          return getModuleUnreadCount(['procurement']);
        case 'project-costs':
          return getModuleUnreadCount(['finance']);
        case 'service-requests':
          return getModuleUnreadCount(['service_requests']);
        default:
          return 0;
      }
    },
    [getModuleUnreadCount]
  );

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

  const canLaunchRehabInventoryCs =
    hasCompanyAccess('rehab_global') && hasPermission('rehab.dashboard.inventory_cs');
  const canLaunchRehabOperator =
    hasCompanyAccess('rehab_global') && hasPermission('rehab.dashboard.operator');
  const canAccessRehabQc =
    hasCompanyAccess('rehab_global') &&
    hasAnyPermission(['rehab.qc.inspect', 'rehab.qc.release']);

  const canAccessCommunicationCentre =
    currentRoleKey === 'management' || currentRoleKey === 'executive_director';
  const canAccessCrm = hasPermission('crm.view');
  const canAccessEstimation =
    hasCompanyAccess('davejoe_interiors') && hasPermission('estimation.view');

  const visibleSections = React.useMemo(
    () =>
      SIDEBAR_SECTIONS.map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          if (item.key === 'communication-centre') return canAccessCommunicationCentre;
          if (item.key === 'crm') return canAccessCrm;
          if (item.key === 'estimation') return canAccessEstimation;
          if (item.key === 'workforce-directory') return canAccessWorkforceDirectory;
          if (item.key === 'vendors-partners') return canAccessVendorsPartners;
          return true;
        }),
      })).filter((section) => section.items.length > 0),
    [canAccessCommunicationCentre, canAccessCrm, canAccessEstimation, canAccessWorkforceDirectory, canAccessVendorsPartners]
  );

  // Collapsible section state
  const [collapsedSections, setCollapsedSections] = React.useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('davejoe_sidebar_sections_state');
      if (saved) return JSON.parse(saved);
    } catch {
      // Ignored
    }
    return {};
  });

  const toggleSection = (title: string) => {
    setCollapsedSections((prev) => {
      const updated = { ...prev, [title]: !prev[title] };
      try {
        localStorage.setItem('davejoe_sidebar_sections_state', JSON.stringify(updated));
      } catch {
        // Ignored
      }
      return updated;
    });
  };

  // Ensure active module's section is never collapsed
  React.useEffect(() => {
    const parentSection = visibleSections.find((s) =>
      s.items.some(
        (i) =>
          i.key === currentModule ||
          (i.key === 'materials' && currentModule === 'materials-directory')
      )
    );
    if (parentSection && collapsedSections[parentSection.title]) {
      setCollapsedSections((prev) => ({ ...prev, [parentSection.title]: false }));
    }
  }, [currentModule, visibleSections]);

  const handleItemClick = (key: DashboardNavKey) => {
    onSelectModule(key);
    if (onCloseMobile) {
      onCloseMobile();
    }
  };

  return (
    <aside
      className={`bg-white border-r border-slate-200/90 flex flex-col justify-between transition-all duration-300 ease-in-out shrink-0 select-none z-30 h-full ${
        collapsed ? 'w-[74px]' : 'w-[268px]'
      }`}
    >
      {/* Top Header: Brand Emblem & Collapse Toggle */}
      <div
        className={`h-16 border-b border-slate-100 flex items-center px-4 shrink-0 ${
          collapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <div
          onClick={() => handleItemClick('overview')}
          className="flex items-center cursor-pointer group min-w-0"
          title="Davejoe Interiors — Digital Operating System"
        >
          {collapsed ? (
            <div className="w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center shadow-xs transition-transform group-hover:scale-105 shrink-0 bg-white border border-slate-100 p-1">
              <img
                src={BRAND_ASSETS.emblem192}
                alt="Davejoe Emblem"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : (
            <div className="flex items-center py-1">
              <img
                src={BRAND_ASSETS.logoTransparent}
                alt="Davejoe Interiors"
                className="h-8 max-w-[170px] w-auto object-contain transition-transform group-hover:scale-[1.02]"
                referrerPolicy="no-referrer"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden w-10 h-10 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5 stroke-[2.2]" />
            </button>
          )}

          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden md:flex w-7 h-7 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-600 items-center justify-center transition-colors cursor-pointer"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2]" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsed Expand Toggle */}
      {collapsed && (
        <div className="py-2 flex justify-center border-b border-slate-100 shrink-0">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="w-8 h-8 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <ChevronRight className="w-4 h-4 stroke-[2]" />
          </button>
        </div>
      )}

      {/* Scrollable Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4 custom-scrollbar">
        {visibleSections.map((section) => {
          const isSectionCollapsed = Boolean(collapsedSections[section.title]);
          const containsActive = section.items.some(
            (i) =>
              currentModule === i.key ||
              (i.key === 'materials' && currentModule === 'materials-directory')
          );

          return (
            <div key={section.title} className="space-y-1">
              {!collapsed ? (
                <button
                  type="button"
                  onClick={() => toggleSection(section.title)}
                  className="w-full flex items-center justify-between px-2.5 py-1 rounded-md text-[10.5px] font-bold tracking-wider uppercase text-slate-400 hover:text-slate-700 hover:bg-slate-50/80 transition-colors group cursor-pointer"
                  title={`${isSectionCollapsed ? 'Expand' : 'Collapse'} ${section.title}`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span>{section.title}</span>
                    <span className="text-[9.5px] font-medium text-slate-400/80">
                      ({section.items.length})
                    </span>
                  </div>
                  <div className="flex items-center text-slate-400 group-hover:text-slate-600 transition-transform">
                    {isSectionCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </div>
                </button>
              ) : (
                <div className="my-2 border-t border-slate-100" />
              )}

              {/* Items - visible if section is expanded OR sidebar is in icon-only collapsed mode */}
              {(!isSectionCollapsed || collapsed) && (
                <div className="space-y-1 animate-in fade-in duration-150">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const isActive =
                      currentModule === item.key ||
                      (item.key === 'materials' && currentModule === 'materials-directory');
                    const alertCount = getSidebarItemUnreadCount(item.key);

                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleItemClick(item.key)}
                        title={collapsed ? item.label : undefined}
                        className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer group text-left min-h-[42px] ${
                          isActive
                            ? 'bg-[#18b892] text-white shadow-xs font-bold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                        } ${collapsed ? 'justify-center px-0 py-2.5' : ''}`}
                      >
                        <Icon
                          className={`w-[18px] h-[18px] shrink-0 ${
                            isActive
                              ? 'text-white'
                              : 'text-slate-400 group-hover:text-slate-700'
                          }`}
                          strokeWidth={isActive ? 2.2 : 1.9}
                        />
                        {!collapsed ? (
                          <>
                            <span className="truncate text-sm font-semibold flex-1">{item.label}</span>
                            <MenuAlertBadge count={alertCount} active={isActive} />
                          </>
                        ) : (
                          <MenuAlertBadge count={alertCount} active={isActive} compact />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {(canLaunchRehabInventoryCs || canLaunchRehabOperator || canAccessRehabQc) && (
          <div className="pt-2 border-t border-slate-100 space-y-1">
            {!collapsed && (
              <p className="px-2.5 py-1 text-[10.5px] font-bold tracking-wider uppercase text-emerald-700">
                REHAB GLOBAL WORKSPACES
              </p>
            )}
            {canLaunchRehabInventoryCs && (
              <button
                type="button"
                onClick={() => {
                  navigate('/rehab/inventory-service');
                  if (onCloseMobile) onCloseMobile();
                }}
                title={collapsed ? 'Rehab Inventory & CS' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:text-slate-900 hover:bg-emerald-50/80 transition-colors cursor-pointer group text-left min-h-[42px] ${
                  collapsed ? 'justify-center px-0 py-2.5' : ''
                }`}
              >
                <Factory className="w-[18px] h-[18px] text-emerald-600 shrink-0" strokeWidth={2} />
                {!collapsed && <span className="truncate flex-1">Rehab Inventory &amp; CS</span>}
              </button>
            )}
            {canAccessRehabQc && (
              <button
                type="button"
                onClick={() => handleItemClick('rehab-qc')}
                title={collapsed ? 'Rehab Factory QC' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer group text-left min-h-[42px] ${
                  currentModule === 'rehab-qc'
                    ? 'bg-[#18b892] text-white shadow-xs font-bold'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-emerald-50/80'
                } ${collapsed ? 'justify-center px-0 py-2.5' : ''}`}
              >
                <FlaskConical
                  className={`w-[18px] h-[18px] shrink-0 ${
                    currentModule === 'rehab-qc' ? 'text-white' : 'text-emerald-600'
                  }`}
                  strokeWidth={2}
                />
                {!collapsed && <span className="truncate flex-1">Rehab Factory QC</span>}
              </button>
            )}
            {canLaunchRehabOperator && (
              <button
                type="button"
                onClick={() => {
                  navigate('/rehab/operator');
                  if (onCloseMobile) onCloseMobile();
                }}
                title={collapsed ? 'Rehab Machine Operator' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:text-slate-900 hover:bg-amber-50/80 transition-colors cursor-pointer group text-left min-h-[42px] ${
                  collapsed ? 'justify-center px-0 py-2.5' : ''
                }`}
              >
                <Gauge className="w-[18px] h-[18px] text-amber-600 shrink-0" strokeWidth={2} />
                {!collapsed && <span className="truncate flex-1">Rehab Machine Operator</span>}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Section: Authenticated Identity, Profile & Logout with safe-area */}
      <div className="p-3 pb-safe border-t border-slate-100 shrink-0 space-y-1.5 bg-slate-50/60">
        {/* User Identity Display */}
        {!collapsed ? (
          <div className="px-3 py-2.5 rounded-xl bg-white border border-slate-200/80 mb-2 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#18b892] text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-2xs">
                {avatarInitial}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-bold text-slate-900 truncate leading-tight">
                  {userName}
                </span>
                <span className="text-xs font-semibold text-[#18b892] truncate leading-tight mt-0.5">
                  {userRole}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex justify-center mb-2"
            title={`${userName} • ${userRole}`}
          >
            <div className="w-9 h-9 rounded-xl bg-[#18b892] text-white flex items-center justify-center font-bold text-sm shadow-2xs">
              {avatarInitial}
            </div>
          </div>
        )}

        {/* PWA Install Button (automatically hidden if already running as installed app) */}
        <div className={`mb-1.5 ${collapsed ? 'flex justify-center' : ''}`}>
          <PWAInstallButton
            variant="minimal"
            size="sm"
            className={`w-full text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50/70 min-h-[40px] sm:min-h-[36px] ${
              collapsed ? 'justify-center px-0' : 'justify-start'
            }`}
          />
        </div>

        {/* Profile Button */}
        <button
          type="button"
          onClick={() => onSelectModule('profile')}
          title={collapsed ? 'Profile' : undefined}
          className={`w-full flex items-center gap-3 px-3 py-2.5 sm:py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer group text-left min-h-[42px] sm:min-h-[38px] ${
            currentModule === 'profile'
              ? 'bg-slate-200 text-slate-900 font-semibold'
              : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100/80'
          } ${collapsed ? 'justify-center px-0' : ''}`}
        >
          <User className="w-4 h-4 text-slate-500 group-hover:text-slate-800 shrink-0" strokeWidth={1.9} />
          {!collapsed && <span className="text-[13px]">Profile</span>}
        </button>

        {/* Logout Button */}
        <button
          type="button"
          onClick={onLogout}
          title={collapsed ? 'Logout' : undefined}
          className={`w-full flex items-center gap-3 px-3 py-2.5 sm:py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer group text-left min-h-[42px] sm:min-h-[38px] ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <LogOut className="w-4 h-4 text-red-500 group-hover:text-red-700 shrink-0" strokeWidth={1.9} />
          {!collapsed && <span className="text-[13px]">Logout</span>}
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
