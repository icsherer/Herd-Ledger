import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyBaleCountUpdate,
  applyHayLogEdit,
  applyPastPastureFeedings,
  applyPastureHayFeed,
  deliveredQuantityForLot,
  baleTypeFromLog,
  displayHayLogNotes,
  hayUsageQuantityError,
  preserveHayLogNotes,
  preserveHayLotNotes,
  stampHayLotOnNotes,
  syncLotNotesToDeliveryLogs,
  hayDailyRateFromHistory,
  hayYearlyTotals,
  inventoryTotals,
  lotFromEditForm,
  lotToEditForm,
  previewPastPastureFeedApply,
  resolveBaleTypeForFeed,
  syncPastureHayFeed,
} from "./hayInventory.js";

const sampleLot = {
  id: "lot-1",
  type: "Hay",
  baleType: "square",
  quantity: 40,
  weightPerBale: 50,
  costPerBale: 6.5,
  pastureId: "North",
  notes: " barn ",
  homeGrown: false,
  cuttingNumber: null,
  createdAt: "2026-06-01T00:00:00Z",
};

describe("lotToEditForm / lotFromEditForm", () => {
  it("prefills the edit form from an existing lot", () => {
    assert.deepEqual(lotToEditForm(sampleLot), {
      type: "Hay",
      baleType: "square",
      quantity: "40",
      weightPerBale: "50",
      costPerBale: "6.5",
      pastureId: "North",
      notes: "barn",
      homeGrown: false,
      cuttingNumber: "",
    });
  });

  it("updates lot fields in place and keeps the same id", () => {
    const updated = lotFromEditForm(sampleLot, {
      type: "Straw",
      baleType: "round",
      quantity: "12",
      weightPerBale: "1100",
      costPerBale: "45",
      pastureId: "South",
      notes: "second cutting leftover",
      homeGrown: false,
      cuttingNumber: "",
    });
    assert.equal(updated.id, "lot-1");
    assert.equal(updated.type, "Straw");
    assert.equal(updated.baleType, "round");
    assert.equal(updated.quantity, 12);
    assert.equal(updated.weightPerBale, 1100);
    assert.equal(updated.costPerBale, 45);
    assert.equal(updated.pastureId, "South");
    assert.equal(updated.createdAt, sampleLot.createdAt);
  });

  it("stores home-grown cuttings at zero cost", () => {
    const updated = lotFromEditForm(sampleLot, {
      ...lotToEditForm(sampleLot),
      homeGrown: true,
      cuttingNumber: " 2nd cutting ",
      costPerBale: "9.99",
    });
    assert.equal(updated.homeGrown, true);
    assert.equal(updated.cuttingNumber, "2nd cutting");
    assert.equal(updated.costPerBale, 0);
  });

  it("rejects a negative quantity so cancel/invalid save leave the lot unchanged", () => {
    assert.equal(lotFromEditForm(sampleLot, { ...lotToEditForm(sampleLot), quantity: "-1" }), null);
  });
});

describe("inventoryTotals", () => {
  it("recomputes bale counts, tons, and value after a lot edit", () => {
    const edited = lotFromEditForm(sampleLot, {
      ...lotToEditForm(sampleLot),
      quantity: "10",
      weightPerBale: "100",
      costPerBale: "8",
    });
    const totals = inventoryTotals([edited, { ...sampleLot, id: "lot-2", baleType: "round", quantity: 2, weightPerBale: 1200, costPerBale: 50 }]);
    assert.equal(totals.squareBales, 10);
    assert.equal(totals.roundBales, 2);
    assert.equal(totals.totalBales, 12);
    assert.equal(totals.totalTons, (10 * 100 + 2 * 1200) / 2000);
    assert.equal(totals.totalValue, 10 * 8 + 2 * 50);
  });
});

describe("applyHayLogEdit", () => {
  const delivery = {
    id: "log-d",
    lotId: "lot-1",
    action: "delivery",
    quantity: 50,
    date: "2026-06-01",
    pastureId: "North",
    notes: "supplier",
  };
  const usage = {
    id: "log-u",
    lotId: "lot-1",
    action: "usage",
    quantity: 10,
    date: "2026-06-10",
    pastureId: "North",
    notes: "fed",
  };

  it("updates delivery metadata and raises lot quantity when more bales were delivered", () => {
    const result = applyHayLogEdit({
      lot: sampleLot,
      log: delivery,
      form: { quantity: "55", date: "2026-06-02", pastureId: "South", notes: "corrected" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result.log.quantity, 55);
    assert.equal(result.log.date, "2026-06-02");
    assert.equal(result.log.pastureId, "South");
    assert.equal(result.log.notes, "corrected");
    assert.equal(result.log.action, "delivery");
    assert.equal(result.lot.quantity, 45);
  });

  it("rejects a usage edit that asks for more bales than the lot can cover", () => {
    const result = applyHayLogEdit({
      lot: sampleLot,
      log: usage,
      form: { quantity: "100", date: "2026-06-11", pastureId: "", notes: "" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result, null);
  });

  it("restores bales to the lot when a usage quantity is reduced", () => {
    const result = applyHayLogEdit({
      lot: sampleLot,
      log: usage,
      form: { quantity: "4", date: "2026-06-10", pastureId: "North", notes: "fed" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result.log.quantity, 4);
    assert.equal(result.lot.quantity, 46);
  });

  it("rejects a delivery reduction that would drive inventory below zero", () => {
    const result = applyHayLogEdit({
      lot: { ...sampleLot, quantity: 5 },
      log: delivery,
      form: { quantity: "10", date: "2026-06-01", pastureId: "", notes: "" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result, null);
  });

  it("still edits a log whose lot was deleted", () => {
    const result = applyHayLogEdit({
      lot: null,
      log: usage,
      form: { quantity: "8", date: "2026-06-12", pastureId: "West", notes: "moved" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result.lot, null);
    assert.equal(result.log.quantity, 8);
    assert.equal(result.log.pastureId, "West");
  });

  it("updates header totals after a delivery log edit", () => {
    const lots = [
      { ...sampleLot, quantity: 40 },
      { id: "lot-2", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 40 },
    ];
    const result = applyHayLogEdit({
      lot: lots[0],
      log: { id: "log-d", lotId: "lot-1", action: "delivery", quantity: 40, date: "2026-06-01", pastureId: "", notes: "" },
      form: { quantity: "30", date: "2026-06-01", pastureId: "", notes: "" },
      sanitizeDate: (v) => v,
    });
    const nextLots = lots.map(l => l.id === result.lot.id ? result.lot : l);
    const totals = inventoryTotals(nextLots);
    assert.equal(totals.squareBales, 30);
    assert.equal(totals.roundBales, 11);
    assert.equal(totals.totalBales, 41);
  });
});

describe("pasture hay feeding", () => {
  const roundLots = [
    { id: "r1", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 40, pastureId: "North", createdAt: "2026-01-01" },
    { id: "r2", type: "Hay", baleType: "round", quantity: 33, weightPerBale: 1200, costPerBale: 40, pastureId: null, createdAt: "2026-01-02" },
    { id: "r3", type: "Hay", baleType: "round", quantity: 33, weightPerBale: 1200, costPerBale: 40, pastureId: null, createdAt: "2026-01-03" },
  ];

  it("matches the reported 77 round-bale header when hidden lots are included", () => {
    const totals = inventoryTotals(roundLots);
    assert.equal(totals.roundBales, 77);
    assert.equal(Math.round(totals.totalTons), 46);
  });

  it("deducts new pasture round-bale feeding from inventory totals", () => {
    let n = 0;
    const result = applyPastureHayFeed({
      hayLots: roundLots,
      hayLogs: [],
      feedEntry: { id: "feed-1", feedType: "Round Bale", quantity: 5, date: "2026-12-31", notes: "fed" },
      pastureName: "North",
      createId: () => `usage-${++n}`,
    });
    const totals = inventoryTotals(result.hayLots);
    assert.equal(totals.roundBales, 72);
    assert.equal(result.newLogs.length, 1);
    assert.equal(result.newLogs[0].lotId, "r1");
    assert.equal(result.newLogs[0].quantity, 5);
    assert.equal(displayHayLogNotes(result.newLogs[0].notes), "fed");
  });

  it("does not rewrite inventory for historical pasture logs that were never linked", () => {
    const result = syncPastureHayFeed({
      hayLots: roundLots,
      hayLogs: [],
      previousEntry: { id: "old-feed", feedType: "Round Bale", quantity: 8, date: "2026-11-01" },
      nextEntry: { id: "old-feed", feedType: "Round Bale", quantity: 10, date: "2026-11-01" },
      pastureName: "North",
    });
    assert.equal(inventoryTotals(result.hayLots).roundBales, 77);
    assert.equal(result.newLogs.length, 0);
  });

  it("restores inventory when a linked pasture hay log is deleted", () => {
    let n = 0;
    const fed = applyPastureHayFeed({
      hayLots: roundLots,
      hayLogs: [],
      feedEntry: { id: "feed-2", feedType: "Round Bale", quantity: 4, date: "2026-12-31" },
      pastureName: "South",
      createId: () => `usage-${++n}`,
    });
    const restored = syncPastureHayFeed({
      hayLots: fed.hayLots,
      hayLogs: fed.hayLogs,
      previousEntry: { id: "feed-2", feedType: "Round Bale", quantity: 4 },
      nextEntry: null,
      pastureName: "South",
    });
    assert.equal(inventoryTotals(restored.hayLots).roundBales, 77);
    assert.equal(restored.hayLogs.length, 0);
  });

  it("ignores grain feeding", () => {
    const result = applyPastureHayFeed({
      hayLots: roundLots,
      hayLogs: [],
      feedEntry: { id: "feed-3", feedType: "Grain", quantity: 5, date: "2026-12-31" },
      pastureName: "North",
    });
    assert.equal(inventoryTotals(result.hayLots).roundBales, 77);
    assert.equal(result.newLogs.length, 0);
  });

  it("maps Hay Bale to round when only round lots are on hand", () => {
    assert.equal(resolveBaleTypeForFeed("Hay Bale", roundLots), "round");
    let n = 0;
    const result = applyPastureHayFeed({
      hayLots: roundLots,
      hayLogs: [],
      feedEntry: { id: "feed-hay", feedType: "Hay Bale", quantity: 7, date: "2026-12-31" },
      pastureName: "North",
      createId: () => `usage-${++n}`,
    });
    assert.equal(inventoryTotals(result.hayLots).roundBales, 70);
    assert.equal(inventoryTotals(result.hayLots).squareBales, 0);
  });
});

describe("applyBaleCountUpdate", () => {
  const lots = [
    { id: "old", type: "Hay", baleType: "round", quantity: 22, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-02" },
    { id: "mid", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-03" },
    { id: "new", type: "Hay", baleType: "round", quantity: 44, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-12-14" },
  ];

  it("reduces oldest lots first and records count adjustments", () => {
    let n = 0;
    const result = applyBaleCountUpdate({
      hayLots: lots,
      baleType: "round",
      targetCount: 40,
      today: "2027-01-01",
      createId: () => `adj-${++n}`,
    });
    assert.equal(inventoryTotals(result.hayLots).roundBales, 40);
    assert.equal(result.hayLots.find(l => l.id === "old").quantity, 0);
    assert.equal(result.hayLots.find(l => l.id === "mid").quantity, 0);
    assert.equal(result.hayLots.find(l => l.id === "new").quantity, 40);
    assert.equal(result.newLogs.every(log => log.action === "adjustment" && log.notes.includes("Count adjustment")), true);
  });

  it("adds an increase to the newest lot of that bale type", () => {
    const result = applyBaleCountUpdate({
      hayLots: lots,
      baleType: "round",
      targetCount: 80,
      today: "2027-01-01",
      createId: () => "adj-up",
    });
    assert.equal(result.hayLots.find(l => l.id === "new").quantity, 47);
    assert.equal(inventoryTotals(result.hayLots).roundBales, 80);
  });

  it("creates an adjustment lot when that bale type has no lots", () => {
    const result = applyBaleCountUpdate({
      hayLots: lots,
      baleType: "square",
      targetCount: 12,
      today: "2027-01-01",
      createId: (() => { let n = 0; return () => `sq-${++n}`; })(),
    });
    assert.equal(inventoryTotals(result.hayLots).squareBales, 12);
    assert.equal(result.newLots.length, 1);
    assert.equal(result.newLots[0].baleType, "square");
  });
});

describe("apply past pasture feedings", () => {
  const lots = [
    { id: "a", type: "Hay", baleType: "round", quantity: 22, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-02T00:00:00Z" },
    { id: "b", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-03T00:00:00Z" },
    { id: "c", type: "Hay", baleType: "round", quantity: 33, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-19T00:00:00Z" },
    { id: "d", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-12-14T00:00:00Z" },
  ];
  const logs = [
    { id: "d1", lotId: "a", action: "delivery", quantity: 22, date: "2026-06-02" },
    { id: "d2", lotId: "b", action: "delivery", quantity: 11, date: "2026-06-03" },
    { id: "d3", lotId: "c", action: "delivery", quantity: 33, date: "2026-06-19" },
    { id: "d4", lotId: "d", action: "delivery", quantity: 11, date: "2026-12-14" },
  ];
  const pastureFeedLogs = {
    North: [
      { id: "pre", feedType: "Hay Bale", quantity: 10, date: "2026-03-11" },
      { id: "hay1", feedType: "Hay Bale", quantity: 47, date: "2026-07-01" },
      { id: "rnd1", feedType: "Round Bale", quantity: 23, date: "2026-12-01" },
      { id: "grain", feedType: "Grain", quantity: 4, date: "2026-08-01" },
    ],
  };

  it("previews only hay feedings on or after the first delivery and floors at zero", () => {
    const preview = previewPastPastureFeedApply({ hayLots: lots, hayLogs: logs, pastureFeedLogs });
    assert.equal(preview.since, "2026-06-02");
    assert.equal(preview.requested, 70);
    assert.equal(preview.from, 77);
    assert.equal(preview.to, 7);
    assert.equal(preview.eligible.some(e => e.id === "pre"), false);
  });

  it("applies once and stays idempotent after reload", () => {
    let n = 0;
    const first = applyPastPastureFeedings({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs,
      createId: () => `past-${++n}`,
    });
    assert.equal(inventoryTotals(first.hayLots).roundBales, 7);
    const second = applyPastPastureFeedings({
      hayLots: first.hayLots,
      hayLogs: first.hayLogs,
      pastureFeedLogs,
      createId: () => `past-again-${++n}`,
    });
    assert.equal(second.preview.eligible.length, 0);
    assert.equal(inventoryTotals(second.hayLots).roundBales, 7);
    assert.equal(second.newLogs.length, 0);
  });
});

describe("count baseline vs past pasture feedings", () => {
  const lots = [
    { id: "a", type: "Hay", baleType: "round", quantity: 22, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-02T00:00:00Z" },
    { id: "b", type: "Hay", baleType: "round", quantity: 31, weightPerBale: 1200, costPerBale: 40, createdAt: "2026-06-19T00:00:00Z" },
  ];
  const logs = [
    { id: "d1", lotId: "a", action: "delivery", quantity: 22, date: "2026-06-02" },
    { id: "d2", lotId: "b", action: "delivery", quantity: 31, date: "2026-06-19" },
  ];
  const pastureFeedLogs = {
    North: [
      { id: "hay-old", feedType: "Hay Bale", quantity: 30, date: "2026-07-01" },
      { id: "rnd-old", feedType: "Round Bale", quantity: 23, date: "2026-12-01" },
      { id: "sq-old", feedType: "Square Bale", quantity: 8, date: "2026-12-02" },
    ],
  };

  it("count then apply does not subtract feedings already reflected in the count", () => {
    let n = 0;
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs,
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    assert.equal(inventoryTotals(counted.hayLots).roundBales, 30);
    const hayLogs = [...counted.newLogs, ...logs];
    const preview = previewPastPastureFeedApply({ hayLots: counted.hayLots, hayLogs, pastureFeedLogs });
    assert.equal(preview.eligible.some(e => e.id === "hay-old" || e.id === "rnd-old"), false);
    assert.equal(preview.eligible.some(e => e.id === "sq-old"), true);
    const applied = applyPastPastureFeedings({
      hayLots: counted.hayLots,
      hayLogs,
      pastureFeedLogs,
      createId: () => `apply-${++n}`,
    });
    assert.equal(inventoryTotals(applied.hayLots).roundBales, 30);
  });

  it("apply then count keeps the counted total and does not offer those feedings again", () => {
    let n = 0;
    const applied = applyPastPastureFeedings({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs: { North: pastureFeedLogs.North.filter(e => e.feedType !== "Square Bale") },
      createId: () => `apply-${++n}`,
    });
    assert.equal(inventoryTotals(applied.hayLots).roundBales, 0);
    const counted = applyBaleCountUpdate({
      hayLots: applied.hayLots,
      hayLogs: applied.hayLogs,
      pastureFeedLogs,
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    assert.equal(inventoryTotals(counted.hayLots).roundBales, 30);
    const hayLogs = [...counted.newLogs, ...applied.hayLogs];
    const again = applyPastPastureFeedings({
      hayLots: counted.hayLots,
      hayLogs,
      pastureFeedLogs,
      createId: () => `again-${++n}`,
    });
    assert.equal(inventoryTotals(again.hayLots).roundBales, 30);
    assert.equal(again.preview.eligible.some(e => e.id === "hay-old" || e.id === "rnd-old"), false);
  });

  it("still deducts a feeding logged after the count through the going-forward flow", () => {
    let n = 0;
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs,
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    const later = applyPastureHayFeed({
      hayLots: counted.hayLots,
      hayLogs: [...counted.newLogs, ...logs],
      feedEntry: { id: "later-1", feedType: "Hay Bale", quantity: 4, date: "2027-01-01" },
      pastureName: "North",
      createId: () => `later-${++n}`,
    });
    assert.equal(inventoryTotals(later.hayLots).roundBales, 26);
  });

  it("keeps the count baseline after reload and stays idempotent", () => {
    let n = 0;
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs,
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    const reloadedLogs = JSON.parse(JSON.stringify([...counted.newLogs, ...logs]));
    const reloadedLots = JSON.parse(JSON.stringify(counted.hayLots));
    const preview = previewPastPastureFeedApply({
      hayLots: reloadedLots,
      hayLogs: reloadedLogs,
      pastureFeedLogs,
    });
    assert.equal(preview.eligible.some(e => e.id === "hay-old" || e.id === "rnd-old"), false);
    const applied = applyPastPastureFeedings({
      hayLots: reloadedLots,
      hayLogs: reloadedLogs,
      pastureFeedLogs,
      createId: () => `reload-${++n}`,
    });
    assert.equal(inventoryTotals(applied.hayLots).roundBales, 30);
  });

  it("editing a baseline-marked historical feeding does not change inventory", () => {
    let n = 0;
    const historical = { id: "hist-2", feedType: "Round Bale", quantity: 2, date: "2026-12-20", notes: "old" };
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs: { North: [historical] },
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    const hayLogs = [...counted.newLogs, ...logs];
    const edited = syncPastureHayFeed({
      hayLots: counted.hayLots,
      hayLogs,
      previousEntry: historical,
      nextEntry: { ...historical, notes: "note only" },
      pastureName: "North",
      createId: () => `edit-${++n}`,
    });
    assert.equal(inventoryTotals(edited.hayLots).roundBales, 30);
    assert.equal(edited.changedLots.length, 0);
    const preview = previewPastPastureFeedApply({
      hayLots: edited.hayLots,
      hayLogs: edited.hayLogs,
      pastureFeedLogs: { North: [{ ...historical, notes: "note only" }] },
    });
    assert.equal(preview.eligible.length, 0);
  });

  it("deleting a feeding that deducted before the count does not restore inventory", () => {
    let n = 0;
    const feeding = { id: "fed-2", feedType: "Round Bale", quantity: 2, date: "2026-12-21" };
    const deducted = applyPastureHayFeed({
      hayLots: lots,
      hayLogs: logs,
      feedEntry: feeding,
      pastureName: "North",
      createId: () => `deduct-${++n}`,
    });
    assert.equal(inventoryTotals(deducted.hayLots).roundBales, 51);
    const counted = applyBaleCountUpdate({
      hayLots: deducted.hayLots,
      hayLogs: deducted.hayLogs,
      pastureFeedLogs: { North: [feeding] },
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    assert.equal(inventoryTotals(counted.hayLots).roundBales, 30);
    const hayLogs = [...counted.newLogs, ...deducted.hayLogs];
    const deleted = syncPastureHayFeed({
      hayLots: counted.hayLots,
      hayLogs,
      previousEntry: feeding,
      nextEntry: null,
      pastureName: "North",
    });
    assert.equal(inventoryTotals(deleted.hayLots).roundBales, 30);
    assert.equal(deleted.changedLots.length, 0);
    const reloaded = syncPastureHayFeed({
      hayLots: JSON.parse(JSON.stringify(deleted.hayLots)),
      hayLogs: JSON.parse(JSON.stringify(deleted.hayLogs)),
      previousEntry: feeding,
      nextEntry: null,
      pastureName: "North",
    });
    assert.equal(inventoryTotals(reloaded.hayLots).roundBales, 30);
  });

  it("editing or deleting a later feeding still adjusts inventory", () => {
    let n = 0;
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs,
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => `count-${++n}`,
    });
    const laterEntry = { id: "later-2", feedType: "Round Bale", quantity: 4, date: "2027-01-01" };
    const later = applyPastureHayFeed({
      hayLots: counted.hayLots,
      hayLogs: [...counted.newLogs, ...logs],
      feedEntry: laterEntry,
      pastureName: "North",
      createId: () => `later-${++n}`,
    });
    assert.equal(inventoryTotals(later.hayLots).roundBales, 26);
    const edited = syncPastureHayFeed({
      hayLots: later.hayLots,
      hayLogs: later.hayLogs,
      previousEntry: laterEntry,
      nextEntry: { ...laterEntry, quantity: 6 },
      pastureName: "North",
      createId: () => `later-edit-${++n}`,
    });
    assert.equal(inventoryTotals(edited.hayLots).roundBales, 24);
    const deleted = syncPastureHayFeed({
      hayLots: edited.hayLots,
      hayLogs: edited.hayLogs,
      previousEntry: { ...laterEntry, quantity: 6 },
      nextEntry: null,
      pastureName: "North",
    });
    assert.equal(inventoryTotals(deleted.hayLots).roundBales, 30);
  });
});

describe("delivery display and yearly totals", () => {
  const lots = [
    { id: "lot-22", type: "Hay", baleType: "round", quantity: 22, weightPerBale: 1200, costPerBale: 46.75, createdAt: "2026-06-02T00:00:00Z" },
    { id: "lot-11a", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 46.75, createdAt: "2026-06-03T00:00:00Z" },
    { id: "lot-33", type: "Hay", baleType: "round", quantity: 33, weightPerBale: 1200, costPerBale: 46.75, createdAt: "2026-06-19T00:00:00Z" },
    { id: "lot-11b", type: "Hay", baleType: "round", quantity: 11, weightPerBale: 1200, costPerBale: 46.75, createdAt: "2026-12-14T00:00:00Z" },
  ];
  const logs = [
    { id: "d1", lotId: "lot-22", action: "delivery", quantity: 22, date: "2026-06-02" },
    { id: "d2", lotId: "lot-11a", action: "delivery", quantity: 11, date: "2026-06-03" },
    { id: "d3", lotId: "lot-33", action: "delivery", quantity: 33, date: "2026-06-19" },
    { id: "d4", lotId: "lot-11b", action: "delivery", quantity: 11, date: "2026-12-14" },
  ];

  it("keeps each delivery at the original amount after feeding, usage, and a count update", () => {
    const fed = applyPastureHayFeed({
      hayLots: lots,
      hayLogs: logs,
      feedEntry: { id: "feed-1", feedType: "Round Bale", quantity: 2, date: "2026-12-20" },
      pastureName: "North",
      createId: () => "usage-1",
    });
    assert.equal(deliveredQuantityForLot(fed.hayLots.find(lot => lot.id === "lot-22"), fed.hayLogs), 22);
    assert.equal(inventoryTotals(fed.hayLots).roundBales, 75);
    assert.equal(fed.hayLogs.find(log => log.id === "d1").quantity, 22);

    const usedLots = fed.hayLots.map(lot => lot.id === "lot-11b" ? { ...lot, quantity: 9 } : lot);
    const usedLogs = [{ id: "usage-manual", lotId: "lot-11b", action: "usage", quantity: 2, date: "2026-12-22" }, ...fed.hayLogs];
    assert.equal(deliveredQuantityForLot(usedLots.find(lot => lot.id === "lot-11b"), usedLogs), 11);

    const counted = applyBaleCountUpdate({
      hayLots: usedLots,
      hayLogs: usedLogs,
      pastureFeedLogs: { North: [{ id: "feed-1", feedType: "Round Bale", quantity: 2, date: "2026-12-20" }] },
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => "count-1",
    });
    for (const lot of lots) {
      assert.equal(deliveredQuantityForLot(counted.hayLots.find(item => item.id === lot.id), usedLogs), lot.quantity);
    }
    assert.equal(inventoryTotals(counted.hayLots).roundBales, 30);
  });

  it("counts yearly delivered and used without counting a linked pasture feeding twice", () => {
    const pastureFeedLogs = {
      North: [
        { id: "feed-1", feedType: "Hay Bale", quantity: 4, date: "2026-07-01" },
        { id: "feed-2", feedType: "Round Bale", quantity: 3, date: "2026-12-20" },
      ],
    };
    const linked = applyPastureHayFeed({
      hayLots: lots,
      hayLogs: logs,
      feedEntry: pastureFeedLogs.North[1],
      pastureName: "North",
      createId: () => "usage-linked",
    });
    const hayLogs = [
      { id: "usage-manual", lotId: "lot-11b", action: "usage", quantity: 2, date: "2026-12-22" },
      ...linked.hayLogs,
    ];
    const totals = hayYearlyTotals({ hayLots: linked.hayLots, hayLogs, pastureFeedLogs, year: "2026" });
    assert.equal(totals.deliveredRound, 77);
    assert.equal(totals.deliveredSquare, 0);
    assert.equal(totals.usedRound, 9);
    assert.equal(totals.usedTotal, 9);

    const prior = hayYearlyTotals({ hayLots: linked.hayLots, hayLogs, pastureFeedLogs, year: "2025" });
    assert.equal(prior.deliveredTotal, 0);
    assert.equal(prior.usedTotal, 0);
  });

  it("counts a baselined pasture feeding once and ignores the zero-quantity marker", () => {
    const feeding = { id: "feed-old", feedType: "Round Bale", quantity: 5, date: "2026-11-01" };
    const counted = applyBaleCountUpdate({
      hayLots: lots,
      hayLogs: logs,
      pastureFeedLogs: { North: [feeding] },
      baleType: "round",
      targetCount: 30,
      today: "2027-01-01",
      createId: () => "baseline-1",
    });
    const totals = hayYearlyTotals({
      hayLots: counted.hayLots,
      hayLogs: [...counted.newLogs, ...logs],
      pastureFeedLogs: { North: [feeding] },
      year: "2026",
    });
    assert.equal(totals.usedRound, 5);
    assert.equal(deliveredQuantityForLot(counted.hayLots.find(lot => lot.id === "lot-33"), logs), 33);
  });
});

describe("daily rate from last 7 days", () => {
  const lots = [
    { id: "lot-round", type: "Hay", baleType: "round", quantity: 40, weightPerBale: 1200, createdAt: "2026-12-01T00:00:00Z" },
  ];

  it("divides bales fed in the last 7 days by 7 and rounds to 1 decimal", () => {
    const hayLogs = [
      { id: "u1", lotId: "lot-round", action: "usage", quantity: 10, date: "2027-01-02" },
      { id: "old", lotId: "lot-round", action: "usage", quantity: 20, date: "2026-12-25" },
      { id: "adj", lotId: "lot-round", action: "adjustment", quantity: 4, date: "2027-01-01", notes: "Count adjustment (−4)" },
    ];
    const pastureFeedLogs = {
      North: [{ id: "feed-1", feedType: "Round Bale", quantity: 4, date: "2026-12-30" }],
    };
    const linked = applyPastureHayFeed({
      hayLots: lots,
      hayLogs,
      feedEntry: pastureFeedLogs.North[0],
      pastureName: "North",
      createId: () => "linked-1",
    });
    const result = hayDailyRateFromHistory({
      hayLots: linked.hayLots,
      hayLogs: linked.hayLogs,
      pastureFeedLogs,
      today: "2027-01-02",
    });
    assert.equal(result.fromDate, "2026-12-27");
    assert.equal(result.balesFed, 14);
    assert.equal(result.rate, 2);
    assert.equal(result.usedRound, 14);
  });

  it("returns no rate when nothing was fed in the last 7 days", () => {
    const result = hayDailyRateFromHistory({
      hayLots: lots,
      hayLogs: [{ id: "old", lotId: "lot-round", action: "usage", quantity: 7, date: "2026-12-20" }],
      pastureFeedLogs: {},
      today: "2027-01-02",
    });
    assert.equal(result.balesFed, 0);
    assert.equal(result.rate, null);
  });
});

describe("hay usage limits and deleted lot labels", () => {
  it("rejects usage above the bales on hand", () => {
    assert.equal(hayUsageQuantityError(20, 13), "Only 13 bales are available.");
    assert.equal(hayUsageQuantityError(13, 13), "");
  });

  it("keeps the bale type on history after the lot is deleted", () => {
    const notes = stampHayLotOnNotes("QA2 delivery", "Hay", "round");
    assert.equal(displayHayLogNotes(notes), "QA2 delivery");
    assert.equal(baleTypeFromLog({ lotId: null, notes }, new Map()), "round");
    assert.equal(displayHayLogNotes("hayHarvest:223b4958-324e-4953-bac0-293dda0b3579 Moved from QA2 Field"), "Moved from QA2 Field");
  });

  it("recovers a deleted harvest lot's bale type from the harvest record", () => {
    const harvestsById = new Map([["h1", { id: "h1", baleType: "Round" }]]);
    const log = { lotId: null, notes: "hayHarvest:h1 Moved from QA2 Field" };
    assert.equal(baleTypeFromLog(log, new Map(), harvestsById), "round");
    const totals = hayYearlyTotals({
      hayLots: [],
      hayLogs: [{ ...log, action: "delivery", quantity: 8, date: "2027-01-02" }],
      pastureFeedLogs: {},
      hayHarvests: [{ id: "h1", baleType: "Round" }],
      year: "2027",
    });
    assert.equal(totals.deliveredRound, 8);
    assert.equal(totals.deliveredOther, 0);
  });

  it("hides harvest ids in the lot edit form and keeps them when notes are saved", () => {
    const lot = {
      ...sampleLot,
      notes: "hayHarvest:h1 QA2 Field",
    };
    assert.equal(lotToEditForm(lot).notes, "QA2 Field");
    const updated = lotFromEditForm(lot, { ...lotToEditForm(lot), notes: "Barn 2" });
    assert.equal(updated.notes, "hayHarvest:h1 Barn 2");
    assert.equal(preserveHayLotNotes(lot.notes, "Barn 2"), "hayHarvest:h1 Barn 2");
  });

  it("keeps harvest and deleted-lot tokens when a history note is edited", () => {
    const harvestLog = {
      id: "log-h",
      lotId: "lot-h",
      action: "delivery",
      quantity: 8,
      date: "2027-01-02",
      pastureId: "",
      notes: "hayHarvest:h1 Moved from QA2 Field",
    };
    const result = applyHayLogEdit({
      lot: { ...sampleLot, id: "lot-h", notes: "hayHarvest:h1 QA2 Field" },
      log: harvestLog,
      form: { quantity: "8", date: "2027-01-02", pastureId: "", notes: "Moved from north field" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result.log.notes, "hayHarvest:h1 Moved from north field");
    assert.equal(result.lot.notes, "hayHarvest:h1 Moved from north field");
    assert.equal(
      preserveHayLogNotes("QA2 delivery hayLot:Hay|round", "Corrected delivery"),
      "Corrected delivery hayLot:Hay|round",
    );
  });

  it("copies edited lot notes onto the matching delivery log", () => {
    const logs = [
      { id: "d1", lotId: "lot-1", action: "delivery", notes: "old delivery" },
      { id: "u1", lotId: "lot-1", action: "usage", notes: "fed" },
    ];
    const next = syncLotNotesToDeliveryLogs(logs, "lot-1", "new lot note");
    assert.equal(next[0].notes, "new lot note");
    assert.equal(next[1].notes, "fed");
  });
});
