import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Factory,
  FileBarChart,
  FlaskConical,
  Headphones,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  X,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { getRouteForRole } from '../../../services/authService';
import { RehabInventoryCsService, RehabInventoryCsSnapshot } from '../../../services/rehabInventoryCsService';
import { NotificationBell } from '../../common/NotificationBell';
import { ContextualQuestionHint } from '../../help/ContextualHintDock';
import { formatNaira } from '../../../services/materialsService';
import {
  FinishedGoodsView,
  HandoverDiscrepanciesView,
  RawMaterialsView,
  StockMovementsView,
} from './InventoryCsOperationsViews';
import {
  CommercialCsView,
  DavejoeIntercompanyView,
  PurchaseRequisitionsView,
  RehabReportsView,
} from './InventoryCsCommercialViews';

type InventoryCsTab =
  | 'overview'
  | 'raw-materials'
  | 'finished-goods'
  | 'movements'
  | 'handovers'
  | 'commercial'
  | 'davejoe-orders'
  | 'procurement'
  | 'reports';

const NAV_ITEMS: Array<{ id: InventoryCsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'raw-materials', label: 'Raw Materials & Lots', icon: FlaskConical },
  { id: 'finished-goods', label: 'Finished Goods & QC Hold', icon: PackageCheck },
  { id: 'movements', label: 'Stock Movements Ledger', icon: History },
  { id: 'handovers', label: 'Handovers & Discrepancies', icon: ClipboardCheck },
  { id: 'commercial', label: 'Commercial Orders & CS', icon: Headphones },
  { id: 'davejoe-orders', label: 'Davejoe Internal Orders', icon: ArrowRightLeft },
  { id: 'procurement', label: 'Purchase Requisitions', icon: ShoppingCart },
  { id: 'reports', label: '15 Standard Reports', icon: FileBarChart },
];

function resolveTabFromPath(pathname: string): InventoryCsTab {
  const suffix = pathname.replace(/^\/rehab\/inventory-service\/?/, '').split('/')[0];
  const matched = NAV_ITEMS.find((n) => n.id === suffix);
  return matched ? matched.id : 'overview';
}

export const FactoryInventoryCsDashboard: React.FC = () => {
  const { user, profile, currentRoleKey, hasPermission, hasCompanyAccess, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<InventoryCsTab>(() => resolveTabFromPath(location.pathname));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<RehabInventoryCsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const canApprovePR =
    currentRoleKey === 'management' ||
    currentRoleKey === 'executive_director' ||
    hasPermission('rehab.purchase_reqs.approve');

  const canReturnToDavejoe =
    (currentRoleKey === 'management' || currentRoleKey === 'executive_director') &&
    hasCompanyAccess('davejoe_interiors');

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    const data = await RehabInventoryCsService.loadSnapshot();
    setSnapshot(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    setActiveTab(resolveTabFromPath(location.pathname));
  }, [location.pathname]);

  const handleSelectTab = (tab: InventoryCsTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    navigate(tab === 'overview' ? '/rehab/inventory-service' : `/rehab/inventory-service/${tab}`);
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
    'Factory Officer';

  // Computed KPI metrics
  const rawMaterialValue =
    snapshot?.rawMaterials.reduce((acc, m) => acc + Number(m.current_stock || 0) * Number(m.unit_cost || 0), 0) || 0;
  const finishedStockUnits = snapshot?.paintProducts.reduce((acc, p) => acc + Number(p.current_stock || 0), 0) || 0;
  const lowStockCount =
    (snapshot?.rawMaterials.filter((m) => m.current_stock <= m.reorder_level).length || 0) +
    (snapshot?.paintProducts.filter((p) => p.current_stock <= p.reorder_level).length || 0);
  const qcHoldCount = snapshot?.finishedBatches.filter((b) => b.stock_status === 'qc_hold').length || 0;
  const readyAcceptCount = snapshot?.finishedBatches.filter((b) => b.stock_status === 'available').length || 0;
  const openDiscrepancyCount = snapshot?.handoverDiscrepancies.filter((d) => d.status === 'open').length || 0;
  const openTicketsCount = snapshot?.tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length || 0;
  const pendingDavejoeCount =
    snapshot?.intercompanyRequisitions.filter((r) => ['requested', 'approved', 'reserved'].includes(r.status)).length || 0;

  return (
    <div className="min-h-screen flex bg-[#f4f7f6] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-68 shrink-0 bg-slate-950 text-slate-200 flex-col justify-between border-r border-slate-800">
        <div>
          <div className="h-16 px-5 border-b border-slate-800 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#18b892] text-slate-950 flex items-center justify-center shrink-0">
              <Factory className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold tracking-wider uppercase text-white truncate">Rehab Global Ltd</p>
              <p className="text-[11px] text-emerald-400 font-semibold truncate">Inventory &amp; CS Control</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'bg-[#18b892] text-slate-950 font-bold shadow-xs'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate flex-1">{item.label}</span>
                  {item.id === 'handovers' && openDiscrepancyCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-rose-500 text-white rounded-sm">
                      {openDiscrepancyCount}
                    </span>
                  )}
                  {item.id === 'finished-goods' && readyAcceptCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-500 text-white rounded-sm">
                      {readyAcceptCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          {canReturnToDavejoe && (
            <button
              type="button"
              onClick={() => navigate(getRouteForRole(currentRoleKey))}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Davejoe Command Centre
            </button>
          )}
          <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800">
            <p className="text-xs font-bold text-white truncate">{userName}</p>
            <p className="text-[11px] text-emerald-400 truncate">Factory Inventory &amp; CS</p>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-rose-400 hover:bg-rose-950/40 cursor-pointer"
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
                <span className="font-bold text-sm">Rehab Global — Inventory &amp; CS</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold ${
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
            <button
              type="button"
              onClick={() => logout()}
              className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 text-xs font-bold text-rose-400 border border-rose-900/50 rounded-lg"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Industrial Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-slate-900 text-emerald-400 rounded-sm">
                  Entity: Rehab Global
                </span>
                {snapshot?.mode === 'demo' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded-sm">
                    <Database className="w-3 h-3" />
                    DEMO DATA (Read-Only)
                  </span>
                )}
              </div>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate mt-0.5">
                Factory Inventory &amp; Customer Service Command Centre
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ContextualQuestionHint variant="header" hintId="rehab-isolation" title="Open Rehab Inventory & CS guide" />
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <NotificationBell />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto space-y-5">
          {/* Explicit Read-Only Demo Banner when DB is unconfigured or pending migration */}
          {snapshot?.mode === 'demo' && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2.5">
                <Database className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">DEMO DATA (Read-Only Preview Mode)</p>
                  <p className="text-amber-800">
                    {snapshot.demoReason} Operational views display deterministic sample data; write actions &amp; RPCs fail closed with zero browser storage mutations.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Action Feedback Banner */}
          {banner && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                <span>{banner.msg}</span>
              </div>
              <button type="button" onClick={() => setBanner(null)} className="text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loading || !snapshot ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
              <div className="w-8 h-8 border-2 border-[#18b892]/20 border-t-[#18b892] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs font-semibold text-slate-500">Loading Rehab Global Inventory &amp; Commercial workspace...</p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Top KPI Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                      <span className="text-[11px] font-bold uppercase text-slate-400">Raw Material Stock Value</span>
                      <p className="text-xl font-extrabold font-mono text-slate-900 mt-1">{formatNaira(rawMaterialValue)}</p>
                      <p className="text-[11px] text-slate-500 mt-1">{snapshot.rawMaterials.length} tracked SKUs</p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                      <span className="text-[11px] font-bold uppercase text-slate-400">Available Finished Paint</span>
                      <p className="text-xl font-extrabold font-mono text-emerald-700 mt-1">{finishedStockUnits} buckets</p>
                      <p className="text-[11px] text-slate-500 mt-1">{readyAcceptCount} QC-released batch(es) ready to accept</p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                      <span className="text-[11px] font-bold uppercase text-slate-400">Batches in QC HOLD</span>
                      <p className="text-xl font-extrabold font-mono text-amber-700 mt-1">{qcHoldCount}</p>
                      <p className="text-[11px] text-slate-500 mt-1">Blocked from sale until QC release</p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                      <span className="text-[11px] font-bold uppercase text-slate-400">Open Discrepancies / CS</span>
                      <p className="text-xl font-extrabold font-mono text-rose-700 mt-1">
                        {openDiscrepancyCount} / {openTicketsCount}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {pendingDavejoeCount} Davejoe order(s) awaiting transfer
                      </p>
                    </div>
                  </div>

                  {/* Critical Custody Watch: 250/250/245/5kg Discrepancy & Low Stock */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="bg-white rounded-xl border border-rose-200 p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="w-5 h-5 text-rose-600" />
                          <h3 className="text-sm font-bold text-slate-900">Active Material Handover Discrepancy Queue</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectTab('handovers')}
                          className="text-xs font-bold text-[#18b892] hover:underline cursor-pointer"
                        >
                          Open Handovers →
                        </button>
                      </div>
                      {snapshot.handoverDiscrepancies.slice(0, 2).map((d) => (
                        <div key={d.id} className="p-3 rounded-lg bg-rose-50/70 border border-rose-100 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-slate-900">{d.request_number} • {d.job_number}</span>
                            <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-rose-600 text-white rounded-sm">
                              -{d.discrepancy_qty} {d.unit_of_measure}
                            </span>
                          </div>
                          <p className="font-semibold text-slate-800">{d.raw_material_name}</p>
                          <p className="text-slate-600">
                            Requested: <strong>{d.requested_qty}{d.unit_of_measure}</strong> • Issued:{' '}
                            <strong>{d.issued_qty}{d.unit_of_measure}</strong> • Operator Acknowledged:{' '}
                            <strong>{d.acknowledged_qty}{d.unit_of_measure}</strong>
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5 text-amber-600" />
                          <h3 className="text-sm font-bold text-slate-900">Reorder Alerts &amp; Pending Actions ({lowStockCount})</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectTab('procurement')}
                          className="text-xs font-bold text-[#18b892] hover:underline cursor-pointer"
                        >
                          Raise PR →
                        </button>
                      </div>
                      <div className="space-y-2 text-xs">
                        {snapshot.rawMaterials
                          .filter((m) => m.current_stock <= m.reorder_level)
                          .map((m) => (
                            <div key={m.id} className="flex items-center justify-between p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                              <div>
                                <p className="font-bold text-slate-900">{m.name}</p>
                                <p className="text-[11px] text-amber-800">
                                  Available: {m.current_stock} {m.unit_of_measure} (Reorder: {m.reorder_level})
                                </p>
                              </div>
                              <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-amber-200 text-amber-900 rounded-sm">
                                Low Raw Mat
                              </span>
                            </div>
                          ))}
                        {snapshot.paintProducts
                          .filter((p) => p.current_stock <= p.reorder_level)
                          .map((p) => (
                            <div key={p.id} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div>
                                <p className="font-bold text-slate-900">{p.name}</p>
                                <p className="text-[11px] text-slate-600">
                                  Finished Stock: {p.current_stock} (Reorder: {p.reorder_level})
                                </p>
                              </div>
                              <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-rose-100 text-rose-800 rounded-sm">
                                Low Finished
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'raw-materials' && (
                <RawMaterialsView snapshot={snapshot} actorId={user?.id} onRefresh={() => loadData(true)} onBanner={handleBanner} />
              )}

              {activeTab === 'finished-goods' && (
                <FinishedGoodsView snapshot={snapshot} actorId={user?.id} onRefresh={() => loadData(true)} onBanner={handleBanner} />
              )}

              {activeTab === 'movements' && <StockMovementsView snapshot={snapshot} />}

              {activeTab === 'handovers' && (
                <HandoverDiscrepanciesView snapshot={snapshot} actorId={user?.id} onRefresh={() => loadData(true)} onBanner={handleBanner} />
              )}

              {activeTab === 'commercial' && (
                <CommercialCsView
                  snapshot={snapshot}
                  actorId={user?.id}
                  canApprovePR={canApprovePR}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}

              {activeTab === 'davejoe-orders' && (
                <DavejoeIntercompanyView
                  snapshot={snapshot}
                  actorId={user?.id}
                  canApprovePR={canApprovePR}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}

              {activeTab === 'procurement' && (
                <PurchaseRequisitionsView
                  snapshot={snapshot}
                  actorId={user?.id}
                  canApprovePR={canApprovePR}
                  onRefresh={() => loadData(true)}
                  onBanner={handleBanner}
                />
              )}

              {activeTab === 'reports' && <RehabReportsView snapshot={snapshot} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
