import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyHayLogEdit,
  inventoryTotals,
  lotFromEditForm,
  lotToEditForm,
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
      notes: " barn ",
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

  it("lowers lot quantity when a usage log is increased, without going negative", () => {
    const result = applyHayLogEdit({
      lot: sampleLot,
      log: usage,
      form: { quantity: "100", date: "2026-06-11", pastureId: "", notes: "" },
      sanitizeDate: (v) => v,
    });
    assert.equal(result.log.quantity, 50);
    assert.equal(result.lot.quantity, 0);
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
});
