import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expenseVendorPayee, mergeLegacyExpenseVendors } from "./expenseVendor.js";
import {
  SCHEDULE_F_ALL_YEARS,
  SCHEDULE_F_CSV_HEADERS,
  buildScheduleFCsv,
  buildScheduleFRows,
  defaultScheduleFYear,
  escapeCsvValue,
  scheduleFCsvFilename,
  scheduleFYearOptions,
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

  it("includes a priced hay sale as income", () => {
    const rows = buildScheduleFRows({
      haySales: [
        { saleDate: "2026-08-02", quantity: 10, buyerName: "Miller", totalAmount: 450 },
        { saleDate: "2026-08-03", quantity: 4, buyerName: "No price", totalAmount: null },
      ],
      year: "2026",
    });
    assert.deepEqual(rows.map(r => [r.date, r.category, r.amount, r.description]), [
      ["2026-08-02", "Hay Sales", 450, "Hay sale — 10 bales to Miller"],
    ]);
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

describe("Schedule F year filtering", () => {
  const multiYear = {
    animals: [
      {
        id: "a1",
        name: "Bessie",
        tag: "12",
        species: "Cattle",
        sale: { dateSold: "2025-06-01", pricePerHead: 1100 },
      },
      {
        id: "a2",
        name: "Duke",
        tag: "13",
        species: "Cattle",
        sale: { dateSold: "2026-03-02", pricePerHead: 1500, notes: "Sold at barn, lot 4" },
      },
      {
        id: "a3",
        name: "Calf",
        tag: "14",
        species: "Cattle",
        acquisitionType: "Purchased",
        purchasePrice: 400,
        purchaseDate: "2024-11-20",
        purchasedFrom: "River Ranch",
      },
      {
        id: "a4",
        name: "Heifer",
        tag: "16",
        species: "Cattle",
        acquisitionType: "Purchased",
        purchasePrice: 800,
        purchaseDate: "2026-01-10",
        purchasedFrom: "River Ranch",
      },
      {
        id: "a5",
        name: "UndatedBuy",
        tag: "15",
        species: "Cattle",
        acquisitionType: "Purchased",
        purchasePrice: 250,
      },
      {
        id: "a6",
        name: "Hidden",
        tag: "99",
        excludeFromReports: true,
        sale: { dateSold: "2026-04-01", pricePerHead: 999 },
      },
    ],
    loadSales: [
      { date: "2025-09-01", headCount: 2, species: "Cattle", totalAmount: 2000, buyerName: "South Yard" },
      { date: "2026-05-01", headCount: 3, species: "Cattle", totalAmount: 4200, buyerName: "North Yard" },
    ],
    expenses: [
      {
        id: "e1",
        date: "2025-02-14",
        amount: 50,
        category: "Feed",
        description: "Hay 2025",
        vendorPayee: "Old Mill",
      },
      {
        id: "e2",
        date: "2026-02-14",
        amount: 85.5,
        category: "Feed",
        description: "Hay, 2nd cutting",
        vendorPayee: 'Miller "Best" Hay, LLC',
        notes: "Paid\ncash",
        animalId: "a2",
      },
      {
        id: "e3",
        amount: 12,
        category: "Supplies",
        description: "Undated salt",
      },
      {
        id: "e4",
        date: "2026-02-16",
        amount: 0,
        category: "Feed",
        description: "Zero amount skipped",
        vendorPayee: "Should Not Appear",
      },
    ],
  };

  it("exports only records dated in the requested tax year", () => {
    const rows = buildScheduleFRows({ ...multiYear, year: 2026 });
    assert.deepEqual(
      rows.map((r) => [r.date, r.category, r.amount, r.vendor]),
      [
        ["2026-01-10", "Livestock Purchased", -800, ""],
        ["2026-02-14", "Feed Expense", -85.5, 'Miller "Best" Hay, LLC'],
        ["2026-03-02", "Livestock Sales", 1500, ""],
        ["2026-05-01", "Livestock Sales", 4200, ""],
      ],
    );
    assert.equal(rows.some((r) => (r.date || "").startsWith("2025") || (r.date || "").startsWith("2024")), false);
    assert.equal(rows.some((r) => !r.date), false);
    assert.equal(rows.some((r) => r.description.includes("Hidden") || r.description.includes("Zero amount")), false);
  });

  it("keeps Vendor, signs, skip rules, and CSV escaping when filtering by year", () => {
    const csv = buildScheduleFCsv({ ...multiYear, year: "2026" });
    const lines = csv.split("\r\n");
    assert.equal(lines[0], "Date,Description,Vendor,Category,Amount,Animal Tag,Notes");
    assert.equal(
      lines[2],
      '2026-02-14,"Hay, 2nd cutting","Miller ""Best"" Hay, LLC",Feed Expense,-85.5,13,"Paid\ncash"',
    );
    assert.equal(lines.length, 5);
    assert.equal(scheduleFCsvFilename(2026), "schedule-f-2026.csv");
  });

  it("exports every year, including undated purchases and expenses, in all-years mode", () => {
    const rows = buildScheduleFRows({ ...multiYear, year: SCHEDULE_F_ALL_YEARS });
    assert.deepEqual(
      rows.map((r) => [r.date || "", r.category, r.amount]),
      [
        ["", "Livestock Purchased", -250],
        ["", "Other Farm Expense", -12],
        ["2024-11-20", "Livestock Purchased", -400],
        ["2025-02-14", "Feed Expense", -50],
        ["2025-06-01", "Livestock Sales", 1100],
        ["2025-09-01", "Livestock Sales", 2000],
        ["2026-01-10", "Livestock Purchased", -800],
        ["2026-02-14", "Feed Expense", -85.5],
        ["2026-03-02", "Livestock Sales", 1500],
        ["2026-05-01", "Livestock Sales", 4200],
      ],
    );
    const omittedYearRows = buildScheduleFRows(multiYear);
    assert.deepEqual(omittedYearRows, rows);
    assert.equal(scheduleFCsvFilename(SCHEDULE_F_ALL_YEARS), "schedule-f-all-years.csv");
    assert.equal(scheduleFCsvFilename(null), "schedule-f-all-years.csv");
  });
});

describe("defaultScheduleFYear", () => {
  it("defaults to the prior year throughout January", () => {
    assert.equal(defaultScheduleFYear(new Date(2027, 0, 1)), 2026);
    assert.equal(defaultScheduleFYear(new Date(2027, 0, 31)), 2026);
  });

  it("defaults to the current year from February onward", () => {
    assert.equal(defaultScheduleFYear(new Date(2026, 11, 31)), 2026);
    assert.equal(defaultScheduleFYear(new Date(2027, 1, 1)), 2027);
    assert.equal(defaultScheduleFYear(new Date(2027, 3, 15)), 2027);
  });
});

describe("scheduleFYearOptions", () => {
  it("includes recent years and years present in the ledger", () => {
    const years = scheduleFYearOptions({
      animals: [{ sale: { dateSold: "2022-04-01" }, purchaseDate: "2021-08-01" }],
      loadSales: [{ date: "2023-09-01" }],
      expenses: [{ date: "2020-01-15" }],
      now: new Date(2026, 11, 31),
    });
    assert.deepEqual(years, [2026, 2025, 2024, 2023, 2022, 2021, 2020]);
  });
});
