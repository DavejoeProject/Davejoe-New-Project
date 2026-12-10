import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FlaskConical,
  History,
  Lock,
  PackageCheck,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { RehabInventoryCsService, RehabInventoryCsSnapshot } from '../../../services/rehabInventoryCsService';
import { formatNaira } from '../../../services/materialsService';

interface ViewSharedProps {
  snapshot: RehabInventoryCsSnapshot;
  actorId?: string;
  onRefresh: () => Promise<void>;
  onBanner: (type: 'success' | 'error', msg: string) => void;
}

// ----------------------------------------------------------------------------
// 1. RAW MATERIALS & LOTS VIEW
// ----------------------------------------------------------------------------
export const RawMaterialsView: React.FC<ViewSharedProps> = ({ snapshot, onRefresh, onBanner }) => {
  const [search, setSearch] = useState('');
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [selectedMatId, setSelectedMatId] = useState(snapshot.rawMaterials[0]?.id || '');
  const [supplierId, setSupplierId] = useState(snapshot.suppliers[0]?.id || '');
  const [lotNumber, setLotNumber] = useState('');
  const [quantity, setQuantity] = useState(250);
  const [unitCost, setUnitCost] = useState(0);
  const [expiryDate, setExpiryDate] = useState('');
  const [deliveryNoteRef, setDeliveryNoteRef] = useState('');
  const [quarantine, setQuarantine] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = snapshot.rawMaterials.filter(
    (m) =>
      !search.trim() ||
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.sku.toLowerCase().includes(search.toLowerCase()) ||
      m.category.toLowerCase().includes(search.toLowerCase())
  );

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const res = await RehabInventoryCsService.receiveRawMaterial(snapshot.mode, {
      rawMaterialId: selectedMatId,
      supplierId: supplierId || undefined,
      lotNumber: lotNumber.trim(),
      quantity,
      unitCost,
      expiryDate: expiryDate || undefined,
      deliveryNoteRef: deliveryNoteRef.trim() || undefined,
      quarantine,
      notes: notes.trim() || undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner('success', `Raw material delivery received (${res.reference || lotNumber}).`);
      setReceiveOpen(false);
      setLotNumber('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to receive raw material.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Raw Materials &amp; Packaging Inventory</h2>
          <p className="text-xs text-slate-500">Lot-tracked pigments, binders, fillers, additives, and containers with quarantine controls.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              RehabInventoryCsService.exportCsv(
                'rehab_raw_materials.csv',
                ['SKU', 'Material', 'Category', 'UoM', 'Available', 'Reserved', 'Quarantined', 'Reorder Level', 'Location'],
                filtered.map((m) => [
                  m.sku,
                  m.name,
                  m.category,
                  m.unit_of_measure,
                  m.current_stock,
                  m.reserved_stock,
                  m.quarantined_stock,
                  m.reorder_level,
                  m.storage_location,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setReceiveOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg shadow-xs cursor-pointer"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            Receive Supplier Delivery
          </button>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search SKU, material name, or category..."
          className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#18b892]"
        />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">SKU / Material</th>
                <th className="px-4 py-3 font-bold">Category</th>
                <th className="px-4 py-3 font-bold text-right">Available</th>
                <th className="px-4 py-3 font-bold text-right">Reserved</th>
                <th className="px-4 py-3 font-bold text-right">Quarantined</th>
                <th className="px-4 py-3 font-bold text-right">Reorder</th>
                <th className="px-4 py-3 font-bold">Location &amp; Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((m) => {
                const isLow = m.current_stock <= m.reorder_level;
                return (
                  <tr key={m.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{m.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{m.sku}</p>
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600">{m.category}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                      {m.current_stock.toLocaleString()} {m.unit_of_measure}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-amber-700">
                      {m.reserved_stock.toLocaleString()} {m.unit_of_measure}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-700">
                      {m.quarantined_stock > 0 ? `${m.quarantined_stock} ${m.unit_of_measure}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500">
                      {m.reorder_level.toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-700">{m.storage_location}</p>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          isLow ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isLow ? 'Low Stock — Replenish' : 'Healthy Stock'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Material Lots Register */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Material Batch / Lot Expiry &amp; Quarantine Tracking</h3>
          <span className="text-[11px] font-semibold text-slate-500">{snapshot.rawMaterialLots.length} Active Lot(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-2.5 font-bold">Lot Number</th>
                <th className="px-4 py-2.5 font-bold">Material</th>
                <th className="px-4 py-2.5 font-bold text-right">Remaining / Received</th>
                <th className="px-4 py-2.5 font-bold">Expiry Date</th>
                <th className="px-4 py-2.5 font-bold">QC Status</th>
                <th className="px-4 py-2.5 font-bold">Inspection Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.rawMaterialLots.map((lot) => {
                const mat = snapshot.rawMaterials.find((r) => r.id === lot.raw_material_id);
                const isNearExpiry =
                  lot.expiry_date && new Date(lot.expiry_date).getTime() - Date.now() < 1000 * 60 * 60 * 24 * 30;
                return (
                  <tr key={lot.id}>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{lot.lot_number}</td>
                    <td className="px-4 py-2.5 text-slate-700">{mat?.name || lot.raw_material_id}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {lot.quantity_remaining} / {lot.quantity_received} {mat?.unit_of_measure || ''}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={isNearExpiry ? 'font-bold text-amber-700' : 'text-slate-600'}>
                        {lot.expiry_date || 'N/A'} {isNearExpiry ? '(Near Expiry)' : ''}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          lot.qc_status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : lot.qc_status === 'quarantined'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {lot.qc_status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{lot.inspection_notes || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Receive Raw Material Modal */}
      {receiveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Receive Raw Material Delivery</h3>
                <p className="text-xs text-slate-500">Creates supplier receipt, lot record, and immutable RM movement ledger entry.</p>
              </div>
              <button type="button" onClick={() => setReceiveOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleReceive} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Raw Material *</label>
                <select
                  value={selectedMatId}
                  onChange={(e) => setSelectedMatId(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {snapshot.rawMaterials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.sku} — {m.name} ({m.unit_of_measure})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier</label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="">Select Supplier</option>
                    {snapshot.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Lot Number *</label>
                  <input
                    type="text"
                    required
                    value={lotNumber}
                    onChange={(e) => setLotNumber(e.target.value)}
                    placeholder="e.g. LOT-TIO2-2612A"
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unit Cost (₦)</label>
                  <input
                    type="number"
                    min="0"
                    value={unitCost}
                    onChange={(e) => setUnitCost(Number(e.target.value))}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Note / Waybill Ref</label>
                <input
                  type="text"
                  value={deliveryNoteRef}
                  onChange={(e) => setDeliveryNoteRef(e.target.value)}
                  placeholder="Supplier delivery note number"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={quarantine}
                  onChange={(e) => setQuarantine(e.target.checked)}
                />
                <span className="font-semibold text-amber-900">Hold delivery in Quarantine pending QC inspection</span>
              </label>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Inspection Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setReceiveOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Recording...' : 'Confirm Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 2. FINISHED PAINT PRODUCTS & QC-RELEASE ACCEPTANCE VIEW
// ----------------------------------------------------------------------------
export const FinishedGoodsView: React.FC<ViewSharedProps> = ({ snapshot, onRefresh, onBanner }) => {
  const [acceptingBatchId, setAcceptingBatchId] = useState<string | null>(null);
  const [bayLocation, setBayLocation] = useState('Finished Goods Bay A1');

  const handleAcceptBatch = async (batchId: string, stockStatus: string) => {
    setAcceptingBatchId(batchId);
    const res = await RehabInventoryCsService.acceptFinishedBatch(snapshot.mode, {
      batchId,
      stockStatus,
      warehouseLocation: bayLocation,
    });
    setAcceptingBatchId(null);
    if (res.success) {
      onBanner('success', `Batch ${res.reference || ''} accepted into available finished paint inventory.`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Batch acceptance blocked.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Finished Paint Products &amp; QC-Released Batches</h2>
          <p className="text-xs text-slate-500">
            Batches remain blocked in <span className="font-bold text-amber-700">QC HOLD</span> until independent Technical QC release before acceptance into stock.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            RehabInventoryCsService.exportCsv(
              'rehab_finished_paint_catalogue.csv',
              ['SKU', 'Product', 'Category', 'Finish', 'Pack Size', 'Current Stock', 'Reorder Level', 'Unit Cost', 'Selling Price'],
              snapshot.paintProducts.map((p) => [
                p.sku,
                p.name,
                p.category,
                p.finish_type,
                p.pack_size,
                p.current_stock,
                p.reorder_level,
                p.unit_cost_price ?? 0,
                p.unit_selling_price ?? 0,
              ])
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export Finished Goods CSV
        </button>
      </div>

      {/* Finished Paint Catalogue Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {snapshot.paintProducts.map((p) => {
          const isLow = p.current_stock <= p.reorder_level;
          return (
            <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 shadow-2xs">
              <div className="flex items-start justify-between gap-2">
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-100 text-slate-700 rounded-sm">{p.sku}</span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                    isLow ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {isLow ? 'Reorder Alert' : 'Available'}
                </span>
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 leading-snug">{p.name}</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {p.brand_line} • {p.finish_type} • {p.pack_size}
                </p>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-end justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400">Available Stock</span>
                  <p className="text-xl font-bold font-mono text-slate-900">{p.current_stock}</p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-slate-400">List Price</span>
                  <p className="text-xs font-bold text-emerald-700">{formatNaira(Number(p.unit_selling_price || 0))}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Production Batches Lifecycle & QC Hold Acceptance Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Production Output Batches &amp; QC Hold Queue</h3>
            <p className="text-[11px] text-slate-500">Inventory Officers can ONLY accept batches with status "available" (QC Released).</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-semibold">Accept Bay:</span>
            <input
              type="text"
              value={bayLocation}
              onChange={(e) => setBayLocation(e.target.value)}
              className="h-8 px-2.5 bg-white border border-slate-200 rounded-md text-xs"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Batch / Job</th>
                <th className="px-4 py-3 font-bold">Product</th>
                <th className="px-4 py-3 font-bold text-right">Qty / Yield</th>
                <th className="px-4 py-3 font-bold">Stock Status</th>
                <th className="px-4 py-3 font-bold">QC Authority</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.finishedBatches.map((b) => {
                const blocked = b.stock_status === 'qc_hold' || b.stock_status === 'quarantined';
                const canAccept = b.stock_status === 'available';
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{b.batch_number}</p>
                      <p className="text-[11px] text-slate-500">{b.job_number}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{b.product_name}</p>
                      <p className="text-[11px] text-slate-500">{b.warehouse_location}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <p className="font-bold text-slate-900">
                        {b.approved_qty > 0 ? `${b.approved_qty} approved` : `${b.quantity_produced} produced`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Yield {b.yield_pct}%{b.reject_qty > 0 || b.rework_qty > 0 ? ` • Rej ${b.reject_qty} / Rew ${b.rework_qty}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          b.stock_status === 'qc_hold'
                            ? 'bg-amber-100 text-amber-900'
                            : b.stock_status === 'quarantined'
                            ? 'bg-rose-100 text-rose-800'
                            : b.stock_status === 'available'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {blocked && <Lock className="w-3 h-3" />}
                        {b.stock_status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {b.qc_inspected_by_name || 'Awaiting Independent QC Officer'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canAccept ? (
                        <button
                          type="button"
                          disabled={acceptingBatchId === b.id}
                          onClick={() => handleAcceptBatch(b.id, b.stock_status)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-md cursor-pointer disabled:opacity-50"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          {acceptingBatchId === b.id ? 'Accepting...' : 'Accept Into Stock'}
                        </button>
                      ) : b.stock_status === 'accepted' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Accepted
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAcceptBatch(b.id, b.stock_status)}
                          title="Blocked until QC releases batch"
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-500 font-semibold rounded-md cursor-not-allowed"
                        >
                          <Lock className="w-3 h-3" />
                          QC Blocked
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 3. IMMUTABLE STOCK MOVEMENTS LEDGER VIEW
// ----------------------------------------------------------------------------
export const StockMovementsView: React.FC<{ snapshot: RehabInventoryCsSnapshot }> = ({ snapshot }) => {
  const [ledgerType, setLedgerType] = useState<'raw' | 'finished'>('raw');

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Immutable Inventory Movements Ledger</h2>
          <p className="text-xs text-slate-500">Append-only audit trail protected by PostgreSQL immutability triggers.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLedgerType('raw')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
              ledgerType === 'raw' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            Raw Materials Ledger ({snapshot.rawMaterialMovements.length})
          </button>
          <button
            type="button"
            onClick={() => setLedgerType('finished')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
              ledgerType === 'finished' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            Finished Paint Ledger ({snapshot.finishedStockMovements.length})
          </button>
          <button
            type="button"
            onClick={() => {
              if (ledgerType === 'raw') {
                RehabInventoryCsService.exportCsv(
                  'rehab_raw_material_movements.csv',
                  ['Timestamp', 'Material', 'Lot', 'Type', 'Qty', 'Prev Stock', 'New Stock', 'Reference', 'Notes'],
                  snapshot.rawMaterialMovements.map((m) => [
                    m.created_at,
                    m.raw_material_name,
                    m.lot_number,
                    m.movement_type,
                    m.quantity,
                    m.previous_stock,
                    m.new_stock,
                    m.reference_id,
                    m.notes,
                  ])
                );
              } else {
                RehabInventoryCsService.exportCsv(
                  'rehab_finished_paint_movements.csv',
                  ['Timestamp', 'Product', 'SKU', 'Type', 'Qty', 'Prev Stock', 'New Stock', 'Reference', 'Customer/Project', 'Total Price'],
                  snapshot.finishedStockMovements.map((m) => [
                    m.created_at,
                    m.product_name,
                    m.product_sku,
                    m.movement_type,
                    m.quantity,
                    m.previous_stock,
                    m.new_stock,
                    m.reference_id,
                    m.customer_name,
                    m.total_price,
                  ])
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 bg-white rounded-lg text-slate-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          {ledgerType === 'raw' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-3 font-bold">Date / Ref</th>
                  <th className="px-4 py-3 font-bold">Raw Material &amp; Lot</th>
                  <th className="px-4 py-3 font-bold">Movement</th>
                  <th className="px-4 py-3 font-bold text-right">Qty Change</th>
                  <th className="px-4 py-3 font-bold text-right">Balance (Prev → New)</th>
                  <th className="px-4 py-3 font-bold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.rawMaterialMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{m.reference_id || '—'}</p>
                      <p className="text-[11px] text-slate-500">{new Date(m.created_at).toLocaleString()}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{m.raw_material_name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{m.lot_number || 'No lot ref'}</p>
                    </td>
                    <td className="px-4 py-3 uppercase text-[10px] font-bold text-slate-700">{m.movement_type.replace('_', ' ')}</td>
                    <td className={`px-4 py-3 text-right font-mono font-bold ${m.quantity < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {m.previous_stock} → <span className="font-bold text-slate-900">{m.new_stock}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{m.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-3 font-bold">Date / Ref</th>
                  <th className="px-4 py-3 font-bold">Paint Product</th>
                  <th className="px-4 py-3 font-bold">Type</th>
                  <th className="px-4 py-3 font-bold text-right">Qty</th>
                  <th className="px-4 py-3 font-bold text-right">Balance (Prev → New)</th>
                  <th className="px-4 py-3 font-bold">Counterparty / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.finishedStockMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{m.reference_id || '—'}</p>
                      <p className="text-[11px] text-slate-500">{new Date(m.created_at).toLocaleString()}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{m.product_name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{m.product_sku}</p>
                    </td>
                    <td className="px-4 py-3 uppercase text-[10px] font-bold text-slate-700">{m.movement_type.replace(/_/g, ' ')}</td>
                    <td className={`px-4 py-3 text-right font-mono font-bold ${m.quantity < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {m.previous_stock} → <span className="font-bold text-slate-900">{m.new_stock}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {m.customer_name ? <p className="font-semibold text-slate-800">{m.customer_name}</p> : null}
                      <p>{m.notes || '—'}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 4. MATERIAL HANDOVER REQUESTS & DISCREPANCIES VIEW
// ----------------------------------------------------------------------------
export const HandoverDiscrepanciesView: React.FC<ViewSharedProps> = ({ snapshot, actorId, onRefresh, onBanner }) => {
  const [issuingRequestId, setIssuingRequestId] = useState<string | null>(null);
  const [issueQty, setIssueQty] = useState<number>(0);
  const [selectedLotId, setSelectedLotId] = useState<string>('');
  const [issueNotes, setIssueNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeIssueReq = snapshot.handoverRequests.find((r) => r.id === issuingRequestId);
  const eligibleLots = activeIssueReq
    ? snapshot.rawMaterialLots.filter(
        (l) => l.raw_material_id === activeIssueReq.raw_material_id && l.qc_status === 'approved' && l.quantity_remaining > 0
      )
    : [];

  const openIssueModal = (reqId: string, remainingQty: number, matId: string) => {
    const firstLot = snapshot.rawMaterialLots.find(
      (l) => l.raw_material_id === matId && l.qc_status === 'approved' && l.quantity_remaining > 0
    );
    setIssuingRequestId(reqId);
    setIssueQty(remainingQty);
    setSelectedLotId(firstLot?.id || '');
    setIssueNotes('');
  };

  const handleConfirmIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issuingRequestId) return;
    setSubmitting(true);
    const res = await RehabInventoryCsService.issueMaterialHandover(snapshot.mode, {
      requestId: issuingRequestId,
      lotId: selectedLotId || undefined,
      issuedQty: issueQty,
      notes: issueNotes.trim() || undefined,
    });
    setSubmitting(false);
    if (res.success) {
      onBanner('success', 'Raw material issued to production floor — awaiting Operator physical acknowledgement.');
      setIssuingRequestId(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to issue raw material.');
    }
  };

  const handleResolveDiscrepancy = async (discId: string, nextStatus: 'resolved_adjusted' | 'resolved_reissued') => {
    const res = await RehabInventoryCsService.resolveHandoverDiscrepancy(snapshot.mode, {
      discrepancyId: discId,
      status: nextStatus,
      resolutionNotes:
        nextStatus === 'resolved_reissued'
          ? 'Replacement 5kg bag issued & verified on floor scale.'
          : 'Torn-sack 5kg loss logged to shrinkage investigation.',
      actorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', `Discrepancy marked "${nextStatus.replace('_', ' ')}".`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Could not update discrepancy.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Material Handover Requests &amp; Discrepancy Reconciliation</h2>
        <p className="text-xs text-slate-500">
          Dual-custody verification: Factory Inventory issues against operator requests; Operators acknowledge exact received weights on the floor.
        </p>
      </div>

      {/* Handover Requests Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Production Floor Material Requests</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Request / Job</th>
                <th className="px-4 py-3 font-bold">Raw Material</th>
                <th className="px-4 py-3 font-bold text-right">Requested</th>
                <th className="px-4 py-3 font-bold text-right">Issued</th>
                <th className="px-4 py-3 font-bold text-right">Acknowledged</th>
                <th className="px-4 py-3 font-bold text-right">Discrepancy</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.handoverRequests.map((h) => {
                const diff = h.issued_qty > 0 && h.acknowledged_qty > 0 ? h.issued_qty - h.acknowledged_qty : 0;
                const canIssue = h.status === 'pending_review' || h.status === 'partially_issued';
                return (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{h.request_number}</p>
                      <p className="text-[11px] text-slate-500">{h.job_number} • {h.requested_by_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{h.raw_material_name}</p>
                      {h.extra_qty_reason && (
                        <p className="text-[11px] text-amber-700 mt-0.5">Extra Qty Reason: {h.extra_qty_reason}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{h.requested_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-blue-700">{h.issued_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">{h.acknowledged_qty} {h.unit_of_measure}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-rose-700">
                      {diff !== 0 ? `${diff} ${h.unit_of_measure}` : '0'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          h.status === 'discrepancy_flagged'
                            ? 'bg-rose-100 text-rose-800'
                            : h.status === 'acknowledged'
                            ? 'bg-emerald-100 text-emerald-800'
                            : h.status === 'issued_pending_ack'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {h.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canIssue ? (
                        <button
                          type="button"
                          onClick={() => openIssueModal(h.id, Math.max(0, h.requested_qty - h.issued_qty), h.raw_material_id)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-md cursor-pointer"
                        >
                          Issue Material
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Issued {h.lot_number || ''}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Discrepancy Escalation Cards */}
      <div className="bg-white rounded-xl border border-rose-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-rose-100 bg-rose-50/70 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-rose-950">Unresolved Material Handover Discrepancies</h3>
          </div>
          <span className="text-xs font-bold text-rose-700">
            {snapshot.handoverDiscrepancies.filter((d) => d.status === 'open').length} Open
          </span>
        </div>
        <div className="divide-y divide-rose-100">
          {snapshot.handoverDiscrepancies.map((d) => (
            <div key={d.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-900">{d.request_number}</span>
                  <span className="text-xs font-semibold text-slate-600">({d.job_number})</span>
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-rose-100 text-rose-800 rounded-sm">
                    {d.discrepancy_qty} {d.unit_of_measure} Discrepancy
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900">{d.raw_material_name}</p>
                <p className="text-xs text-slate-600">
                  Requested: <strong className="font-mono">{d.requested_qty}{d.unit_of_measure}</strong> • Issued:{' '}
                  <strong className="font-mono">{d.issued_qty}{d.unit_of_measure}</strong> • Acknowledged:{' '}
                  <strong className="font-mono">{d.acknowledged_qty}{d.unit_of_measure}</strong>
                </p>
                <p className="text-xs text-rose-800 bg-rose-50 px-2.5 py-1.5 rounded-md border border-rose-100 mt-1">
                  <strong>Operator Reason:</strong> {d.reason}
                </p>
              </div>
              {d.status === 'open' ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleResolveDiscrepancy(d.id, 'resolved_reissued')}
                    className="px-3 py-2 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg cursor-pointer"
                  >
                    Re-Issue Missing Qty
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveDiscrepancy(d.id, 'resolved_adjusted')}
                    className="px-3 py-2 text-xs font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-lg cursor-pointer"
                  >
                    Escalate / Log Shrinkage
                  </button>
                </div>
              ) : (
                <span className="text-xs font-bold text-emerald-700 uppercase">{d.status.replace('_', ' ')}</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Issue Material Modal */}
      {issuingRequestId && activeIssueReq && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Issue Raw Material to Production</h3>
                <p className="text-xs text-slate-500">
                  {activeIssueReq.request_number} • {activeIssueReq.raw_material_name}
                </p>
              </div>
              <button type="button" onClick={() => setIssuingRequestId(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmIssue} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Approved Lot (Quarantined lots excluded) *</label>
                <select
                  value={selectedLotId}
                  onChange={(e) => setSelectedLotId(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {eligibleLots.length === 0 ? (
                    <option value="">No approved lot available</option>
                  ) : (
                    eligibleLots.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.lot_number} (Remaining: {l.quantity_remaining} {activeIssueReq.unit_of_measure})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Issued Quantity ({activeIssueReq.unit_of_measure}) *
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  required
                  value={issueQty}
                  onChange={(e) => setIssueQty(Number(e.target.value))}
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Scale Verification / Handover Notes</label>
                <input
                  type="text"
                  value={issueNotes}
                  onChange={(e) => setIssueNotes(e.target.value)}
                  placeholder="e.g. Pallet weighed at 250kg prior to bay dispatch"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setIssuingRequestId(null)} className="px-4 py-2 border border-slate-200 rounded-lg">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-slate-900 text-white font-bold rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Issuing...' : 'Issue & Log Ledger'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
