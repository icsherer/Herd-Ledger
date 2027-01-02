import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  harvestTotals,
  hayProductionYearTotals,
  inventoryBaleType,
  saleTotal,
  haySalePriceError,
  harvestMoveUndoError,
} from "./hayProduction.js";

const harvest = { id: "h1", balesProduced: 100, harvestDate: "2026-06-15" };

describe("hay production totals", () => {
  it("remaining is produced minus moved minus sold", () => {
    const totals = harvestTotals(
      harvest,
      [{ harvestId: "h1", quantity: 30 }, { harvestId: "other", quantity: 9 }],
      [{ harvestId: "h1", quantity: 20 }],
    );
    assert.deepEqual(totals, { produced: 100, moved: 30, sold: 20, remaining: 50 });
  });

  it("maps round bales to round inventory and square bales to square inventory", () => {
    assert.equal(inventoryBaleType("Round"), "round");
    assert.equal(inventoryBaleType("Small square"), "square");
    assert.equal(inventoryBaleType("Large square"), "square");
  });

  it("calculates a sale total from price and lets an edited total win", () => {
    assert.equal(saleTotal(10, 45, ""), 450);
    assert.equal(saleTotal(10, 45, "440"), 440);
    assert.equal(saleTotal(10, "", ""), null);
  });

  it("summarizes a year without counting another year's harvest", () => {
    const totals = hayProductionYearTotals({
      harvests: [harvest, { id: "h2", balesProduced: 40, harvestDate: "2025-07-01" }],
      moves: [{ harvestId: "h1", quantity: 25 }],
      sales: [
        { harvestId: "h1", quantity: 10, saleDate: "2026-08-01", totalAmount: 500 },
        { harvestId: "h2", quantity: 5, saleDate: "2025-08-01", totalAmount: 200 },
      ],
      year: "2026",
    });
    assert.equal(totals.produced, 100);
    assert.equal(totals.moved, 25);
    assert.equal(totals.sold, 10);
    assert.equal(totals.remaining, 65);
    assert.equal(totals.revenue, 500);
  });
});

describe("hay sale price and move undo", () => {
  it("rejects a negative hay sale price before it reaches the database", () => {
    assert.equal(haySalePriceError("-5", ""), "Price per bale cannot be negative.");
    assert.equal(haySalePriceError("60", "600"), "");
  });

  it("allows undo only while the moved bales are still in the lot", () => {
    const move = { quantity: 8, lotId: "lot-1" };
    assert.equal(harvestMoveUndoError(move, { id: "lot-1", quantity: 8 }, []), "");
    assert.match(harvestMoveUndoError(move, { id: "lot-1", quantity: 3 }, []), /already been used/);
  });
});
