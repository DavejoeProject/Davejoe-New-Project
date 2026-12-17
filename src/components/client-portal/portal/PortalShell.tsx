import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  Briefcase,
  Layers,
  Palette,
  Calendar,
  Image as ImageIcon,
  FileText,
  GitBranch,
  CreditCard,
  MessageSquareWarning,
  MessagesSquare,
  Compass,
  ShieldCheck,
  HeartHandshake,
  FolderOpen,
  Users,
  Menu,
  X,
  LogOut,
  Building2,
  ChevronRight,
  Route,
  UserCheck,
  Inbox,
  Send,
  ClipboardList,
} from 'lucide-react';
import { NotificationBell } from '../../common/NotificationBell';
import { ContextualQuestionHint } from '../../help/ContextualHintDock';
import { AppNotification } from '../../../services/notificationService';
import {
  PortalProjectSummary,
  ClientProjectAccess,
} from '../../../services/clientPortalService';
import {
  PortalNavSection,
  isCommercialDeliveryModel,
} from './portalTypes';
import { ClientDashboardProfile } from '../../../lib/clientDesignation';
import { ExtendedPortalWorkflowBundle } from '../../../services/clientPortalWorkflowService';

interface NavGroup {
  label: string;
  items: {
    id: PortalNavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }[];
}

interface PortalShellProps {
  activeSection: PortalNavSection;
  onSelectSection: (section: PortalNavSection) => void;
  projects: PortalProjectSummary[];
  selectedProjectId: string;
  selectedProject: PortalProjectSummary | undefined;
  onSelectProject: (projectId: string) => Promise<void>;
  dashboardProfile: ClientDashboardProfile;
  activeAccess: ClientProjectAccess | null;
  extended: ExtendedPortalWorkflowBundle;
  pendingVariationsCount: number;
  openRequestsCount: number;
  unreadNotificationsCount?: number;
  actorName: string;
  actorEmail: string;
  canAccessPortfolio: boolean;
  onOpenProfileModal: () => void;
  onSignOut: () => Promise<void>;
  onBrandClick: () => void;
  onNavigateNotification?: (notification: AppNotification) => boolean;
  children: React.ReactNode;
}

export const PortalShell: React.FC<PortalShellProps> = ({
  activeSection,
  onSelectSection,
  projects,
  selectedProjectId,
  selectedProject,
  onSelectProject,
  dashboardProfile,
  extended,
  pendingVariationsCount,
  openRequestsCount,
  actorName,
  actorEmail,
  canAccessPortfolio,
  onOpenProfileModal,
  onSignOut,
  onBrandClick,
  onNavigateNotification,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isCorpModel = isCommercialDeliveryModel(selectedProject?.project_delivery_model);
  const cap = dashboardProfile.capabilities;
  const openRfisCount = extended.rfis.filter((r) => r.status === 'open').length;

  const navGroups = useMemo<NavGroup[]>(() => {
    const dashboardItems: NavGroup['items'] = [];

    if (isCorpModel && (cap.canViewCommercial || cap.canViewFinancials)) {
      dashboardItems.push({
        id: 'commercial',
        label: 'Commercial dashboard',
        icon: Briefcase,
      });
    }

    dashboardItems.push({
      id: 'overview',
      label: 'Project overview',
      icon: LayoutGrid,
    });

    dashboardItems.push({
      id: 'journey',
      label: 'Client journey',
      icon: Route,
    });

    dashboardItems.push({
      id: 'shared_items',
      label: 'Shared with you',
      icon: ClipboardList,
    });

    if (canAccessPortfolio || projects.length > 1) {
      dashboardItems.push({
        id: 'portfolio',
        label: 'Company portfolio',
        icon: Building2,
      });
    }

    const projectInfoItems: NavGroup['items'] = [
      { id: 'work_packages', label: 'Work packages', icon: Layers },
      { id: 'verified_evidence', label: 'Project Progress & Site Updates', icon: ShieldCheck },
      { id: 'brief', label: 'Brief & selections', icon: Palette },
      { id: 'schedule', label: 'Schedule & updates', icon: Calendar },
      { id: 'media', label: 'Photos & videos', icon: ImageIcon },
    ];

    const agreementItems: NavGroup['items'] = [];
    if (cap.canViewCommercial) {
      agreementItems.push({ id: 'quotations', label: 'Quotation & contract', icon: FileText });
    }
    if (cap.canViewCommercial || cap.canApproveVariations || cap.canViewFinancials || !cap.isReadOnly) {
      agreementItems.push({
        id: 'variations',
        label: 'Changes & approvals',
        icon: GitBranch,
        badgeCount: pendingVariationsCount > 0 ? pendingVariationsCount : undefined,
      });
    }
    if (
      cap.canViewFinancials &&
      (!cap.hideSubcontractPricing || cap.canApprovePayments || !isCorpModel)
    ) {
      agreementItems.push({ id: 'finance', label: 'Finance & payments', icon: CreditCard });
    }

    const commItems: NavGroup['items'] = [
      {
        id: 'requests',
        label: 'Requests & complaints',
        icon: MessageSquareWarning,
        badgeCount: openRequestsCount > 0 ? openRequestsCount : undefined,
      },
      { id: 'report_concern', label: 'Report a concern', icon: Send },
      { id: 'my_submissions', label: 'My submissions', icon: Inbox },
      { id: 'messages', label: 'Messages & visits', icon: MessagesSquare },
    ];
    if (isCorpModel || cap.canApproveSpecifications || cap.canAcknowledgeCompletions) {
      commItems.push({
        id: 'coordination',
        label: 'RFIs & instructions',
        icon: Compass,
        badgeCount: openRfisCount > 0 ? openRfisCount : undefined,
      });
    }

    const completionItems: NavGroup['items'] = [
      { id: 'completions', label: 'Areas & handover', icon: ShieldCheck },
      { id: 'care', label: 'Aftercare & feedback', icon: HeartHandshake },
      { id: 'files', label: 'Files & records', icon: FolderOpen },
      { id: 'team', label: 'People & authority', icon: Users },
    ];

    const groups: NavGroup[] = [
      { label: 'Dashboard', items: dashboardItems },
      { label: 'Project Info', items: projectInfoItems },
    ];
    if (agreementItems.length > 0) {
      groups.push({ label: 'Agreements & Finance', items: agreementItems });
    }
    groups.push(
      { label: 'Communication', items: commItems },
      { label: 'Completion & Governance', items: completionItems }
    );
    return groups;
  }, [
    isCorpModel,
    cap,
    canAccessPortfolio,
    projects.length,
    pendingVariationsCount,
    openRequestsCount,
    openRfisCount,
  ]);

  const activeItemLabel = useMemo(() => {
    for (const g of navGroups) {
      const match = g.items.find((i) => i.id === activeSection);
      if (match) return match.label;
    }
    return 'Project overview';
  }, [navGroups, activeSection]);

  const initials = useMemo(() => {
    const parts = actorName.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'DJ';
    return parts
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
  }, [actorName]);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#fcfcf9] text-[#1d231e]">
      {/* Brand Header */}
      <div className="h-[69px] px-5 flex items-center justify-between border-b border-[#e5e7dd] shrink-0">
        <button
          type="button"
          onClick={() => {
            onBrandClick();
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer group"
        >
          <span className="w-8 h-8 rounded-[9px] bg-[#22372a] flex items-center justify-center shrink-0 shadow-xs">
            <span className="w-3 h-3 rounded-xs bg-[#18b892] inline-block" />
          </span>
          <span className="min-w-0">
            <strong className="block text-[14px] font-bold tracking-tight text-[#1d231e] group-hover:text-[#22372a]">
              Davejoe Interiors
            </strong>
            <span className="block text-[11px] font-medium text-[#646b65]">
              Client &amp; Partner Portal
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 custom-scrollbar">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="px-3 mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#646b65]">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeSection === item.id ||
                  (item.id === 'brief' &&
                    (activeSection === 'specifications' || activeSection === 'prework')) ||
                  (item.id === 'schedule' && activeSection === 'progress');

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#edf2e8] text-[#22372a] font-semibold'
                        : 'text-[#4c564f] hover:bg-[#f2f3ed] hover:text-[#1d231e]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#18b892]' : 'text-[#646b65]'
                      }`}
                    />
                    <span className="flex-1 text-left truncate">{item.label}</span>
                    {item.badgeCount !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-[#f7efe1] text-[#805b2a] border border-[#e5d5ba]">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Designation Card */}
      <div className="p-3.5 border-t border-[#e5e7dd] bg-[#f8f8f4]">
        <button
          type="button"
          onClick={() => {
            onOpenProfileModal();
            setMobileMenuOpen(false);
          }}
          className="w-full text-left p-2.5 rounded-[10px] bg-white border border-[#e5e7dd] hover:border-[#cdd4c4] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-[#edf2e8] text-[#22372a] text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#1d231e] truncate">{actorName}</p>
              <p className="text-[11px] text-[#646b65] truncate">
                {dashboardProfile.designationLabel}
              </p>
            </div>
            <UserCheck className="w-3.5 h-3.5 text-[#18b892] shrink-0" />
          </div>
          {cap.hasActiveDelegations && (
            <p className="mt-1.5 text-[10px] font-semibold text-[#149f7e]">
              Active delegated authority in effect
            </p>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f8f8f4] text-[#1d231e] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-[250px] shrink-0 border-r border-[#e5e7dd] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Out Sidebar + Backdrop */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#17201a]/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full border-r border-[#e5e7dd] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar (69px matching mockup) */}
        <header className="sticky top-0 z-30 h-[69px] bg-[#fcfcf9]/95 backdrop-blur border-b border-[#e5e7dd] px-4 sm:px-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-[9px] border border-[#e5e7dd] bg-white text-[#1d231e] hover:bg-[#f2f3ed] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#646b65] min-w-0">
              <span className="font-medium text-[#4c564f]">Portal</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#a0a79d]" />
              <span className="font-semibold text-[#1d231e] truncate">{activeItemLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Project Switcher */}
            {projects.length > 1 ? (
              <select
                aria-label="Select authorized project"
                value={selectedProjectId}
                onChange={(e) => onSelectProject(e.target.value)}
                className="h-9 max-w-[180px] sm:max-w-[260px] px-3 rounded-[9px] border border-[#d6d9ce] bg-white text-xs font-semibold text-[#1d231e] focus:outline-none focus:border-[#18b892]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} · {p.name}
                  </option>
                ))}
              </select>
            ) : selectedProject ? (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border border-[#e5e7dd] bg-white text-xs font-mono text-[#4c564f]">
                {selectedProject.project_code}
              </span>
            ) : null}

            <ContextualQuestionHint variant="header" hintId="client-portal" title="Open Client Portal guide" />

            {/* Real-time Notification Bell */}
            <NotificationBell onNavigateNotification={onNavigateNotification} />

            {/* Profile / Preferences Trigger */}
            <button
              type="button"
              onClick={onOpenProfileModal}
              title={actorEmail}
              className="hidden sm:inline-flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-full border border-[#e5e7dd] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-[#22372a] text-white text-[10px] font-bold flex items-center justify-center">
                {initials}
              </span>
              <span className="max-w-[120px] truncate">{actorName}</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[9px] border border-[#e5e7dd] bg-white hover:bg-[#f2f3ed] text-xs font-medium text-[#4c564f] cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Scroll Content */}
        <main className="flex-1 max-w-[1260px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
};
