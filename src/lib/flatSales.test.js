import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { flatSaleAmountError, haySalesIncome, isFlatSale } from "./flatSales.js";

describe("ledger flat sales and hay income", () => {
  it("keeps a stored flat sale out of the load-sale list after reload", () => {
    assert.equal(isFlatSale({ type: "flat" }), true);
    assert.equal(isFlatSale({ priceType: "flat" }), true);
    assert.equal(isFlatSale({ headCount: 4, priceType: null, animalIds: [] }), true);
    assert.equal(isFlatSale({ headCount: 4, priceType: "perHead", priceValue: 100 }), false);
  });

  it("rejects a negative flat sale amount", () => {
    assert.equal(flatSaleAmountError("-300"), "Sale amount cannot be negative.");
    assert.equal(flatSaleAmountError("300"), "");
  });

  it("includes hay sales in the all-years tax total", () => {
    const haySales = [
      { saleDate: "2026-07-01", totalAmount: 600 },
      { saleDate: "2025-07-01", totalAmount: 100 },
    ];
    assert.equal(haySalesIncome(haySales, null), 700);
    assert.equal(haySalesIncome(haySales, "2026"), 600);
  });
});
