import { useState } from "react";
import { Card, Btn, Input, Select, Textarea, SectionTitle } from "./ui.jsx";
import DateInputWithValidation from "./DateInputWithValidation.jsx";
import { sanitizeDate, todayLocalISODate, DATE_WARN_INVALID } from "../lib/dateUtils.js";
import { formatCompactDollar, getCanonicalPastureNames } from "../lib/helpers.js";
import { baleQuantityError } from "../lib/inputLimits.js";
import {
  deleteHayHarvest,
  deleteHayHarvestMove,
  deleteHayLot,
  deleteHaySale,
  deleteHayTransaction,
  moveHayHarvestToInventory,
  saveHayHarvest,
  saveHayHarvestSaleRpc,
} from "../lib/db.js";
import {
  HAY_TYPES,
  PRODUCTION_BALE_TYPES,
  buildHarvestRecord,
  emptyHarvestForm,
  harvestLabel,
  harvestToForm,
  harvestTotals,
  hayHarvestNote,
  hayProductionYearOptions,
  hayProductionYearTotals,
  haySalePriceError,
  harvestMoveUndoError,
  inventoryBaleType,
  inventoryWeightDefault,
  saleTotal,
} from "../lib/hayProduction.js";

export default function HayProduction({
  hayHarvests, setHayHarvests,
  hayHarvestMoves, setHayHarvestMoves,
  haySales, setHaySales,
  hayLots = [],
  setHayLots,
  hayLogs = [],
  setHayLogs,
  pastures, animals = [], user,
}) {
  const pastureOptions = getCanonicalPastureNames(animals, pastures);
  const today = todayLocalISODate();
  const currentYear = today.slice(0, 4);
  const [yearView, setYearView] = useState(currentYear);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(() => emptyHarvestForm(today));
  const [action, setAction] = useState(null);
  const [saving, setSaving] = useState(false);

  const yearOptions = hayProductionYearOptions(hayHarvests, haySales, currentYear);
  const selectedYear = yearOptions.includes(yearView) ? yearView : currentYear;
  const yearly = hayProductionYearTotals({ harvests: hayHarvests, moves: hayHarvestMoves, sales: haySales, year: selectedYear });
  const visibleHarvests = [...(hayHarvests || [])]
    .filter(harvest => String(harvest.harvestDate || "").startsWith(selectedYear))
    .sort((a, b) => String(b.harvestDate || "").localeCompare(String(a.harvestDate || "")));

  function resetForm() {
    setForm(emptyHarvestForm(today));
    setEditingId(null);
    setShowForm(false);
  }

  async function handleSaveHarvest() {
    if (!sanitizeDate(form.harvestDate)) {
      window.alert(DATE_WARN_INVALID);
      return;
    }
    const baleError = baleQuantityError(form.balesProduced, "Bales produced");
    if (baleError) {
      window.alert(baleError);
      return;
    }
    const record = buildHarvestRecord(form, { id: editingId || crypto.randomUUID(), sanitizeDate });
    if (!record) {
      window.alert("Enter a field name, harvest date, and bale count before saving.");
      return;
    }
    if (editingId) {
      const existing = hayHarvests.find(harvest => harvest.id === editingId);
      const totals = harvestTotals(existing, hayHarvestMoves, haySales);
      if (record.balesProduced < totals.moved + totals.sold) {
        window.alert("Bales produced cannot be less than bales already moved or sold.");
        return;
      }
      record.createdAt = existing?.createdAt;
    }
    setSaving(true);
    try {
      if (user && !user.isGuest) await saveHayHarvest(user.id, record);
      setHayHarvests(prev => editingId ? prev.map(harvest => harvest.id === editingId ? { ...harvest, ...record } : harvest) : [record, ...prev]);
      resetForm();
    } catch (err) {
      console.error("[Hay Production] save harvest failed:", err);
      window.alert("Could not save this harvest. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleDeleteHarvest(harvest) {
    const totals = harvestTotals(harvest, hayHarvestMoves, haySales);
    if (totals.moved > 0 || totals.sold > 0) {
      window.alert("Remove the moves and sales for this harvest before deleting it.");
      return;
    }
    if (!window.confirm("Delete this harvest?")) return;
    setSaving(true);
    try {
      if (user && !user.isGuest) await deleteHayHarvest(user.id, harvest.id);
      setHayHarvests(prev => prev.filter(item => item.id !== harvest.id));
    } catch (err) {
      console.error("[Hay Production] delete harvest failed:", err);
      window.alert("Could not delete this harvest. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleMove(harvest) {
    const totals = harvestTotals(harvest, hayHarvestMoves, haySales);
    const qty = Number(action?.quantity);
    if (!qty || qty <= 0 || qty > totals.remaining) {
      window.alert("Enter a move quantity within the bales still remaining.");
      return;
    }
    const lot = {
      id: crypto.randomUUID(),
      type: "Hay",
      baleType: inventoryBaleType(harvest.baleType),
      quantity: qty,
      weightPerBale: inventoryWeightDefault(harvest.baleType),
      costPerBale: 0,
      pastureId: action.pastureId || null,
      notes: hayHarvestNote(harvest.id, harvestLabel(harvest)),
      homeGrown: true,
      cuttingNumber: harvest.cuttingNumber || null,
      createdAt: new Date().toISOString(),
    };
    const log = {
      id: crypto.randomUUID(),
      lotId: lot.id,
      action: "delivery",
      quantity: qty,
      date: today,
      pastureId: action.pastureId || null,
      notes: hayHarvestNote(harvest.id, `Moved from ${harvest.fieldName}`),
    };
    const move = {
      id: crypto.randomUUID(),
      harvestId: harvest.id,
      quantity: qty,
      pastureId: action.pastureId || null,
      lotId: lot.id,
      logId: log.id,
      movedOn: today,
    };
    setSaving(true);
    try {
      if (user && !user.isGuest) {
        await moveHayHarvestToInventory({
          p_harvest_id: harvest.id,
          p_quantity: qty,
          p_pasture_id: action.pastureId || null,
          p_lot_id: lot.id,
          p_log_id: log.id,
          p_move_id: move.id,
          p_moved_on: today,
          p_bale_type: lot.baleType,
          p_weight_per_bale: lot.weightPerBale,
          p_lot_notes: lot.notes,
          p_log_notes: log.notes,
          p_cutting_number: lot.cuttingNumber,
        });
      }
      setHayLots(prev => [lot, ...prev]);
      setHayLogs(prev => [log, ...prev]);
      setHayHarvestMoves(prev => [move, ...prev]);
      setAction(null);
    } catch (err) {
      console.error("[Hay Production] move failed:", err);
      window.alert("Could not move these bales to inventory. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleSaveSale(harvest) {
    const existing = action?.saleId ? haySales.find(sale => sale.id === action.saleId) : null;
    const totals = harvestTotals(harvest, hayHarvestMoves, haySales);
    const available = totals.remaining + (existing ? Number(existing.quantity) || 0 : 0);
    const qty = Number(action?.quantity);
    const saleDate = sanitizeDate(action?.saleDate);
    const buyerName = String(action?.buyerName || "").trim();
    if (!saleDate) {
      window.alert(DATE_WARN_INVALID);
      return;
    }
    if (!qty || qty <= 0 || qty > available || !buyerName) {
      window.alert(!buyerName ? "Enter a buyer." : "Enter a sale quantity within the bales still available.");
      return;
    }
    const priceError = haySalePriceError(action?.pricePerBale, action?.totalAmount);
    if (priceError) {
      window.alert(priceError);
      return;
    }
    const price = action?.pricePerBale === "" || action?.pricePerBale == null ? null : Number(action.pricePerBale);
    const total = saleTotal(qty, price == null ? "" : price, action?.totalAmount ?? "");
    const sale = {
      id: existing?.id || crypto.randomUUID(),
      harvestId: harvest.id,
      quantity: qty,
      buyerName,
      saleDate,
      pricePerBale: Number.isFinite(price) ? price : null,
      totalAmount: total,
    };
    setSaving(true);
    try {
      if (user && !user.isGuest) {
        await saveHayHarvestSaleRpc({
          p_sale_id: sale.id,
          p_harvest_id: harvest.id,
          p_quantity: sale.quantity,
          p_buyer_name: sale.buyerName,
          p_sale_date: sale.saleDate,
          p_price_per_bale: sale.pricePerBale,
          p_total_amount: sale.totalAmount,
        });
      }
      setHaySales(prev => existing ? prev.map(item => item.id === sale.id ? sale : item) : [sale, ...prev]);
      setAction(null);
    } catch (err) {
      console.error("[Hay Production] sale failed:", err);
      window.alert("Could not save this hay sale. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleUndoMove(move) {
    const lot = (hayLots || []).find(item => item.id === move.lotId) || null;
    const undoError = harvestMoveUndoError(move, lot, hayLogs);
    if (undoError) {
      window.alert(undoError);
      return;
    }
    if (!window.confirm("Undo this move and remove the inventory lot it created?")) return;
    setSaving(true);
    try {
      if (user && !user.isGuest) {
        await deleteHayHarvestMove(user.id, move.id);
        if (move.logId) await deleteHayTransaction(user.id, move.logId);
        if (move.lotId) await deleteHayLot(user.id, move.lotId);
      }
      setHayHarvestMoves(prev => prev.filter(item => item.id !== move.id));
      if (move.logId) setHayLogs(prev => prev.filter(item => item.id !== move.logId));
      if (move.lotId) setHayLots(prev => prev.filter(item => item.id !== move.lotId));
    } catch (err) {
      console.error("[Hay Production] undo move failed:", err);
      window.alert("Could not undo this move. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleDeleteSale(sale) {
    if (!window.confirm("Delete this hay sale?")) return;
    setSaving(true);
    try {
      if (user && !user.isGuest) await deleteHaySale(user.id, sale.id);
      setHaySales(prev => prev.filter(item => item.id !== sale.id));
      setAction(null);
    } catch (err) {
      console.error("[Hay Production] delete sale failed:", err);
      window.alert("Could not delete this hay sale. Check your connection and try again.");
    }
    setSaving(false);
  }

  return (
    <div className="hl-page hl-fade-in">
      <SectionTitle action={<Btn onClick={() => { setShowForm(open => !open); if (showForm) resetForm(); }}>{showForm ? "✕ Cancel" : "+ Record Harvest"}</Btn>}>
        Hay Production
      </SectionTitle>

      <Card style={{ marginBottom: 16, padding: "16px 18px" }}>
        <div className="hl-hay-year-head">
          <div>
            <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem" }}>Yearly production</div>
            <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 2 }}>Produced, sold, moved to inventory, and still remaining.</div>
          </div>
          <label className="hl-hay-year-select">
            Year
            <select value={selectedYear} onChange={e => setYearView(e.target.value)}>
              {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        </div>
        <div className="hl-hay-year-grid">
          <div className="hl-hay-year-stat"><div className="hl-hay-stat-value">{yearly.produced.toLocaleString()}</div><div className="hl-hay-stat-label">Produced</div></div>
          <div className="hl-hay-year-stat"><div className="hl-hay-stat-value">{yearly.sold.toLocaleString()}</div><div className="hl-hay-stat-label">Sold</div></div>
          <div className="hl-hay-year-stat"><div className="hl-hay-stat-value">{yearly.moved.toLocaleString()}</div><div className="hl-hay-stat-label">Moved to inventory</div></div>
          <div className="hl-hay-year-stat"><div className="hl-hay-stat-value">{yearly.remaining.toLocaleString()}</div><div className="hl-hay-stat-label">Remaining</div></div>
          <div className="hl-hay-year-stat"><div className="hl-hay-stat-value">{formatCompactDollar(yearly.revenue)}</div><div className="hl-hay-stat-label">Sales revenue</div></div>
        </div>
      </Card>

      {showForm && (
        <Card style={{ marginBottom: 16, padding: "20px 22px" }}>
          <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, marginBottom: 12 }}>{editingId ? "Edit harvest" : "Record harvest"}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Select label="Field" value={pastureOptions.includes(form.fieldName) ? form.fieldName : ""} onChange={e => setForm(f => ({ ...f, fieldName: e.target.value }))}>
              <option value="">— Type a field name below —</option>
              {pastureOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            <Input label="Field name" value={form.fieldName} onChange={e => setForm(f => ({ ...f, fieldName: e.target.value }))} placeholder="Pasture or field" />
            <DateInputWithValidation label="Harvest date" value={form.harvestDate} onValueChange={val => setForm(f => ({ ...f, harvestDate: val }))} />
            <Input label="Cutting number (optional)" value={form.cuttingNumber} onChange={e => setForm(f => ({ ...f, cuttingNumber: e.target.value }))} />
            <Input label="Bales produced" type="number" min="1" value={form.balesProduced} onChange={e => setForm(f => ({ ...f, balesProduced: e.target.value }))} />
            <Select label="Hay type" value={form.hayType} onChange={e => setForm(f => ({ ...f, hayType: e.target.value }))}>
              {HAY_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
            </Select>
            {form.hayType === "Other" && <Input label="Other hay type" value={form.hayTypeOther} onChange={e => setForm(f => ({ ...f, hayTypeOther: e.target.value }))} />}
            <Select label="Bale type" value={form.baleType} onChange={e => setForm(f => ({ ...f, baleType: e.target.value }))}>
              {PRODUCTION_BALE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
            </Select>
            {form.baleType === "Other" && <Input label="Other bale type" value={form.baleTypeOther} onChange={e => setForm(f => ({ ...f, baleTypeOther: e.target.value }))} />}
            <Textarea label="Notes (optional)" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <Btn onClick={handleSaveHarvest} disabled={saving} style={{ flex: 1 }}>{saving ? "Saving…" : "Save Harvest"}</Btn>
            <Btn variant="secondary" onClick={resetForm} style={{ flex: 1 }}>Cancel</Btn>
          </div>
        </Card>
      )}

      {visibleHarvests.length === 0 ? (
        <Card style={{ textAlign: "center", padding: "32px 16px" }}>
          <div style={{ color: "var(--muted)" }}>No harvests recorded for {selectedYear}.</div>
        </Card>
      ) : visibleHarvests.map(harvest => {
        const totals = harvestTotals(harvest, hayHarvestMoves, haySales);
        const harvestSales = (haySales || []).filter(sale => sale.harvestId === harvest.id);
        const acting = action?.harvestId === harvest.id ? action : null;
        return (
          <Card key={harvest.id} style={{ marginBottom: 12, padding: "16px 18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 700 }}>{harvest.fieldName}</div>
                <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 2 }}>
                  {harvest.harvestDate} · {harvestLabel(harvest)}{harvest.cuttingNumber ? ` · Cutting ${harvest.cuttingNumber}` : ""}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Btn size="sm" variant="brass" onClick={() => { setEditingId(harvest.id); setForm(harvestToForm(harvest)); setShowForm(true); }}>Edit</Btn>
                <Btn size="sm" variant="danger" onClick={() => handleDeleteHarvest(harvest)}>Delete</Btn>
              </div>
            </div>
            <div className="hl-hay-year-grid" style={{ marginTop: 12 }}>
              <div><strong>{totals.produced}</strong> produced</div>
              <div><strong>{totals.moved}</strong> moved</div>
              <div><strong>{totals.sold}</strong> sold</div>
              <div><strong>{totals.remaining}</strong> remaining</div>
            </div>
            {harvest.notes && <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 8 }}>{harvest.notes}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <Btn size="sm" disabled={totals.remaining <= 0} onClick={() => setAction({ harvestId: harvest.id, kind: "move", quantity: "", pastureId: "" })}>Move to inventory</Btn>
              <Btn size="sm" variant="secondary" disabled={totals.remaining <= 0} onClick={() => setAction({ harvestId: harvest.id, kind: "sell", quantity: "", buyerName: "", saleDate: today, pricePerBale: "", totalAmount: "" })}>Sell</Btn>
            </div>

            {acting?.kind === "move" && (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <Input label={`Bales to move (max ${totals.remaining})`} type="number" min="1" max={totals.remaining} value={acting.quantity} onChange={e => setAction(a => ({ ...a, quantity: e.target.value }))} />
                <Select label="Storage location (optional)" value={acting.pastureId} onChange={e => setAction(a => ({ ...a, pastureId: e.target.value }))}>
                  <option value="">— None —</option>
                  {pastureOptions.map(name => <option key={name} value={name}>{name}</option>)}
                </Select>
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn size="sm" onClick={() => handleMove(harvest)} disabled={saving}>Save move</Btn>
                  <Btn size="sm" variant="secondary" onClick={() => setAction(null)}>Cancel</Btn>
                </div>
              </div>
            )}

            {acting?.kind === "sell" && (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <Input label={`Bales sold (max ${totals.remaining + (acting.saleId ? Number(haySales.find(s => s.id === acting.saleId)?.quantity) || 0 : 0)})`} type="number" min="1" value={acting.quantity} onChange={e => setAction(a => {
                  const quantity = e.target.value;
                  const totalAmount = a.pricePerBale !== "" ? String(saleTotal(quantity, a.pricePerBale, "") ?? "") : a.totalAmount;
                  return { ...a, quantity, totalAmount };
                })} />
                <Input label="Buyer name" value={acting.buyerName} onChange={e => setAction(a => ({ ...a, buyerName: e.target.value }))} />
                <DateInputWithValidation label="Sale date" value={acting.saleDate} onValueChange={val => setAction(a => ({ ...a, saleDate: val }))} />
                <Input label="Price per bale (optional)" type="number" min="0" step="0.01" value={acting.pricePerBale} onChange={e => setAction(a => ({ ...a, pricePerBale: e.target.value, totalAmount: String(saleTotal(a.quantity, e.target.value, "") ?? "") }))} />
                <Input label="Total (editable)" type="number" min="0" step="0.01" value={acting.totalAmount} onChange={e => setAction(a => ({ ...a, totalAmount: e.target.value }))} />
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn size="sm" onClick={() => handleSaveSale(harvest)} disabled={saving}>Save sale</Btn>
                  <Btn size="sm" variant="secondary" onClick={() => setAction(null)}>Cancel</Btn>
                </div>
              </div>
            )}

            {(hayHarvestMoves || []).filter(move => move.harvestId === harvest.id).length > 0 && (
              <div style={{ marginTop: 12 }}>
                {(hayHarvestMoves || []).filter(move => move.harvestId === harvest.id).map(move => (
                  <div key={move.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: "1px solid var(--cream2)", flexWrap: "wrap" }}>
                    <div style={{ fontSize: "0.85rem" }}>
                      {move.movedOn} · moved {move.quantity} bales{move.pastureId ? ` to ${move.pastureId}` : ""}
                    </div>
                    <Btn size="sm" variant="secondary" onClick={() => handleUndoMove(move)} disabled={saving}>Undo move</Btn>
                  </div>
                ))}
              </div>
            )}

            {harvestSales.length > 0 && (
              <div style={{ marginTop: 12 }}>
                {harvestSales.map(sale => (
                  <div key={sale.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: "1px solid var(--cream2)", flexWrap: "wrap" }}>
                    <div style={{ fontSize: "0.85rem" }}>
                      {sale.saleDate} · {sale.quantity} bales to {sale.buyerName}
                      {sale.totalAmount != null ? ` · ${formatCompactDollar(sale.totalAmount)}` : ""}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Btn size="sm" variant="brass" onClick={() => setAction({ harvestId: harvest.id, kind: "sell", saleId: sale.id, quantity: String(sale.quantity), buyerName: sale.buyerName, saleDate: sale.saleDate, pricePerBale: sale.pricePerBale == null ? "" : String(sale.pricePerBale), totalAmount: sale.totalAmount == null ? "" : String(sale.totalAmount) })}>Edit</Btn>
                      <Btn size="sm" variant="danger" onClick={() => handleDeleteSale(sale)}>Delete</Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
