export const BALE_DEFAULTS = { square: 50, round: 1200 };

export function emptyDelivery(today) {
  return {
    type: "Hay",
    baleType: "square",
    quantity: "",
    weightPerBale: "50",
    costPerBale: "",
    pastureId: "",
    date: today,
    notes: "",
    homeGrown: false,
    cuttingNumber: "",
  };
}

export function emptyUsage(today) {
  return { quantity: "", date: today, pastureId: "", notes: "" };
}

export function lotToEditForm(lot) {
  return {
    type: lot.type || "Hay",
    baleType: lot.baleType || "square",
    quantity: String(lot.quantity ?? ""),
    weightPerBale: String(lot.weightPerBale ?? ""),
    costPerBale: lot.homeGrown ? "" : String(lot.costPerBale || ""),
    pastureId: lot.pastureId || "",
    notes: lot.notes || "",
    homeGrown: !!lot.homeGrown,
    cuttingNumber: lot.cuttingNumber || "",
  };
}

export function logToEditForm(log) {
  return {
    quantity: String(log.quantity ?? ""),
    date: log.date || "",
    pastureId: log.pastureId || "",
    notes: log.notes || "",
  };
}

export function inventoryTotals(hayLots) {
  const lots = hayLots || [];
  const squareBales = lots.reduce((s, l) => l.baleType === "square" ? s + (Number(l.quantity) || 0) : s, 0);
  const roundBales = lots.reduce((s, l) => l.baleType === "round" ? s + (Number(l.quantity) || 0) : s, 0);
  const totalBales = squareBales + roundBales;
  const totalTons = lots.reduce((s, l) => s + ((Number(l.quantity) || 0) * (Number(l.weightPerBale) || 0) / 2000), 0);
  const totalValue = lots.reduce((s, l) => s + ((Number(l.quantity) || 0) * (Number(l.costPerBale) || 0)), 0);
  return { squareBales, roundBales, totalBales, totalTons, totalValue };
}

export function lotFromEditForm(existingLot, editForm) {
  if (!existingLot || !editForm) return null;
  const qty = Number(editForm.quantity);
  if (isNaN(qty) || qty < 0) return null;
  const homeGrown = !!editForm.homeGrown;
  const cutting = String(editForm.cuttingNumber || "").trim();
  return {
    ...existingLot,
    type: editForm.type,
    baleType: editForm.baleType,
    quantity: qty,
    weightPerBale: Number(editForm.weightPerBale) || BALE_DEFAULTS[editForm.baleType] || 50,
    costPerBale: homeGrown ? 0 : (Number(editForm.costPerBale) || 0),
    pastureId: editForm.pastureId || null,
    notes: editForm.notes || null,
    homeGrown,
    cuttingNumber: homeGrown && cutting ? cutting : null,
  };
}

/**
 * Apply an edit to a delivery or usage log.
 * Quantity changes also adjust the parent lot so on-hand inventory stays consistent.
 * Returns null when the edit is invalid (non-positive quantity, or a delivery
 * reduction that would drive the lot below zero).
 */
export function applyHayLogEdit({ lot, log, form, sanitizeDate }) {
  if (!log || !form) return null;
  const requestedQty = Number(form.quantity);
  if (!requestedQty || requestedQty <= 0) return null;

  const oldQty = Number(log.quantity) || 0;
  let appliedQty = requestedQty;
  let nextLot = lot || null;

  if (lot) {
    const current = Number(lot.quantity) || 0;
    if (log.action === "usage") {
      const maxUsage = current + oldQty;
      appliedQty = Math.min(requestedQty, maxUsage);
      nextLot = { ...lot, quantity: current + oldQty - appliedQty };
    } else if (log.action === "delivery") {
      const nextQty = current + (requestedQty - oldQty);
      if (nextQty < 0) return null;
      nextLot = { ...lot, quantity: nextQty };
    }
  }

  const dateSan = typeof sanitizeDate === "function" ? sanitizeDate(form.date) : form.date;
  const nextLog = {
    ...log,
    quantity: appliedQty,
    date: dateSan || log.date || null,
    pastureId: form.pastureId || null,
    notes: form.notes || null,
  };

  return { lot: nextLot, log: nextLog };
}
