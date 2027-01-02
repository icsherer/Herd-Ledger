export const HAY_TYPES = ["Grass", "Alfalfa", "Teff", "Mix", "Other"];
export const PRODUCTION_BALE_TYPES = ["Round", "Small square", "Large square", "Other"];
export const HAY_HARVEST_NOTE_PREFIX = "hayHarvest:";

export function emptyHarvestForm(today) {
  return {
    fieldName: "",
    harvestDate: today,
    cuttingNumber: "",
    balesProduced: "",
    hayType: "Grass",
    hayTypeOther: "",
    baleType: "Round",
    baleTypeOther: "",
    notes: "",
  };
}

export function harvestToForm(harvest) {
  return {
    fieldName: harvest.fieldName || "",
    harvestDate: harvest.harvestDate || "",
    cuttingNumber: harvest.cuttingNumber || "",
    balesProduced: String(harvest.balesProduced ?? ""),
    hayType: harvest.hayType || "Grass",
    hayTypeOther: harvest.hayTypeOther || "",
    baleType: harvest.baleType || "Round",
    baleTypeOther: harvest.baleTypeOther || "",
    notes: harvest.notes || "",
  };
}

export function hayHarvestNote(harvestId, extra) {
  const token = `${HAY_HARVEST_NOTE_PREFIX}${harvestId}`;
  const text = String(extra || "").trim();
  return text ? `${token} ${text}` : token;
}

export function haySalePriceError(pricePerBale, totalAmount) {
  if (pricePerBale !== "" && pricePerBale != null) {
    const price = Number(pricePerBale);
    if (!Number.isFinite(price) || price < 0) return "Price per bale cannot be negative.";
  }
  if (totalAmount !== "" && totalAmount != null) {
    const total = Number(totalAmount);
    if (!Number.isFinite(total) || total < 0) return "Sale total cannot be negative.";
  }
  return "";
}

export function harvestMoveUndoError(move, lot, logs) {
  if (!move) return "That move is no longer recorded.";
  if (!lot) return "";
  if (Number(lot.quantity) !== Number(move.quantity)) {
    return "This lot has already been used. Undo is only available while the moved bales are still in inventory.";
  }
  const used = (logs || []).some(log => log.lotId === lot.id && log.action === "usage" && (Number(log.quantity) || 0) > 0);
  if (used) return "This lot has already been used. Undo is only available while the moved bales are still in inventory.";
  return "";
}

export function inventoryBaleType(baleType) {
  return baleType === "Round" ? "round" : "square";
}

export function inventoryWeightDefault(baleType) {
  if (baleType === "Round") return 1200;
  if (baleType === "Large square") return 800;
  return 50;
}

export function harvestLabel(harvest) {
  const hay = harvest.hayType === "Other" ? (harvest.hayTypeOther || "Other") : harvest.hayType;
  const bale = harvest.baleType === "Other" ? (harvest.baleTypeOther || "Other") : harvest.baleType;
  return `${hay} · ${bale}`;
}

export function harvestTotals(harvest, moves, sales) {
  const produced = Number(harvest?.balesProduced) || 0;
  const moved = (moves || [])
    .filter(move => move.harvestId === harvest.id)
    .reduce((sum, move) => sum + (Number(move.quantity) || 0), 0);
  const sold = (sales || [])
    .filter(sale => sale.harvestId === harvest.id)
    .reduce((sum, sale) => sum + (Number(sale.quantity) || 0), 0);
  return {
    produced,
    moved,
    sold,
    remaining: Math.max(0, produced - moved - sold),
  };
}

export function saleTotal(quantity, pricePerBale, editedTotal) {
  if (editedTotal !== "" && editedTotal != null && Number.isFinite(Number(editedTotal))) {
    return Number(editedTotal);
  }
  const qty = Number(quantity) || 0;
  if (pricePerBale === "" || pricePerBale == null) return null;
  const price = Number(pricePerBale);
  if (!Number.isFinite(price) || price < 0) return null;
  return Math.round(qty * price * 100) / 100;
}

export function hayProductionYearOptions(harvests, sales, currentYear) {
  const years = new Set();
  if (currentYear) years.add(String(currentYear));
  for (const harvest of harvests || []) {
    const year = String(harvest.harvestDate || "").slice(0, 4);
    if (/^\d{4}$/.test(year)) years.add(year);
  }
  for (const sale of sales || []) {
    const year = String(sale.saleDate || "").slice(0, 4);
    if (/^\d{4}$/.test(year)) years.add(year);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

export function hayProductionYearTotals({ harvests, moves, sales, year }) {
  const selected = String(year || "");
  const yearHarvests = (harvests || []).filter(harvest => String(harvest.harvestDate || "").startsWith(selected));
  const harvestIds = new Set(yearHarvests.map(harvest => harvest.id));
  const produced = yearHarvests.reduce((sum, harvest) => sum + (Number(harvest.balesProduced) || 0), 0);
  const moved = (moves || [])
    .filter(move => harvestIds.has(move.harvestId))
    .reduce((sum, move) => sum + (Number(move.quantity) || 0), 0);
  const yearSales = (sales || []).filter(sale => String(sale.saleDate || "").startsWith(selected));
  const sold = yearSales.reduce((sum, sale) => sum + (Number(sale.quantity) || 0), 0);
  const revenue = yearSales.reduce((sum, sale) => sum + (Number(sale.totalAmount) || 0), 0);
  const remaining = yearHarvests.reduce((sum, harvest) => sum + harvestTotals(harvest, moves, sales).remaining, 0);
  return { produced, sold, moved, remaining, revenue };
}

export function buildHarvestRecord(form, { id, sanitizeDate }) {
  const fieldName = String(form.fieldName || "").trim();
  const harvestDate = typeof sanitizeDate === "function" ? sanitizeDate(form.harvestDate) : form.harvestDate;
  const bales = Number(form.balesProduced);
  if (!fieldName || !harvestDate || !Number.isFinite(bales) || bales <= 0) return null;
  if (form.hayType === "Other" && !String(form.hayTypeOther || "").trim()) return null;
  if (form.baleType === "Other" && !String(form.baleTypeOther || "").trim()) return null;
  return {
    id,
    fieldName,
    harvestDate,
    cuttingNumber: String(form.cuttingNumber || "").trim() || null,
    balesProduced: bales,
    hayType: form.hayType,
    hayTypeOther: form.hayType === "Other" ? String(form.hayTypeOther).trim() : null,
    baleType: form.baleType,
    baleTypeOther: form.baleType === "Other" ? String(form.baleTypeOther).trim() : null,
    notes: String(form.notes || "").trim() || null,
  };
}
