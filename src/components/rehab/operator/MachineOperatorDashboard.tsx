import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Factory,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { getRouteForRole } from '../../../services/authService';
import { RehabOperatorService, RehabOperatorSnapshot } from '../../../services/rehabOperatorService';
import { NotificationBell } from '../../common/NotificationBell';
import { ContextualQuestionHint } from '../../help/ContextualHintDock';
import {
  OperatorMaterialRequestsModule,
  OperatorOverviewModule,
  ProductionJobsQueueModule,
} from './OperatorModulesTop';
import {
  BatchExecutionModule,
  MachineMaintenanceModule,
  QcHandoverSafetyModule,
} from './OperatorModulesBottom';

type OperatorTab =
  | 'overview'
  | 'jobs'
  | 'materials'
  | 'execution'
  | 'machines'
  | 'qc-safety';

const OPERATOR_NAV: Array<{
  id: OperatorTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Floor Overview', shortLabel: 'Overview', icon: LayoutDashboard },
  { id: 'jobs', label: 'Jobs Queue & BOM', shortLabel: 'Jobs', icon: Factory },
  { id: 'materials', label: 'Material Requests & Handover', shortLabel: 'Handover', icon: Package },
  { id: 'execution', label: 'Batch Execution & QC Hold', shortLabel: 'Batch', icon: FlaskConical },
  { id: 'machines', label: 'Machines & Downtime', shortLabel: 'Machines', icon: Wrench },
  { id: 'qc-safety', label: 'QC Handover & HSE Safety', shortLabel: 'QC & HSE', icon: ShieldCheck },
];

function resolveOperatorTab(pathname: string): OperatorTab {
  const suffix = pathname.replace(/^\/rehab\/operator\/?/, '').split('/')[0];
  const matched = OPERATOR_NAV.find((n) => n.id === suffix);
  return matched ? matched.id : 'overview';
}

export const MachineOperatorDashboard: React.FC = () => {
  const { user, profile, currentRoleKey, hasCompanyAccess, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<OperatorTab>(() => resolveOperatorTab(location.pathname));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<RehabOperatorSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const canReturnToDavejoe =
    (currentRoleKey === 'management' || currentRoleKey === 'executive_director') &&
    hasCompanyAccess('davejoe_interiors');

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    const data = await RehabOperatorService.loadSnapshot();
    setSnapshot(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    setActiveTab(resolveOperatorTab(location.pathname));
  }, [location.pathname]);

  const handleSelectTab = (tab: OperatorTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    navigate(tab === 'overview' ? '/rehab/operator' : `/rehab/operator/${tab}`);
  };

  const handleBanner = (type: 'success' | 'error', msg: string) => {
    setBanner({ type, msg });
    window.setTimeout(() => {
      setBanner((prev) => (prev?.msg === msg ? null : prev));
    }, 6000);
  };

  const userName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    'Machine Operator';
  const pendingAckCount =
    snapshot?.handoverRequests.filter((h) => h.status === 'issued_pending_ack').length || 0;
  const openDiscrepancyCount =
    snapshot?.handoverDiscrepancies.filter((d) => d.status === 'open').length || 0;
  const qcHoldCount =
    snapshot?.finishedBatches.filter((b) => b.stock_status === 'qc_hold').length || 0;

  return (
    <div className="min-h-screen flex bg-[#f4f7f6] text-slate-900 pb-20 lg:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-68 shrink-0 bg-slate-950 text-slate-200 flex-col justify-between border-r border-slate-800">
        <div>
          <div className="h-16 px-5 border-b border-slate-800 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <Gauge className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold tracking-wider uppercase text-white truncate">Rehab Global Ltd</p>
              <p className="text-[11px] text-amber-400 font-semibold truncate">Manufacturing Floor</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {OPERATOR_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'bg-[#18b892] text-slate-950 font-bold shadow-xs'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate flex-1">{item.label}</span>
                  {item.id === 'materials' && (pendingAckCount > 0 || openDiscrepancyCount > 0) && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-500 text-white rounded-sm">
                      {pendingAckCount + openDiscrepancyCount}
                    </span>
                  )}
                  {item.id === 'qc-safety' && qcHoldCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-slate-950 rounded-sm">
                      {qcHoldCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <div className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2 text-[11px] text-amber-300">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Floor Mode • QC Hold Active</span>
          </div>
          {canReturnToDavejoe && (
            <button
              type="button"
              onClick={() => navigate(getRouteForRole(currentRoleKey))}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Davejoe Command Centre
            </button>
          )}
          <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800">
            <p className="text-xs font-bold text-white truncate">{userName}</p>
            <p className="text-[11px] text-amber-400 truncate">Machine Operator</p>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-rose-400 hover:bg-rose-950/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 bg-slate-950 text-white h-full flex flex-col justify-between p-4 z-10 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <span className="font-bold text-sm">Rehab Global — Operator</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="min-h-[44px] min-w-[44px] flex items-center justify-center">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1.5">
                {OPERATOR_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold ${
                        activeTab === item.id ? 'bg-[#18b892] text-slate-950 font-bold' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2 pt-4 border-t border-slate-800">
              {canReturnToDavejoe && (
                <button
                  type="button"
                  onClick={() => navigate(getRouteForRole(currentRoleKey))}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-slate-200 border border-slate-700 rounded-lg"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Davejoe Command Centre
                </button>
              )}
              <button
                type="button"
                onClick={() => logout()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 text-xs font-bold text-rose-400 border border-rose-900/50 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700"
              aria-label="Open operator menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-slate-900 text-emerald-400 rounded-sm">
                  Entity: Rehab Global
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold uppercase bg-amber-900 text-amber-100 rounded-sm">
                  <Lock className="w-3 h-3" />
                  QC HOLD Enforced
                </span>
                {snapshot?.mode === 'demo' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded-sm">
                    <Database className="w-3 h-3" />
                    DEMO DATA (Read-Only)
                  </span>
                )}
              </div>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate mt-0.5">
                Machine Operator &amp; Paint Production Console
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ContextualQuestionHint variant="header" hintId="rehab-isolation" title="Open Machine Operator guide" />
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <NotificationBell />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto space-y-5">
          {snapshot?.mode === 'demo' && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5 text-xs">
              <Database className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">DEMO DATA (Read-Only Preview Mode)</p>
                <p className="text-amber-800">
                  {snapshot.demoReason} Production floor views show verified sample data; RPC submissions fail closed without modifying browser storage.
                </p>
              </div>
            </div>
          )}

          {banner && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{banner.msg}</span>
              </div>
              <button type="button" onClick={() => setBanner(null)} className="text-slate-500 min-h-[36px] min-w-[36px] flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loading || !snapshot ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
              <div className="w-8 h-8 border-2 border-[#18b892]/20 border-t-[#18b892] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs font-semibold text-slate-500">Loading Rehab Global Operator Console...</p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OperatorOverviewModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                  onJumpTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {activeTab === 'jobs' && (
                <ProductionJobsQueueModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                  onJumpTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {activeTab === 'materials' && (
                <OperatorMaterialRequestsModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                  onJumpTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {activeTab === 'execution' && (
                <BatchExecutionModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}

              {activeTab === 'machines' && (
                <MachineMaintenanceModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}

              {activeTab === 'qc-safety' && (
                <QcHandoverSafetyModule
                  snapshot={snapshot}
                  actorId={user?.id}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Tablet / Mobile Sticky Touch Bottom Navigation */}
      <nav
        aria-label="Operator quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 bg-slate-950 border-t border-slate-800 px-1.5 py-1.5 grid grid-cols-6 gap-1 z-30"
      >
        {OPERATOR_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-semibold transition-colors ${
                isActive ? 'bg-[#18b892] text-slate-950 font-bold' : 'text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default MachineOperatorDashboard;
