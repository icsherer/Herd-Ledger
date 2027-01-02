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
    notes: displayHayLogNotes(lot.notes) || "",
    homeGrown: !!lot.homeGrown,
    cuttingNumber: lot.cuttingNumber || "",
  };
}

export function logToEditForm(log) {
  return {
    quantity: String(log.quantity ?? ""),
    date: log.date || "",
    pastureId: log.pastureId || "",
    notes: displayHayLogNotes(log.notes) || "",
  };
}

export const PASTURE_FEED_NOTE_PREFIX = "pastureFeed:";

export function isHayFeedType(feedType) {
  return feedType === "Hay Bale" || feedType === "Round Bale" || feedType === "Square Bale";
}

export function baleTypeForFeedType(feedType) {
  if (feedType === "Round Bale") return "round";
  if (feedType === "Square Bale") return "square";
  return null;
}

export function resolveBaleTypeForFeed(feedType, hayLots) {
  const explicit = baleTypeForFeedType(feedType);
  if (explicit) return explicit;
  if (feedType !== "Hay Bale") return null;
  const hayOnly = (hayLots || []).filter(lot => lot.type !== "Straw" && (Number(lot.quantity) || 0) > 0);
  const hasRound = hayOnly.some(lot => lot.baleType === "round");
  const hasSquare = hayOnly.some(lot => lot.baleType === "square");
  if (hasRound && !hasSquare) return "round";
  if (hasSquare && !hasRound) return "square";
  return null;
}

export function pastureFeedAppliesToBaleType(feedType, baleType, hayLots) {
  if (feedType === "Round Bale") return baleType === "round";
  if (feedType === "Square Bale") return baleType === "square";
  if (feedType !== "Hay Bale") return false;
  const resolved = resolveBaleTypeForFeed("Hay Bale", hayLots);
  if (resolved) return resolved === baleType;
  // Both bale types are on hand, so Hay Bale can come from either. A count of
  // either type treats those feedings as already reflected for that inventory.
  return baleType === "round" || baleType === "square";
}

export function pastureFeedHayLogNote(feedEntryId, userNotes) {
  const token = `${PASTURE_FEED_NOTE_PREFIX}${feedEntryId}`;
  const extra = String(userNotes || "").trim();
  return extra ? `${token} ${extra}` : token;
}

export function hayLogPastureFeedId(notes) {
  const match = String(notes || "").match(/^pastureFeed:(\S+)/);
  return match ? match[1] : null;
}

export function displayHayLogNotes(notes) {
  const text = String(notes || "")
    .replace(/^pastureFeed:\S+\s*/, "")
    .replace(/^hayHarvest:\S+\s*/, "")
    .replace(/\s*hayLot:[^|\s]+\|\S+\s*$/, "")
    .trim();
  return text || null;
}

export function hayHarvestToken(notes) {
  return String(notes || "").match(/^hayHarvest:\S+/)?.[0] || null;
}

export function hayHarvestIdFromNotes(notes) {
  const match = String(notes || "").match(/^hayHarvest:(\S+)/);
  return match ? match[1] : null;
}

export function hayLotStampFromNotes(notes) {
  return String(notes || "").match(/hayLot:[^|\s]+\|\S+/)?.[0] || null;
}

export function hayLotStamp(type, baleType) {
  return `hayLot:${type || "Hay"}|${baleType || "square"}`;
}

export function stampHayLotOnNotes(notes, type, baleType) {
  const stamp = hayLotStamp(type, baleType);
  const text = String(notes || "").replace(/\s*hayLot:[^|\s]+\|\S+\s*$/, "").trim();
  return text ? `${text} ${stamp}` : stamp;
}

export function preserveHayLotNotes(existingNotes, userNotes) {
  const visible = displayHayLogNotes(userNotes) || "";
  const harvest = hayHarvestToken(existingNotes);
  if (harvest) return visible ? `${harvest} ${visible}` : harvest;
  return visible || null;
}

export function preserveHayLogNotes(existingNotes, userNotes) {
  const visible = displayHayLogNotes(userNotes) || "";
  const feedId = hayLogPastureFeedId(existingNotes);
  const harvest = hayHarvestToken(existingNotes);
  const stamp = hayLotStampFromNotes(existingNotes);
  let text = visible;
  if (feedId) text = pastureFeedHayLogNote(feedId, visible);
  else if (harvest) text = visible ? `${harvest} ${visible}` : harvest;
  if (stamp) text = text ? `${text} ${stamp}` : stamp;
  return text || null;
}

export function inventoryBaleTypeFromHarvest(baleType) {
  if (!baleType) return undefined;
  return baleType === "Round" || baleType === "round" ? "round" : "square";
}

export function baleTypeFromLog(log, lotsById, harvestsById) {
  const lot = log?.lotId ? lotsById?.get(log.lotId) : null;
  if (lot?.baleType) return lot.baleType;
  const stampType = hayLotStampFromNotes(log?.notes)?.split("|")[1];
  if (stampType) return stampType;
  const harvestId = hayHarvestIdFromNotes(log?.notes);
  const harvest = harvestId && harvestsById ? harvestsById.get(harvestId) : null;
  return inventoryBaleTypeFromHarvest(harvest?.baleType);
}

export function syncLotNotesToDeliveryLogs(hayLogs, lotId, lotNotes) {
  return (hayLogs || []).map(log => {
    if (log.lotId !== lotId || log.action !== "delivery") return log;
    return { ...log, notes: preserveHayLogNotes(log.notes, lotNotes) };
  });
}

export function hayUsageQuantityError(quantity, available) {
  const qty = Number(quantity);
  const onHand = Number(available) || 0;
  if (!Number.isFinite(qty) || qty <= 0) return "Enter how many bales were used.";
  if (qty > onHand) return `Only ${onHand} bale${onHand === 1 ? "" : "s"} ${onHand === 1 ? "is" : "are"} available.`;
  return "";
}

export function deliveredQuantityForLot(lot, hayLogs) {
  if (!lot) return null;
  const deliveries = (hayLogs || []).filter(log => log.lotId === lot.id && log.action === "delivery");
  if (deliveries.length === 0) return null;
  return deliveries.reduce((sum, log) => sum + (Number(log.quantity) || 0), 0);
}

function yearOf(date) {
  const year = String(date || "").slice(0, 4);
  return /^\d{4}$/.test(year) ? year : null;
}

function addBaleQty(bucket, baleType, quantity) {
  const qty = Number(quantity) || 0;
  if (baleType === "round") bucket.round += qty;
  else if (baleType === "square") bucket.square += qty;
  else bucket.other += qty;
}

export function hayYearOptions(hayLogs, pastureFeedLogs, currentYear) {
  const years = new Set();
  if (currentYear) years.add(String(currentYear));
  for (const log of hayLogs || []) {
    const year = yearOf(log.date);
    if (year) years.add(year);
  }
  for (const entry of flattenPastureFeedLogs(pastureFeedLogs)) {
    if (!isHayFeedType(entry.feedType)) continue;
    const year = yearOf(entry.date);
    if (year) years.add(year);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

function dateInWindow(date, fromDate, toDate) {
  const day = String(date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  if (fromDate && day < fromDate) return false;
  if (toDate && day > toDate) return false;
  return true;
}

function shiftISODate(iso, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return null;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/**
 * Used bales in a date window. Manual usage logs and pasture hay feedings are
 * each counted once. Linked usage logs are skipped when the pasture feeding
 * itself is counted, and count-baseline markers and count adjustments are ignored.
 */
export function hayUsedTotals({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, fromDate, toDate, year }) {
  const lotsById = new Map((hayLots || []).map(lot => [lot.id, lot]));
  const harvestsById = new Map((hayHarvests || []).map(harvest => [harvest.id, harvest]));
  const used = { round: 0, square: 0, other: 0 };
  const feeds = flattenPastureFeedLogs(pastureFeedLogs).filter(entry => isHayFeedType(entry.feedType));
  const countedFeedIds = new Set();
  const inWindow = (date) => year ? yearOf(date) === String(year) : dateInWindow(date, fromDate, toDate);

  for (const entry of feeds) {
    if (!inWindow(entry.date)) continue;
    countedFeedIds.add(String(entry.id));
    const linked = linkedHayLogsForPastureFeed(hayLogs, entry.id)
      .filter(log => log.action === "usage" && !isCountBaselineLog(log) && (Number(log.quantity) || 0) > 0);
    if (linked.length > 0) {
      for (const log of linked) {
        addBaleQty(used, baleTypeFromLog(log, lotsById, harvestsById), log.quantity);
      }
    } else {
      addBaleQty(used, resolveBaleTypeForFeed(entry.feedType, hayLots), entry.quantity);
    }
  }

  for (const log of hayLogs || []) {
    if (log.action !== "usage" || isCountBaselineLog(log)) continue;
    if ((Number(log.quantity) || 0) <= 0) continue;
    if (!inWindow(log.date)) continue;
    const feedId = hayLogPastureFeedId(log.notes);
    if (feedId && countedFeedIds.has(feedId)) continue;
    addBaleQty(used, baleTypeFromLog(log, lotsById, harvestsById), log.quantity);
  }

  return {
    usedRound: used.round,
    usedSquare: used.square,
    usedOther: used.other,
    usedTotal: used.round + used.square + used.other,
  };
}

/**
 * Yearly delivered comes from delivery logs. Yearly used uses the same
 * once-only counting as the daily rate.
 */
export function hayYearlyTotals({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, year }) {
  const selectedYear = String(year || "");
  const lotsById = new Map((hayLots || []).map(lot => [lot.id, lot]));
  const harvestsById = new Map((hayHarvests || []).map(harvest => [harvest.id, harvest]));
  const delivered = { round: 0, square: 0, other: 0 };

  for (const log of hayLogs || []) {
    if (log.action !== "delivery" || yearOf(log.date) !== selectedYear) continue;
    addBaleQty(delivered, baleTypeFromLog(log, lotsById, harvestsById), log.quantity);
  }

  const used = hayUsedTotals({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, year: selectedYear });
  return {
    deliveredRound: delivered.round,
    deliveredSquare: delivered.square,
    deliveredOther: delivered.other,
    deliveredTotal: delivered.round + delivered.square + delivered.other,
    ...used,
  };
}

/** Last 7 calendar days, including today. Rate is total bales fed divided by 7, to 1 decimal. */
export function hayDailyRateFromHistory({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, today }) {
  const toDate = String(today || "");
  const fromDate = shiftISODate(toDate, -6);
  if (!fromDate || !toDate) {
    return { fromDate: null, toDate: null, balesFed: 0, rate: null, usedRound: 0, usedSquare: 0, usedOther: 0 };
  }
  const used = hayUsedTotals({ hayLots, hayLogs, pastureFeedLogs, hayHarvests, fromDate, toDate });
  const balesFed = used.usedTotal;
  const rate = balesFed > 0 ? Math.round((balesFed / 7) * 10) / 10 : null;
  return { fromDate, toDate, balesFed, rate, ...used };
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
    notes: preserveHayLotNotes(existingLot.notes, editForm.notes),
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
      if (requestedQty > maxUsage) return null;
      appliedQty = requestedQty;
      nextLot = { ...lot, quantity: current + oldQty - appliedQty };
    } else if (log.action === "delivery") {
      const nextQty = current + (requestedQty - oldQty);
      if (nextQty < 0) return null;
      nextLot = { ...lot, quantity: nextQty };
    }
  }

  const dateSan = typeof sanitizeDate === "function" ? sanitizeDate(form.date) : form.date;
  if (!dateSan) return null;
  const nextLog = {
    ...log,
    quantity: appliedQty,
    date: dateSan,
    pastureId: form.pastureId || null,
    notes: preserveHayLogNotes(log.notes, form.notes),
  };

  if (nextLot && log.action === "delivery") {
    nextLot = { ...nextLot, notes: preserveHayLotNotes(lot?.notes || log.notes, form.notes) };
  }

  return { lot: nextLot, log: nextLog };
}

function lotSortForDeduction(a, b, pastureName) {
  const aMatch = pastureName && a.pastureId === pastureName ? 0 : 1;
  const bMatch = pastureName && b.pastureId === pastureName ? 0 : 1;
  if (aMatch !== bMatch) return aMatch - bMatch;
  return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
}

export function deductHayFromLots(hayLots, { quantity, baleType, pastureName }) {
  let remaining = Math.max(0, Number(quantity) || 0);
  const deductions = [];
  const nextLots = (hayLots || []).map(lot => ({ ...lot }));
  const ordered = [...nextLots].sort((a, b) => lotSortForDeduction(a, b, pastureName));

  for (const lot of ordered) {
    if (remaining <= 0) break;
    if (lot.type === "Straw") continue;
    if (baleType && lot.baleType !== baleType) continue;
    const available = Number(lot.quantity) || 0;
    if (available <= 0) continue;
    const take = Math.min(available, remaining);
    const idx = nextLots.findIndex(l => l.id === lot.id);
    nextLots[idx] = { ...nextLots[idx], quantity: available - take };
    deductions.push({ lotId: lot.id, quantity: take });
    remaining -= take;
  }

  return {
    lots: nextLots,
    deductions,
    deducted: (Number(quantity) || 0) - remaining,
  };
}

export function linkedHayLogsForPastureFeed(hayLogs, feedEntryId) {
  const id = String(feedEntryId);
  return (hayLogs || []).filter(log => hayLogPastureFeedId(log.notes) === id);
}

export function isCountBaselineLog(log) {
  return Boolean(hayLogPastureFeedId(log?.notes)) && String(log?.notes || "").includes("Count baseline");
}

export function pastureFeedIsCountBaselined(hayLogs, feedEntryId) {
  return linkedHayLogsForPastureFeed(hayLogs, feedEntryId).some(isCountBaselineLog);
}

export function reversePastureHayFeed({ hayLots, hayLogs, feedEntryId }) {
  const linked = linkedHayLogsForPastureFeed(hayLogs, feedEntryId);
  const nextLots = (hayLots || []).map(lot => ({ ...lot }));
  for (const log of linked) {
    const idx = nextLots.findIndex(l => l.id === log.lotId);
    if (idx === -1) continue;
    nextLots[idx] = {
      ...nextLots[idx],
      quantity: (Number(nextLots[idx].quantity) || 0) + (Number(log.quantity) || 0),
    };
  }
  return {
    hayLots: nextLots,
    hayLogs: (hayLogs || []).filter(log => hayLogPastureFeedId(log.notes) !== String(feedEntryId)),
    restoredLogs: linked,
  };
}

export function applyPastureHayFeed({ hayLots, hayLogs, feedEntry, pastureName, createId }) {
  if (!feedEntry || !isHayFeedType(feedEntry.feedType)) {
    return { hayLots: hayLots || [], hayLogs: hayLogs || [], newLogs: [], changedLots: [] };
  }
  const { lots, deductions } = deductHayFromLots(hayLots, {
    quantity: feedEntry.quantity,
    baleType: resolveBaleTypeForFeed(feedEntry.feedType, hayLots),
    pastureName,
  });
  const makeId = typeof createId === "function" ? createId : () => crypto.randomUUID();
  const newLogs = deductions.map(d => ({
    id: makeId(),
    lotId: d.lotId,
    action: "usage",
    quantity: d.quantity,
    date: feedEntry.date || null,
    pastureId: pastureName || null,
    notes: pastureFeedHayLogNote(feedEntry.id, feedEntry.notes),
  }));
  const previous = hayLots || [];
  return {
    hayLots: lots,
    hayLogs: [...newLogs, ...(hayLogs || [])],
    newLogs,
    changedLots: lots.filter(lot => {
      const prev = previous.find(p => p.id === lot.id);
      return prev && Number(prev.quantity) !== Number(lot.quantity);
    }),
  };
}

export function syncPastureHayFeed({ hayLots, hayLogs, previousEntry, nextEntry, pastureName, createId }) {
  // A saved barn count already includes these feedings. Keep the feed record
  // editable, but do not change inventory or drop the baseline marker.
  if (previousEntry && pastureFeedIsCountBaselined(hayLogs, previousEntry.id)) {
    return { hayLots: hayLots || [], hayLogs: hayLogs || [], newLogs: [], removedLogs: [], changedLots: [] };
  }

  const linked = previousEntry ? linkedHayLogsForPastureFeed(hayLogs, previousEntry.id) : [];
  let lots = hayLots || [];
  let logs = hayLogs || [];
  let removedLogs = [];

  if (linked.length > 0) {
    const reversed = reversePastureHayFeed({ hayLots: lots, hayLogs: logs, feedEntryId: previousEntry.id });
    lots = reversed.hayLots;
    logs = reversed.hayLogs;
    removedLogs = reversed.restoredLogs;
  } else if (previousEntry) {
    // Historical pasture logs were never linked to inventory. Leave totals unchanged.
    return { hayLots: lots, hayLogs: logs, newLogs: [], removedLogs: [], changedLots: [] };
  }

  if (!nextEntry || !isHayFeedType(nextEntry.feedType)) {
    const previous = hayLots || [];
    return {
      hayLots: lots,
      hayLogs: logs,
      newLogs: [],
      removedLogs,
      changedLots: lots.filter(lot => {
        const prev = previous.find(p => p.id === lot.id);
        return prev && Number(prev.quantity) !== Number(lot.quantity);
      }),
    };
  }

  const applied = applyPastureHayFeed({
    hayLots: lots,
    hayLogs: logs,
    feedEntry: nextEntry,
    pastureName,
    createId,
  });
  const previous = hayLots || [];
  return {
    hayLots: applied.hayLots,
    hayLogs: applied.hayLogs,
    newLogs: applied.newLogs,
    removedLogs,
    changedLots: applied.hayLots.filter(lot => {
      const prev = previous.find(p => p.id === lot.id);
      return !prev || Number(prev.quantity) !== Number(lot.quantity);
    }),
  };
}

function changedLotsFrom(previous, next) {
  return (next || []).filter(lot => {
    const prev = (previous || []).find(p => p.id === lot.id);
    return !prev || Number(prev.quantity) !== Number(lot.quantity);
  });
}

export function baselinePastureFeedsForCount({ hayLots, hayLogs, pastureFeedLogs, baleType, countDate, createId }) {
  const makeId = typeof createId === "function" ? createId : () => crypto.randomUUID();
  const markerLotId = (hayLots || []).find(lot => lot.baleType === baleType)?.id || (hayLots || [])[0]?.id || null;
  const markers = flattenPastureFeedLogs(pastureFeedLogs)
    .filter(entry => isHayFeedType(entry.feedType))
    .filter(entry => pastureFeedAppliesToBaleType(entry.feedType, baleType, hayLots))
    .filter(entry => !countDate || (entry.date && entry.date <= countDate))
    .filter(entry => !pastureFeedIsCountBaselined(hayLogs, entry.id))
    .map(entry => ({
      id: makeId(),
      lotId: markerLotId,
      action: "usage",
      quantity: 0,
      date: countDate || entry.date || null,
      pastureId: entry.pastureName || null,
      notes: pastureFeedHayLogNote(entry.id, "Count baseline"),
    }));
  return markers;
}

export function applyBaleCountUpdate({ hayLots, hayLogs = [], pastureFeedLogs = {}, baleType, targetCount, today, createId }) {
  const rawTarget = Number(targetCount);
  if (!Number.isFinite(rawTarget) || rawTarget < 0) return null;
  const target = Math.floor(rawTarget);
  if (baleType !== "round" && baleType !== "square") return null;

  const makeId = typeof createId === "function" ? createId : () => crypto.randomUUID();
  const previous = hayLots || [];
  const lots = previous.map(lot => ({ ...lot }));
  const typed = lots.filter(lot => lot.baleType === baleType && lot.type !== "Straw");
  const current = typed.reduce((sum, lot) => sum + (Number(lot.quantity) || 0), 0);
  const baselineLogs = baselinePastureFeedsForCount({
    hayLots: previous,
    hayLogs,
    pastureFeedLogs,
    baleType,
    countDate: today,
    createId: makeId,
  });
  if (current === target) {
    return { hayLots: lots, newLots: [], changedLots: [], newLogs: baselineLogs, delta: 0 };
  }

  const newLogs = [];
  const newLots = [];

  if (target < current) {
    let remaining = current - target;
    const oldestFirst = [...typed].sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    for (const lot of oldestFirst) {
      if (remaining <= 0) break;
      const available = Number(lot.quantity) || 0;
      if (available <= 0) continue;
      const take = Math.min(available, remaining);
      const idx = lots.findIndex(l => l.id === lot.id);
      lots[idx] = { ...lots[idx], quantity: available - take };
      newLogs.push({
        id: makeId(),
        lotId: lot.id,
        action: "adjustment",
        quantity: take,
        date: today || null,
        pastureId: null,
        notes: `Count adjustment (−${take})`,
      });
      remaining -= take;
    }
  } else {
    const add = target - current;
    const newest = [...typed].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))[0];
    if (newest) {
      const idx = lots.findIndex(l => l.id === newest.id);
      lots[idx] = { ...lots[idx], quantity: (Number(newest.quantity) || 0) + add };
      newLogs.push({
        id: makeId(),
        lotId: newest.id,
        action: "adjustment",
        quantity: add,
        date: today || null,
        pastureId: null,
        notes: `Count adjustment (+${add})`,
      });
    } else {
      const lot = {
        id: makeId(),
        type: "Hay",
        baleType,
        quantity: add,
        weightPerBale: BALE_DEFAULTS[baleType] || 50,
        costPerBale: 0,
        pastureId: null,
        notes: "Count adjustment",
        homeGrown: false,
        cuttingNumber: null,
        createdAt: new Date().toISOString(),
      };
      lots.unshift(lot);
      newLots.push(lot);
      newLogs.push({
        id: makeId(),
        lotId: lot.id,
        action: "adjustment",
        quantity: add,
        date: today || null,
        pastureId: null,
        notes: `Count adjustment (+${add})`,
      });
    }
  }

  return {
    hayLots: lots,
    newLots,
    changedLots: changedLotsFrom(previous, lots),
    newLogs: [...newLogs, ...baselineLogs],
    delta: target - current,
  };
}

export function flattenPastureFeedLogs(pastureFeedLogs) {
  const rows = [];
  for (const [pastureName, logs] of Object.entries(pastureFeedLogs || {})) {
    if (!Array.isArray(logs)) continue;
    for (const entry of logs) rows.push({ ...entry, pastureName });
  }
  return rows;
}

export function earliestHayDeliveryDate(hayLots, hayLogs) {
  const dates = [];
  for (const log of hayLogs || []) {
    if (log.action === "delivery" && log.date) dates.push(log.date);
  }
  if (dates.length === 0) {
    for (const lot of hayLots || []) {
      const day = String(lot.createdAt || "").slice(0, 10);
      if (day) dates.push(day);
    }
  }
  return dates.sort()[0] || null;
}

export function previewPastPastureFeedApply({ hayLots, hayLogs, pastureFeedLogs }) {
  const since = earliestHayDeliveryDate(hayLots, hayLogs);
  const linked = new Set((hayLogs || []).map(log => hayLogPastureFeedId(log.notes)).filter(Boolean));
  const eligible = flattenPastureFeedLogs(pastureFeedLogs)
    .filter(entry => isHayFeedType(entry.feedType))
    .filter(entry => !since || (entry.date && entry.date >= since))
    .filter(entry => !linked.has(String(entry.id)))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id).localeCompare(String(b.id)));
  const requested = eligible.reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0);
  const from = inventoryTotals(hayLots).totalBales;
  const subtract = Math.min(requested, from);
  return {
    since,
    eligible,
    requested,
    subtract,
    from,
    to: Math.max(0, from - subtract),
  };
}

export function applyPastPastureFeedings({ hayLots, hayLogs, pastureFeedLogs, createId }) {
  const preview = previewPastPastureFeedApply({ hayLots, hayLogs, pastureFeedLogs });
  const makeId = typeof createId === "function" ? createId : () => crypto.randomUUID();
  let lots = (hayLots || []).map(lot => ({ ...lot }));
  let logs = [...(hayLogs || [])];
  const newLogs = [];

  for (const entry of preview.eligible) {
    const applied = applyPastureHayFeed({
      hayLots: lots,
      hayLogs: logs,
      feedEntry: entry,
      pastureName: entry.pastureName,
      createId: makeId,
    });
    if (applied.newLogs.length > 0) {
      lots = applied.hayLots;
      logs = applied.hayLogs;
      newLogs.push(...applied.newLogs);
    } else {
      const marker = {
        id: makeId(),
        lotId: lots[0]?.id || null,
        action: "usage",
        quantity: 0,
        date: entry.date || null,
        pastureId: entry.pastureName || null,
        notes: pastureFeedHayLogNote(entry.id, "Past pasture feeding"),
      };
      logs = [marker, ...logs];
      newLogs.push(marker);
    }
  }

  return {
    preview,
    hayLots: lots,
    hayLogs: logs,
    newLogs,
    changedLots: changedLotsFrom(hayLots, lots),
  };
}
