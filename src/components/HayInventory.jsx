import { useState } from "react";
import { Card, Btn, Input, Select, Textarea, SectionTitle } from "./ui.jsx";
import DateInputWithValidation from "./DateInputWithValidation.jsx";
import { sanitizeDate, todayLocalISODate, DATE_WARN_INVALID } from "../lib/dateUtils.js";
import { baleQuantityError, moneyAmountError } from "../lib/inputLimits.js";
import { formatCompactDollar, getCanonicalPastureNames } from "../lib/helpers.js";
import { saveHayLot, logHayTransaction, updateHayTransaction, deleteHayLot, deleteHayTransaction, deleteHayHarvestMove } from "../lib/db.js";
import {
  BALE_DEFAULTS,
  applyBaleCountUpdate,
  applyHayLogEdit,
  applyPastPastureFeedings,
  baleTypeFromLog,
  displayHayLogNotes,
  hayLogPastureFeedId,
  deliveredQuantityForLot,
  emptyDelivery,
  emptyUsage,
  hayYearOptions,
  hayDailyRateFromHistory,
  hayYearlyTotals,
  hayUsageQuantityError,
  inventoryTotals,
  logToEditForm,
  lotFromEditForm,
  lotToEditForm,
  previewPastPastureFeedApply,
  stampHayLotOnNotes,
  syncLotNotesToDeliveryLogs,
} from "../lib/hayInventory.js";

export default function HayInventory({ hayLots, setHayLots, hayLogs, setHayLogs, user, pastures, animals = [], pastureFeedLogs = {}, hayHarvests = [], hayHarvestMoves = [], setHayHarvestMoves }) {
  const [expandedLotId, setExpandedLotId] = useState(null);
  const [editingLotId, setEditingLotId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [usageLotId, setUsageLotId] = useState(null);
  const [showDelivery, setShowDelivery] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState(() => emptyDelivery(todayLocalISODate()));
  const [usageForm, setUsageForm] = useState(() => emptyUsage(todayLocalISODate()));
  const [showHistory, setShowHistory] = useState(false);
  const [editingLogId, setEditingLogId] = useState(null);
  const [logEditForm, setLogEditForm] = useState(null);
  const rateStorageKey = `herd_ledger_hay_daily_rate:${user?.id || "guest"}`;
  const [dailyRateOverride, setDailyRateOverride] = useState(() => {
    try {
      const saved = localStorage.getItem(rateStorageKey);
      return saved == null ? null : saved;
    } catch {
      return null;
    }
  });
  const [saving, setSaving] = useState(false);
  const [countEditType, setCountEditType] = useState(null);
  const [countEditValue, setCountEditValue] = useState("");
  const [showPastFeedPreview, setShowPastFeedPreview] = useState(false);
  const currentYear = todayLocalISODate().slice(0, 4);
  const [yearView, setYearView] = useState(currentYear);

  const { squareBales, roundBales, totalBales, totalTons, totalValue } = inventoryTotals(hayLots);
  const yearOptions = hayYearOptions(hayLogs, pastureFeedLogs, currentYear);
  const selectedYear = yearOptions.includes(yearView) ? yearView : currentYear;
  const yearly = hayYearlyTotals({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, year: selectedYear });
  const harvestsById = new Map((hayHarvests || []).map(harvest => [harvest.id, harvest]));
  const lotsById = new Map((hayLots || []).map(lot => [lot.id, lot]));
  const calculatedRate = hayDailyRateFromHistory({
    hayLots,
    hayLogs,
    pastureFeedLogs,
    hayHarvests,
    today: todayLocalISODate(),
  });
  const dailyRate = dailyRateOverride != null
    ? dailyRateOverride
    : (calculatedRate.rate != null ? String(calculatedRate.rate) : "");
  const rate = Number(dailyRate) || 0;
  const daysRemaining = rate > 0 && totalBales > 0 ? Math.floor(totalBales / rate) : null;
  const lowStock = daysRemaining !== null && daysRemaining < 30;

  function persistDailyRateOverride(value) {
    setDailyRateOverride(value);
    try {
      if (value == null) localStorage.removeItem(rateStorageKey);
      else localStorage.setItem(rateStorageKey, value);
    } catch {
      // Rate override is best-effort; the calculated value still works without storage.
    }
  }

  const pastureOptions = getCanonicalPastureNames(animals, pastures);
  const sortedLogs = [...hayLogs]
    .filter(log => !(Number(log.quantity) === 0 && hayLogPastureFeedId(log.notes)))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const pastFeedPreview = previewPastPastureFeedApply({ hayLots, hayLogs, pastureFeedLogs });

  function resetDeliveryForm() {
    setDeliveryForm(emptyDelivery(todayLocalISODate()));
  }

  function resetUsageForm() {
    setUsageForm(emptyUsage(todayLocalISODate()));
  }

  function cancelLotEdit() {
    setEditingLotId(null);
    setEditForm(null);
  }

  function cancelLogEdit() {
    setEditingLogId(null);
    setLogEditForm(null);
  }

  async function handleSaveDelivery() {
    const qty = Number(deliveryForm.quantity);
    const qtyError = baleQuantityError(qty, "Delivery quantity");
    if (qtyError) {
      window.alert(qtyError);
      return;
    }
    const costError = deliveryForm.homeGrown ? "" : moneyAmountError(deliveryForm.costPerBale || 0, { allowZero: true });
    if (deliveryForm.costPerBale && costError) {
      window.alert(costError);
      return;
    }
    const deliveryDate = sanitizeDate(deliveryForm.date);
    if (!deliveryDate) {
      window.alert(DATE_WARN_INVALID);
      return;
    }
    if (deliveryDate > todayLocalISODate() && !window.confirm("This delivery date is in the future. Save it anyway? Future deliveries still count in current inventory.")) {
      return;
    }
    setSaving(true);
    const lot = {
      id: crypto.randomUUID(),
      type: deliveryForm.type,
      baleType: deliveryForm.baleType,
      quantity: qty,
      weightPerBale: Number(deliveryForm.weightPerBale) || BALE_DEFAULTS[deliveryForm.baleType] || 50,
      costPerBale: deliveryForm.homeGrown ? 0 : (Number(deliveryForm.costPerBale) || 0),
      pastureId: deliveryForm.pastureId || null,
      notes: deliveryForm.notes || null,
      homeGrown: deliveryForm.homeGrown || false,
      cuttingNumber: (deliveryForm.homeGrown && deliveryForm.cuttingNumber.trim()) ? deliveryForm.cuttingNumber.trim() : null,
    };
    const log = {
      id: crypto.randomUUID(),
      lotId: lot.id,
      action: "delivery",
      quantity: qty,
      date: deliveryDate,
      pastureId: deliveryForm.pastureId || null,
      notes: deliveryForm.notes || null,
    };
    try {
      if (user && !user.isGuest) {
        await saveHayLot(user.id, lot);
        await logHayTransaction(user.id, log);
      }
      setHayLots(prev => [lot, ...prev]);
      setHayLogs(prev => [log, ...prev]);
      resetDeliveryForm();
      setShowDelivery(false);
    } catch (err) {
      console.error("[Hay] save delivery failed:", err);
      window.alert("Could not save this hay delivery. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleSaveEdit() {
    if (!editForm || !editingLotId) return;
    const existingLot = hayLots.find(l => l.id === editingLotId);
    const updatedLot = lotFromEditForm(existingLot, editForm);
    if (!updatedLot) return;
    const syncedLogs = syncLotNotesToDeliveryLogs(hayLogs, editingLotId, updatedLot.notes);
    const changedLogs = syncedLogs.filter((log, index) => log !== hayLogs[index] && log.notes !== hayLogs[index]?.notes);
    setSaving(true);
    try {
      if (user && !user.isGuest) {
        await saveHayLot(user.id, updatedLot);
        for (const log of changedLogs) await updateHayTransaction(user.id, log);
      }
      setHayLots(prev => prev.map(l => l.id === editingLotId ? updatedLot : l));
      if (changedLogs.length > 0) setHayLogs(syncedLogs);
      cancelLotEdit();
      setExpandedLotId(null);
    } catch (err) {
      console.error("[Hay] save lot edit failed:", err);
      window.alert("Could not save this hay lot. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleSaveLogEdit() {
    if (!logEditForm || !editingLogId) return;
    const existingLog = hayLogs.find(l => l.id === editingLogId);
    if (!existingLog) return;
    const existingLot = existingLog.lotId ? hayLots.find(l => l.id === existingLog.lotId) : null;
    const result = applyHayLogEdit({
      lot: existingLot || null,
      log: existingLog,
      form: logEditForm,
      sanitizeDate,
    });
    if (!result) {
      if (!sanitizeDate(logEditForm.date)) window.alert(DATE_WARN_INVALID);
      else window.alert("That quantity is more than this lot can cover.");
      return;
    }
    setSaving(true);
    try {
      if (user && !user.isGuest) {
        if (result.lot) await saveHayLot(user.id, result.lot);
        await updateHayTransaction(user.id, result.log);
      }
      setHayLogs(prev => prev.map(l => l.id === editingLogId ? result.log : l));
      if (result.lot) {
        setHayLots(prev => prev.map(l => l.id === result.lot.id ? result.lot : l));
      }
      cancelLogEdit();
    } catch (err) {
      console.error("[Hay] save log edit failed:", err);
      window.alert("Could not save this hay transaction. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleLogUsage() {
    const qty = Number(usageForm.quantity);
    const lot = hayLots.find(l => l.id === usageLotId);
    if (!lot) return;
    const usageError = hayUsageQuantityError(qty, lot.quantity);
    if (usageError) {
      window.alert(usageError);
      return;
    }
    const usageDate = sanitizeDate(usageForm.date);
    if (!usageDate) {
      window.alert(DATE_WARN_INVALID);
      return;
    }
    setSaving(true);
    const usedQty = qty;
    const updatedLot = { ...lot, quantity: lot.quantity - usedQty };
    const log = {
      id: crypto.randomUUID(),
      lotId: usageLotId,
      action: "usage",
      quantity: usedQty,
      date: usageDate,
      pastureId: usageForm.pastureId || null,
      notes: usageForm.notes || null,
    };
    try {
      if (user && !user.isGuest) {
        await saveHayLot(user.id, updatedLot);
        await logHayTransaction(user.id, log);
      }
      setHayLots(prev => prev.map(l => l.id === usageLotId ? updatedLot : l));
      setHayLogs(prev => [log, ...prev]);
      resetUsageForm();
      setUsageLotId(null);
      setExpandedLotId(null);
    } catch (err) {
      console.error("[Hay] log usage failed:", err);
      window.alert("Could not save hay usage. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleDeleteLot(lotId) {
    if (!window.confirm("Delete this lot? Transaction history will be preserved.")) return;
    const lot = hayLots.find(l => l.id === lotId);
    const stampedLogs = (hayLogs || [])
      .filter(log => log.lotId === lotId)
      .map(log => ({ ...log, notes: stampHayLotOnNotes(log.notes, lot?.type, lot?.baleType) }));
    const relatedMoves = (hayHarvestMoves || []).filter(move => move.lotId === lotId);
    try {
      if (user && !user.isGuest) {
        for (const log of stampedLogs) await updateHayTransaction(user.id, log);
        for (const move of relatedMoves) await deleteHayHarvestMove(user.id, move.id);
        await deleteHayLot(user.id, lotId);
      }
      setHayLogs(prev => prev.map(log => stampedLogs.find(stamped => stamped.id === log.id) || log));
      setHayHarvestMoves?.(prev => prev.filter(move => move.lotId !== lotId));
      setHayLots(prev => prev.filter(l => l.id !== lotId));
    } catch (err) {
      console.error("[Hay] delete lot failed:", err);
      window.alert("Could not delete this hay lot. Check your connection and try again.");
    }
  }

  async function handleDeleteUsage(log) {
    if (!log || log.action !== "usage") return;
    if (!window.confirm("Delete this hay usage and return the bales to inventory?")) return;
    const lot = log.lotId ? hayLots.find(l => l.id === log.lotId) : null;
    const restored = lot ? { ...lot, quantity: (Number(lot.quantity) || 0) + (Number(log.quantity) || 0) } : null;
    try {
      if (user && !user.isGuest) {
        if (restored) await saveHayLot(user.id, restored);
        await deleteHayTransaction(user.id, log.id);
      }
      if (restored) setHayLots(prev => prev.map(item => item.id === restored.id ? restored : item));
      setHayLogs(prev => prev.filter(item => item.id !== log.id));
    } catch (err) {
      console.error("[Hay] delete usage failed:", err);
      window.alert("Could not delete this hay usage. Check your connection and try again.");
    }
  }

  function startEdit(lot) {
    setEditingLotId(lot.id);
    setEditForm(lotToEditForm(lot));
    setUsageLotId(null);
    setExpandedLotId(lot.id);
    cancelLogEdit();
  }

  function startUsage(lotId) {
    setUsageLotId(lotId);
    resetUsageForm();
    cancelLotEdit();
    setExpandedLotId(lotId);
  }

  function startLogEdit(log) {
    setEditingLogId(log.id);
    setLogEditForm(logToEditForm(log));
    setShowHistory(true);
    cancelLotEdit();
    setUsageLotId(null);
  }

  function toggleExpand(id) {
    if (expandedLotId === id) {
      setExpandedLotId(null);
      cancelLotEdit();
      setUsageLotId(null);
    } else {
      setExpandedLotId(id);
      cancelLotEdit();
      setUsageLotId(null);
    }
  }

  async function persistHayWrites({ lotsToSave = [], logsToInsert = [] }) {
    if (!user || user.isGuest) return;
    for (const lot of lotsToSave) await saveHayLot(user.id, lot);
    for (const log of logsToInsert) await logHayTransaction(user.id, log);
  }

  async function handleSaveCountUpdate() {
    if (!countEditType) return;
    const result = applyBaleCountUpdate({
      hayLots,
      hayLogs,
      pastureFeedLogs,
      baleType: countEditType,
      targetCount: Number(countEditValue),
      today: todayLocalISODate(),
    });
    if (!result) return;
    setSaving(true);
    try {
      await persistHayWrites({
        lotsToSave: [...result.newLots, ...result.changedLots],
        logsToInsert: result.newLogs,
      });
      setHayLots(result.hayLots);
      if (result.newLogs.length) setHayLogs(prev => [...result.newLogs, ...prev]);
      setCountEditType(null);
      setCountEditValue("");
    } catch (err) {
      console.error("[Hay] count update failed:", err);
      window.alert("Could not update the hay count. Check your connection and try again.");
    }
    setSaving(false);
  }

  async function handleApplyPastFeedings() {
    const result = applyPastPastureFeedings({ hayLots, hayLogs, pastureFeedLogs });
    if (!result.preview.eligible.length) {
      setShowPastFeedPreview(false);
      return;
    }
    setSaving(true);
    try {
      await persistHayWrites({
        lotsToSave: result.changedLots,
        logsToInsert: result.newLogs,
      });
      setHayLots(result.hayLots);
      setHayLogs(result.hayLogs);
      setShowPastFeedPreview(false);
      setShowHistory(true);
    } catch (err) {
      console.error("[Hay] apply past pasture feedings failed:", err);
      window.alert("Could not apply past pasture feedings. Check your connection and try again.");
    }
    setSaving(false);
  }

  const editQty = editForm ? Number(editForm.quantity) : NaN;
  const canSaveLotEdit = !!editForm && !isNaN(editQty) && editQty >= 0;
  const logEditQty = logEditForm ? Number(logEditForm.quantity) : NaN;
  const canSaveLogEdit = !!logEditForm && logEditQty > 0;

  return (
    <div className="hl-page hl-fade-in">
      <SectionTitle action={<Btn onClick={() => { setShowDelivery(s => !s); if (showDelivery) resetDeliveryForm(); }}>{showDelivery ? "✕ Cancel" : "+ Log Delivery"}</Btn>}>
        Hay &amp; Forage
      </SectionTitle>

      <div className="hl-hay-stats">
        <button
          type="button"
          className="hl-hay-stat"
          onClick={() => { setCountEditType("square"); setCountEditValue(String(squareBales)); }}
          style={{ cursor: "pointer", fontFamily: "inherit" }}
        >
          <div className="hl-hay-stat-value">{squareBales.toLocaleString()}</div>
          <div className="hl-hay-stat-label">Square Bales</div>
          <span className="hl-hay-update">Update count</span>
        </button>
        <button
          type="button"
          className="hl-hay-stat"
          onClick={() => { setCountEditType("round"); setCountEditValue(String(roundBales)); }}
          style={{ cursor: "pointer", fontFamily: "inherit" }}
        >
          <div className="hl-hay-stat-value">{roundBales.toLocaleString()}</div>
          <div className="hl-hay-stat-label">Round Bales</div>
          <span className="hl-hay-update">Update count</span>
        </button>
        <div className="hl-hay-stat hl-hay-stat-tons">
          <div className="hl-hay-stat-value">
            {totalTons < 10 ? totalTons.toFixed(1) : Math.round(totalTons)}
          </div>
          <div className="hl-hay-stat-label">Tons on Hand</div>
        </div>
        <div className="hl-hay-stat">
          <div className="hl-hay-stat-value" style={{ color: lowStock ? "var(--danger2, #c0392b)" : "var(--green)" }}>
            {daysRemaining !== null ? daysRemaining : "—"}
          </div>
          <div className="hl-hay-stat-label">Days Remaining</div>
        </div>
        <div className="hl-hay-stat">
          <div className="hl-hay-stat-value">{formatCompactDollar(totalValue)}</div>
          <div className="hl-hay-stat-label">Inventory Value</div>
        </div>
      </div>

      <Card style={{ marginBottom: 16, padding: "16px 18px" }}>
        <div className="hl-hay-year-head">
          <div>
            <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem" }}>
              Yearly hay totals
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 2 }}>
              Delivered stays at the original delivery amount. Used counts hay usage and pasture hay feedings once.
            </div>
          </div>
          <label className="hl-hay-year-select">
            Year
            <select value={selectedYear} onChange={e => setYearView(e.target.value)}>
              {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        </div>
        <div className="hl-hay-year-grid">
          <div className="hl-hay-year-stat">
            <div className="hl-hay-stat-value">{yearly.deliveredTotal.toLocaleString()}</div>
            <div className="hl-hay-stat-label">Delivered</div>
            <div className="hl-hay-year-split">
              {yearly.deliveredRound.toLocaleString()} round · {yearly.deliveredSquare.toLocaleString()} square
              {yearly.deliveredOther > 0 ? ` · ${yearly.deliveredOther.toLocaleString()} unmatched` : ""}
            </div>
          </div>
          <div className="hl-hay-year-stat">
            <div className="hl-hay-stat-value">{yearly.usedTotal.toLocaleString()}</div>
            <div className="hl-hay-stat-label">Used</div>
            <div className="hl-hay-year-split">
              {yearly.usedRound.toLocaleString()} round · {yearly.usedSquare.toLocaleString()} square
              {yearly.usedOther > 0 ? ` · ${yearly.usedOther.toLocaleString()} unmatched` : ""}
            </div>
          </div>
        </div>
        {(yearly.deliveredOther > 0 || yearly.usedOther > 0) && (
          <div style={{ fontSize: "0.78rem", color: "var(--muted)", marginTop: 8 }}>
            {yearly.deliveredOther > 0 ? `${yearly.deliveredOther.toLocaleString()} delivered bales are not marked round or square. ` : ""}
            {yearly.usedOther > 0 ? `${yearly.usedOther.toLocaleString()} used bales could not be matched to round or square.` : ""}
          </div>
        )}
      </Card>

      {lowStock && (
        <div className="hl-hay-alert" role="status">
          Low stock — about {daysRemaining} day{daysRemaining === 1 ? "" : "s"} of hay remaining at the current feeding rate.
        </div>
      )}

      {countEditType && (
        <Card style={{ marginBottom: 16, padding: "20px 22px", background: "#f0f7f1", borderLeft: "4px solid var(--green3)" }}>
          <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "1rem", color: "var(--green)", marginBottom: 10 }}>
            Update {countEditType} bale count
          </div>
          <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: "0 0 10px" }}>
            Enter the {countEditType} bales actually on hand. Reducing takes from the oldest lots first. Increasing adds to the newest {countEditType} lot. Saving this count treats earlier pasture hay feedings as already reflected, so they will not be subtracted again.
          </p>
          <Input
            label={`${countEditType === "round" ? "Round" : "Square"} bales on hand`}
            type="number"
            min="0"
            step="1"
            value={countEditValue}
            onChange={e => setCountEditValue(e.target.value)}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <Btn onClick={handleSaveCountUpdate} disabled={saving || countEditValue === "" || !Number.isInteger(Number(countEditValue)) || Number(countEditValue) < 0} style={{ flex: 1 }}>
              {saving ? "Saving…" : "Save Count"}
            </Btn>
            <Btn variant="secondary" onClick={() => { setCountEditType(null); setCountEditValue(""); }} style={{ flex: 1 }}>
              Cancel
            </Btn>
          </div>
        </Card>
      )}

      {pastFeedPreview.eligible.length === 0 && hayLogs.some(log => String(log.notes || "").includes("Count baseline")) && (
        <Card style={{ marginBottom: 16, padding: "14px 18px" }}>
          <p style={{ fontSize: "0.88rem", color: "var(--muted)", margin: 0 }}>
            Past pasture feedings are already reflected in the saved hay count, so they do not need to be applied again.
          </p>
        </Card>
      )}

      {pastFeedPreview.eligible.length > 0 && (
        <Card style={{ marginBottom: 16, padding: "14px 18px", borderLeft: "4px solid var(--brass)" }}>
          {!showPastFeedPreview ? (
            <div className="hl-hay-notice">
              <div>
                <div style={{ fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem" }}>Pasture feedings not yet applied</div>
                <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 2 }}>
                  Review hay logged on Pastures and subtract it from inventory.
                </div>
              </div>
              <Btn variant="secondary" onClick={() => setShowPastFeedPreview(true)}>
                Apply past pasture feedings
              </Btn>
            </div>
          ) : (
            <div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "1rem", color: "var(--ink)", marginBottom: 8 }}>
                Apply past pasture feedings?
              </div>
              <p style={{ fontSize: "0.88rem", color: "var(--ink2)", margin: "0 0 12px" }}>
                Subtract {pastFeedPreview.requested} bales logged on Pastures since your first delivery
                {pastFeedPreview.since ? ` (${pastFeedPreview.since})` : ""}? {pastFeedPreview.from} → {pastFeedPreview.to}
                {pastFeedPreview.requested > pastFeedPreview.subtract ? ` Inventory stops at 0, so ${pastFeedPreview.subtract} of ${pastFeedPreview.requested} bales will be subtracted.` : ""}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn onClick={handleApplyPastFeedings} disabled={saving}>
                  {saving ? "Saving…" : "Confirm"}
                </Btn>
                <Btn variant="secondary" onClick={() => setShowPastFeedPreview(false)}>
                  Cancel
                </Btn>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Delivery form */}
      {showDelivery && (
        <Card style={{ marginBottom: 16, padding: "20px 22px", background: "#f0f7f1", borderLeft: "4px solid var(--green3)" }}>
          <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "1rem", color: "var(--green)", marginBottom: 14 }}>
            Log Delivery
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <Select
                  label="Type"
                  value={deliveryForm.type}
                  onChange={e => setDeliveryForm(f => ({ ...f, type: e.target.value }))}
                >
                  <option value="Hay">Hay</option>
                  <option value="Straw">Straw</option>
                </Select>
              </div>
              <div style={{ flex: 1 }}>
                <Select
                  label="Bale Type"
                  value={deliveryForm.baleType}
                  onChange={e => {
                    const bt = e.target.value;
                    setDeliveryForm(f => ({ ...f, baleType: bt, weightPerBale: String(BALE_DEFAULTS[bt] || 50) }));
                  }}
                >
                  <option value="square">Square</option>
                  <option value="round">Round</option>
                </Select>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <Input
                  label="Quantity (bales)"
                  type="number"
                  min="1"
                  value={deliveryForm.quantity}
                  onChange={e => setDeliveryForm(f => ({ ...f, quantity: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div style={{ flex: 1 }}>
                <Input
                  label="Weight/bale (lbs)"
                  type="number"
                  min="1"
                  value={deliveryForm.weightPerBale}
                  onChange={e => setDeliveryForm(f => ({ ...f, weightPerBale: e.target.value }))}
                  placeholder={String(BALE_DEFAULTS[deliveryForm.baleType] || 50)}
                />
              </div>
            </div>
            <label style={{
              display: "flex", alignItems: "center", gap: 10,
              padding: "10px 12px",
              background: deliveryForm.homeGrown ? "#f0f7f1" : "var(--cream)",
              borderRadius: "var(--radius)",
              border: `1.5px solid ${deliveryForm.homeGrown ? "var(--green3)" : "var(--cream3)"}`,
              cursor: "pointer", userSelect: "none",
            }}>
              <input
                type="checkbox"
                checked={deliveryForm.homeGrown}
                onChange={e => setDeliveryForm(f => ({
                  ...f,
                  homeGrown: e.target.checked,
                  cuttingNumber: e.target.checked ? f.cuttingNumber : "",
                  costPerBale: e.target.checked ? "" : f.costPerBale,
                }))}
                style={{ width: 18, height: 18, accentColor: "var(--green)", cursor: "pointer", flexShrink: 0 }}
              />
              <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>🌾 Home grown / own cut hay</span>
            </label>
            {deliveryForm.homeGrown ? (
              <Input
                label="Cutting #"
                type="text"
                value={deliveryForm.cuttingNumber}
                onChange={e => setDeliveryForm(f => ({ ...f, cuttingNumber: e.target.value }))}
                placeholder="e.g. 1st cutting, 2nd cutting"
              />
            ) : (
              <Input
                label="Cost per bale ($)"
                type="number"
                min="0"
                step="0.01"
                value={deliveryForm.costPerBale}
                onChange={e => setDeliveryForm(f => ({ ...f, costPerBale: e.target.value }))}
                placeholder="0.00"
              />
            )}
            <DateInputWithValidation
              label="Delivery Date"
              value={deliveryForm.date}
              onValueChange={val => setDeliveryForm(f => ({ ...f, date: val }))}
            />
            {pastureOptions.length > 0 && (
              <Select
                label="Assign to Pasture (optional)"
                value={deliveryForm.pastureId}
                onChange={e => setDeliveryForm(f => ({ ...f, pastureId: e.target.value }))}
              >
                <option value="">— None —</option>
                {pastureOptions.map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
            )}
            <Textarea
              label="Notes (optional)"
              value={deliveryForm.notes}
              onChange={e => setDeliveryForm(f => ({ ...f, notes: e.target.value }))}
              placeholder="Supplier, cutting #, quality, etc."
              rows={2}
            />
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <Btn
              onClick={handleSaveDelivery}
              disabled={saving || !deliveryForm.quantity || Number(deliveryForm.quantity) <= 0}
              style={{ flex: 1 }}
            >
              {saving ? "Saving…" : "Save Delivery"}
            </Btn>
            <Btn
              variant="secondary"
              onClick={() => { setShowDelivery(false); resetDeliveryForm(); }}
              style={{ flex: 1 }}
            >
              Cancel
            </Btn>
          </div>
        </Card>
      )}

      {/* Lots */}
      {hayLots.length === 0 ? (
        <Card style={{ textAlign: "center", padding: "32px 16px", marginBottom: 16 }}>
          <div style={{ fontSize: "2.2rem", marginBottom: 8 }}>🌾</div>
          <div style={{ color: "var(--muted)", fontSize: "0.9rem" }}>
            No hay on record.<br />Tap Log Delivery to add your first lot.
          </div>
        </Card>
      ) : (
        <div className="hl-hay-lots">
          {hayLots.map(lot => {
            const isExpanded = expandedLotId === lot.id;
            const isEditing = editingLotId === lot.id;
            const isUsage = usageLotId === lot.id;
            const lotTons = ((Number(lot.quantity) || 0) * (Number(lot.weightPerBale) || 0)) / 2000;
            const deliveredQty = deliveredQuantityForLot(lot, hayLogs);
            return (
              <Card key={lot.id} style={{ cursor: "pointer", padding: "14px 16px" }}>
                {/* Card header */}
                <div
                  onClick={() => toggleExpand(lot.id)}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: "1.3rem", flexShrink: 0 }}>{lot.type === "Straw" ? "🌾" : "🌿"}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem" }}>
                        {lot.type} · {lot.baleType.charAt(0).toUpperCase() + lot.baleType.slice(1)} Bales
                      </div>
                      <div className="hl-hay-lot-sub" style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 2 }}>
                        <span style={{ fontWeight: 600, color: "var(--green)" }}>
                          {deliveredQty != null ? `${deliveredQty.toLocaleString()} delivered` : `${lot.quantity.toLocaleString()} on hand`}
                        </span>
                        {deliveredQty != null && (
                          <span style={{ fontWeight: 600, color: lot.quantity === 0 ? "var(--danger2, #c0392b)" : "var(--ink)" }}>
                            {" · "}{lot.quantity.toLocaleString()} on hand
                          </span>
                        )}
                        {lot.pastureId && <span> · {lot.pastureId}</span>}
                        {lot.quantity === 0 && <span style={{ color: "var(--danger2, #c0392b)", marginLeft: 6 }}>Depleted</span>}
                      </div>
                    </div>
                  </div>
                  <div className="hl-hay-lot-meta">
                    {deliveredQty != null && <span><strong style={{ color: "var(--ink)" }}>{deliveredQty.toLocaleString()}</strong> delivered</span>}
                    <span><strong style={{ color: lot.quantity === 0 ? "var(--danger2, #c0392b)" : "var(--ink)" }}>{lot.quantity.toLocaleString()}</strong> on hand</span>
                    <span><strong style={{ color: "var(--ink)" }}>{lotTons.toFixed(1)}</strong> T</span>
                    <span>{lot.pastureId || "No pasture"}</span>
                    {lot.quantity === 0 && <span style={{ color: "var(--danger2, #c0392b)", fontWeight: 700 }}>Depleted</span>}
                  </div>
                  <span style={{ color: "var(--muted)", fontSize: "0.9rem", flexShrink: 0 }}>{isExpanded ? "▲" : "▼"}</span>
                </div>

                {/* Expanded detail view */}
                {isExpanded && !isEditing && !isUsage && (
                  <div style={{ marginTop: 14, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 16px", marginBottom: 14 }}>
                      <div>
                        <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Weight/Bale</div>
                        <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>{lot.weightPerBale} lbs</div>
                      </div>
                      <div>
                        <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Cost/Bale</div>
                        <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>
                          {lot.costPerBale > 0 ? `$${Number(lot.costPerBale).toFixed(2)}` : "—"}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Total Value</div>
                        <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>
                          {lot.costPerBale > 0 ? `$${(lot.quantity * lot.costPerBale).toFixed(2)}` : "—"}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Tonnage</div>
                        <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>
                          {((lot.quantity * lot.weightPerBale) / 2000).toFixed(2)} T
                        </div>
                      </div>
                      {lot.homeGrown && (
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Source</div>
                          <div style={{ fontWeight: 600, color: "var(--green)", fontSize: "0.92rem" }}>🌾 Home Grown</div>
                        </div>
                      )}
                      {lot.homeGrown && lot.cuttingNumber && (
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Cutting</div>
                          <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>{lot.cuttingNumber}</div>
                        </div>
                      )}
                      {lot.pastureId && (
                        <div style={{ gridColumn: "1 / -1" }}>
                          <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Pasture</div>
                          <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: "0.92rem" }}>{lot.pastureId}</div>
                        </div>
                      )}
                      {lot.notes && (
                        <div style={{ gridColumn: "1 / -1" }}>
                          <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Notes</div>
                          <div style={{ color: "var(--ink)", fontSize: "0.9rem" }}>{displayHayLogNotes(lot.notes)}</div>
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn size="sm" onClick={e => { e.stopPropagation(); startUsage(lot.id); }} style={{ flex: 1 }}>
                        Log Usage
                      </Btn>
                      <Btn size="sm" variant="brass" onClick={e => { e.stopPropagation(); startEdit(lot); }} style={{ flex: 1 }}>
                        Edit
                      </Btn>
                      <Btn size="sm" variant="danger" onClick={e => { e.stopPropagation(); handleDeleteLot(lot.id); }}>
                        Delete
                      </Btn>
                    </div>
                  </div>
                )}

                {/* Edit form */}
                {isExpanded && isEditing && editForm && (
                  <div style={{ marginTop: 14, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
                    <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "0.95rem", color: "var(--brass2, #b8860b)", marginBottom: 12 }}>
                      Edit Lot
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <Select
                            label="Type"
                            value={editForm.type}
                            onChange={e => setEditForm(f => ({ ...f, type: e.target.value }))}
                          >
                            <option value="Hay">Hay</option>
                            <option value="Straw">Straw</option>
                          </Select>
                        </div>
                        <div style={{ flex: 1 }}>
                          <Select
                            label="Bale Type"
                            value={editForm.baleType}
                            onChange={e => setEditForm(f => ({ ...f, baleType: e.target.value }))}
                          >
                            <option value="square">Square</option>
                            <option value="round">Round</option>
                          </Select>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <Input
                            label="Bales on hand"
                            type="number"
                            min="0"
                            value={editForm.quantity}
                            onChange={e => setEditForm(f => ({ ...f, quantity: e.target.value }))}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <Input
                            label="Weight/bale (lbs)"
                            type="number"
                            min="1"
                            value={editForm.weightPerBale}
                            onChange={e => setEditForm(f => ({ ...f, weightPerBale: e.target.value }))}
                          />
                        </div>
                      </div>
                      <label style={{
                        display: "flex", alignItems: "center", gap: 10,
                        padding: "10px 12px",
                        background: editForm.homeGrown ? "#f0f7f1" : "var(--cream)",
                        borderRadius: "var(--radius)",
                        border: `1.5px solid ${editForm.homeGrown ? "var(--green3)" : "var(--cream3)"}`,
                        cursor: "pointer", userSelect: "none",
                      }}>
                        <input
                          type="checkbox"
                          checked={!!editForm.homeGrown}
                          onChange={e => setEditForm(f => ({
                            ...f,
                            homeGrown: e.target.checked,
                            cuttingNumber: e.target.checked ? f.cuttingNumber : "",
                            costPerBale: e.target.checked ? "" : f.costPerBale,
                          }))}
                          style={{ width: 18, height: 18, accentColor: "var(--green)", cursor: "pointer", flexShrink: 0 }}
                        />
                        <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>🌾 Home grown / own cut hay</span>
                      </label>
                      {editForm.homeGrown ? (
                        <Input
                          label="Cutting #"
                          type="text"
                          value={editForm.cuttingNumber}
                          onChange={e => setEditForm(f => ({ ...f, cuttingNumber: e.target.value }))}
                          placeholder="e.g. 1st cutting, 2nd cutting"
                        />
                      ) : (
                        <Input
                          label="Cost per bale ($)"
                          type="number"
                          min="0"
                          step="0.01"
                          value={editForm.costPerBale}
                          onChange={e => setEditForm(f => ({ ...f, costPerBale: e.target.value }))}
                          placeholder="0.00"
                        />
                      )}
                      {pastureOptions.length > 0 && (
                        <Select
                          label="Assign to Pasture (optional)"
                          value={editForm.pastureId}
                          onChange={e => setEditForm(f => ({ ...f, pastureId: e.target.value }))}
                        >
                          <option value="">— None —</option>
                          {pastureOptions.map(p => <option key={p} value={p}>{p}</option>)}
                        </Select>
                      )}
                      <Textarea
                        label="Notes (optional)"
                        value={editForm.notes}
                        onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))}
                        rows={2}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                      <Btn onClick={handleSaveEdit} disabled={saving || !canSaveLotEdit} style={{ flex: 1 }}>
                        {saving ? "Saving…" : "Save Changes"}
                      </Btn>
                      <Btn variant="secondary" onClick={cancelLotEdit} style={{ flex: 1 }}>
                        Cancel
                      </Btn>
                    </div>
                  </div>
                )}

                {/* Usage form */}
                {isExpanded && isUsage && (
                  <div style={{ marginTop: 14, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
                    <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "0.95rem", color: "var(--green)", marginBottom: 12 }}>
                      Log Usage
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <Input
                        label={`Quantity Used (bales, max ${lot.quantity})`}
                        type="number"
                        min="1"
                        max={lot.quantity}
                        value={usageForm.quantity}
                        onChange={e => setUsageForm(f => ({ ...f, quantity: e.target.value }))}
                        placeholder="0"
                      />
                      <DateInputWithValidation
                        label="Date Used"
                        value={usageForm.date}
                        onValueChange={val => setUsageForm(f => ({ ...f, date: val }))}
                      />
                      {pastureOptions.length > 0 && (
                        <Select
                          label="Pasture (optional)"
                          value={usageForm.pastureId}
                          onChange={e => setUsageForm(f => ({ ...f, pastureId: e.target.value }))}
                        >
                          <option value="">— None —</option>
                          {pastureOptions.map(p => <option key={p} value={p}>{p}</option>)}
                        </Select>
                      )}
                      <Textarea
                        label="Notes (optional)"
                        value={usageForm.notes}
                        onChange={e => setUsageForm(f => ({ ...f, notes: e.target.value }))}
                        rows={2}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                      <Btn
                        onClick={handleLogUsage}
                        disabled={saving || !usageForm.quantity || Number(usageForm.quantity) <= 0}
                        style={{ flex: 1 }}
                      >
                        {saving ? "Saving…" : "Log Usage"}
                      </Btn>
                      <Btn variant="secondary" onClick={() => setUsageLotId(null)} style={{ flex: 1 }}>
                        Cancel
                      </Btn>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Settings */}
      <Card style={{ marginBottom: 12, padding: "16px 18px" }}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem", marginBottom: 10 }}>
          Daily Consumption Rate
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ width: 90, flexShrink: 0 }}>
            <Input
              label=""
              type="number"
              min="0"
              step="0.1"
              value={dailyRate}
              onChange={e => persistDailyRateOverride(e.target.value)}
              placeholder=""
            />
          </div>
          <span style={{ color: "var(--muted)", fontSize: "0.9rem" }}>bales / day</span>
          {dailyRateOverride != null && (
            <button
              type="button"
              onClick={() => persistDailyRateOverride(null)}
              style={{ background: "none", border: "none", padding: 0, color: "var(--green)", fontWeight: 700, fontSize: "0.82rem", cursor: "pointer", fontFamily: "inherit" }}
            >
              Use last 7 days
            </button>
          )}
        </div>
        <div style={{ fontSize: "0.76rem", color: "var(--muted)", marginTop: 6 }}>
          {calculatedRate.balesFed > 0
            ? `Based on last 7 days: ${calculatedRate.balesFed.toLocaleString()} bales fed.`
            : "No hay fed in the last 7 days."}
          {" "}Used to calculate days of hay remaining.
          {dailyRateOverride != null ? " This rate was edited by hand." : ""}
        </div>
      </Card>

      {/* History */}
      <Card style={{ padding: "16px 18px" }}>
        <button
          onClick={() => setShowHistory(s => !s)}
          style={{
            width: "100%", background: "none", border: "none", padding: 0,
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between",
          }}
        >
          <span style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, color: "var(--ink)", fontSize: "0.95rem" }}>
            Transaction History ({hayLogs.length})
          </span>
          <span style={{ color: "var(--muted)", fontSize: "0.9rem" }}>{showHistory ? "▲" : "▼"}</span>
        </button>
        {showHistory && (
          <div style={{ marginTop: 12 }}>
            {sortedLogs.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: "0.87rem", textAlign: "center", padding: "12px 0" }}>
                No transactions yet.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sortedLogs.map(log => {
                  const parentLot = hayLots.find(l => l.id === log.lotId);
                  const historyBaleType = baleTypeFromLog(log, lotsById, harvestsById);
                  const isDelivery = log.action === "delivery";
                  const isAdjustment = log.action === "adjustment";
                  const adjustmentAdds = isAdjustment && String(log.notes || "").includes("(+)");
                  const isEditingLog = editingLogId === log.id;
                  return (
                    <div
                      key={log.id}
                      style={{
                        display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 10px",
                        background: isDelivery || adjustmentAdds ? "#f0f7f1" : "#fef9f0",
                        borderRadius: 6,
                        borderLeft: `3px solid ${isDelivery || adjustmentAdds ? "var(--green)" : "var(--brass)"}`,
                      }}
                    >
                      <span style={{ fontSize: "1rem", flexShrink: 0, marginTop: 1, color: isDelivery || adjustmentAdds ? "var(--green)" : "var(--brass)" }}>
                        {isDelivery || adjustmentAdds ? "+" : "−"}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {isEditingLog && logEditForm ? (
                          <div>
                            <div style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: "0.9rem", color: "var(--brass2, #b8860b)", marginBottom: 10 }}>
                              Edit {isDelivery ? "Delivery" : isAdjustment ? "Adjustment" : "Usage"}
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                              <Input
                                label="Quantity (bales)"
                                type="number"
                                min="1"
                                value={logEditForm.quantity}
                                onChange={e => setLogEditForm(f => ({ ...f, quantity: e.target.value }))}
                              />
                              <DateInputWithValidation
                                label={isDelivery ? "Delivery Date" : "Date Used"}
                                value={logEditForm.date}
                                onValueChange={val => setLogEditForm(f => ({ ...f, date: val }))}
                              />
                              {pastureOptions.length > 0 && (
                                <Select
                                  label="Pasture (optional)"
                                  value={logEditForm.pastureId}
                                  onChange={e => setLogEditForm(f => ({ ...f, pastureId: e.target.value }))}
                                >
                                  <option value="">— None —</option>
                                  {pastureOptions.map(p => <option key={p} value={p}>{p}</option>)}
                                </Select>
                              )}
                              <Textarea
                                label="Notes (optional)"
                                value={logEditForm.notes}
                                onChange={e => setLogEditForm(f => ({ ...f, notes: e.target.value }))}
                                rows={2}
                              />
                            </div>
                            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                              <Btn onClick={handleSaveLogEdit} disabled={saving || !canSaveLogEdit} style={{ flex: 1 }}>
                                {saving ? "Saving…" : "Save Changes"}
                              </Btn>
                              <Btn variant="secondary" onClick={cancelLogEdit} style={{ flex: 1 }}>
                                Cancel
                              </Btn>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div style={{ fontWeight: 600, fontSize: "0.88rem", color: isDelivery || adjustmentAdds ? "var(--green)" : "var(--brass2, #b8860b)" }}>
                              {isDelivery || adjustmentAdds ? "+" : "−"}{Math.abs(Number(log.quantity) || 0)} bales · {isDelivery ? "Delivery" : isAdjustment ? "Adjustment" : "Usage"}
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: 2 }}>
                              {log.date || "—"}
                              {(parentLot || historyBaleType) && ` · ${parentLot ? `${parentLot.type} ${parentLot.baleType}` : `Hay ${historyBaleType}`}`}
                              {log.pastureId && ` · ${log.pastureId}`}
                              {displayHayLogNotes(log.notes) && ` · ${displayHayLogNotes(log.notes)}`}
                            </div>
                            {!isAdjustment && (
                              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                                <Btn size="sm" variant="brass" onClick={() => startLogEdit(log)}>
                                  Edit
                                </Btn>
                                {log.action === "usage" && (
                                  <Btn size="sm" variant="danger" onClick={() => handleDeleteUsage(log)}>
                                    Delete
                                  </Btn>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
