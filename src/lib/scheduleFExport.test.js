import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expenseVendorPayee, mergeLegacyExpenseVendors } from "./expenseVendor.js";
import {
  SCHEDULE_F_CSV_HEADERS,
  buildScheduleFCsv,
  buildScheduleFRows,
  escapeCsvValue,
} from "./scheduleFExport.js";

describe("expenseVendorPayee", () => {
  it("reads the saved camelCase vendorPayee used in app state", () => {
    assert.equal(expenseVendorPayee({ vendorPayee: "  Smith Feed Co.  " }), "Smith Feed Co.");
  });

  it("reads the Supabase vendor_payee column and older vendor/payee names", () => {
    assert.equal(expenseVendorPayee({ vendor_payee: "County Vet" }), "County Vet");
    assert.equal(expenseVendorPayee({ vendor: "Tractor Supply" }), "Tractor Supply");
    assert.equal(expenseVendorPayee({ payee: "Hay Broker" }), "Hay Broker");
  });

  it("returns an empty string when no vendor is saved", () => {
    assert.equal(expenseVendorPayee({ description: "Fence repair" }), "");
    assert.equal(expenseVendorPayee({ vendorPayee: "   " }), "");
    assert.equal(expenseVendorPayee(null), "");
  });
});

describe("mergeLegacyExpenseVendors", () => {
  it("restores vendorPayee from leftover user_data expenses when the table value is empty", () => {
    const loaded = [
      { id: "e1", amount: 40, vendorPayee: undefined },
      { id: "e2", amount: 12, vendorPayee: "Already Saved Mill" },
    ];
    const legacy = [
      { id: "e1", vendorPayee: "Legacy Feed Co." },
      { id: "e2", vendorPayee: "Stale Legacy Name" },
    ];
    const merged = mergeLegacyExpenseVendors(loaded, legacy);
    assert.equal(merged[0].vendorPayee, "Legacy Feed Co.");
    assert.equal(merged[1].vendorPayee, "Already Saved Mill");
  });

  it("leaves vendor empty when neither the loaded row nor legacy JSON has one", () => {
    const merged = mergeLegacyExpenseVendors(
      [{ id: "e3", amount: 9 }],
      [{ id: "e3", description: "Salt blocks" }],
    );
    assert.equal(merged[0].vendorPayee, undefined);
  });
});

describe("escapeCsvValue", () => {
  it("quotes commas, quotes, and newlines", () => {
    assert.equal(escapeCsvValue("plain"), "plain");
    assert.equal(escapeCsvValue("Smith, Inc."), '"Smith, Inc."');
    assert.equal(escapeCsvValue('Acme "Best" Feed'), '"Acme ""Best"" Feed"');
    assert.equal(escapeCsvValue("line1\nline2"), '"line1\nline2"');
  });
});

describe("buildScheduleFCsv", () => {
  const sample = {
    animals: [
      {
        id: "a1",
        name: "Bessie",
        tag: "12",
        species: "Cattle",
        sale: { dateSold: "2026-03-02", pricePerHead: 1500, notes: "Sold at barn, lot 4" },
      },
      {
        id: "a2",
        name: "Steer",
        tag: "44",
        species: "Cattle",
        acquisitionType: "Purchased",
        purchasePrice: 800,
        purchaseDate: "2026-01-10",
        purchasedFrom: "River Ranch",
      },
      {
        id: "a3",
        name: "Hidden",
        tag: "99",
        excludeFromReports: true,
        sale: { dateSold: "2026-04-01", pricePerHead: 999 },
      },
    ],
    loadSales: [
      { date: "2026-05-01", headCount: 3, species: "Cattle", totalAmount: 4200, buyerName: "North Yard", notes: "" },
    ],
    expenses: [
      {
        id: "e1",
        date: "2026-02-14",
        amount: 85.5,
        category: "Feed",
        description: "Hay, 2nd cutting",
        vendorPayee: 'Miller "Best" Hay, LLC',
        notes: "Paid\ncash",
        animalId: "a1",
      },
      {
        id: "e2",
        date: "2026-02-15",
        amount: 20,
        category: "Supplies",
        description: "Salt",
        notes: "",
      },
      {
        id: "e3",
        date: "2026-02-16",
        amount: 0,
        category: "Feed",
        description: "Zero amount skipped",
        vendorPayee: "Should Not Appear",
      },
      {
        id: "e4",
        date: "2026-02-17",
        amount: 60,
        category: "Veterinary",
        description: "Vaccines",
        vendor_payee: "County Vet",
      },
    ],
  };

  it("keeps existing rows, amounts, and filtering, and adds Vendor", () => {
    const rows = buildScheduleFRows(sample);
    assert.deepEqual(
      rows.map((r) => [r.date, r.category, r.amount, r.vendor]),
      [
        ["2026-01-10", "Livestock Purchased", -800, ""],
        ["2026-02-14", "Feed Expense", -85.5, 'Miller "Best" Hay, LLC'],
        ["2026-02-15", "Other Farm Expense", -20, ""],
        ["2026-02-17", "Veterinary", -60, "County Vet"],
        ["2026-03-02", "Livestock Sales", 1500, ""],
        ["2026-05-01", "Livestock Sales", 4200, ""],
      ],
    );
    assert.equal(rows.some((r) => r.description.includes("Hidden") || r.description.includes("Zero amount")), false);
  });

  it("writes a Vendor column and escapes CSV values", () => {
    const csv = buildScheduleFCsv(sample);
    const lines = csv.split("\r\n");
    assert.equal(lines[0], SCHEDULE_F_CSV_HEADERS.join(","));
    assert.equal(lines[0], "Date,Description,Vendor,Category,Amount,Animal Tag,Notes");
    assert.equal(
      lines[2],
      '2026-02-14,"Hay, 2nd cutting","Miller ""Best"" Hay, LLC",Feed Expense,-85.5,12,"Paid\ncash"',
    );
    assert.equal(lines[3], "2026-02-15,Salt,,Other Farm Expense,-20,,");
  });
});
