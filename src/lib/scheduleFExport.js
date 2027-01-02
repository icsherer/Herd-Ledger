import { getAnimalName } from "./helpers.js";
import { expenseVendorPayee } from "./expenseVendor.js";

export const SCHEDULE_F_ALL_YEARS = "all";

/**
 * Default tax year for Schedule F export and the Annual Summary.
 * Throughout January, ranchers are usually closing the prior year's books,
 * so the default is last year; from February onward it is the current year.
 */
export function defaultScheduleFYear(now = new Date()) {
  const year = now.getFullYear();
  return now.getMonth() === 0 ? year - 1 : year;
}

export function isScheduleFAllYears(year) {
  return year == null || year === "" || year === SCHEDULE_F_ALL_YEARS;
}

export function scheduleFCsvFilename(year) {
  if (isScheduleFAllYears(year)) return "schedule-f-all-years.csv";
  return `schedule-f-${year}.csv`;
}

export function matchesScheduleFYear(dateStr, year) {
  if (isScheduleFAllYears(year)) return true;
  if (!dateStr) return false;
  return String(dateStr).startsWith(String(year));
}

/** Years offered in the Schedule F / Annual Summary selectors, newest first. */
export function scheduleFYearOptions({ animals, loadSales, expenses, haySales, now = new Date() } = {}) {
  const years = new Set();
  const currentYear = now.getFullYear();
  years.add(currentYear);
  years.add(currentYear - 1);
  years.add(currentYear - 2);
  years.add(currentYear - 3);
  years.add(defaultScheduleFYear(now));

  const addYear = (dateStr) => {
    if (!dateStr) return;
    const y = Number(String(dateStr).slice(0, 4));
    if (Number.isInteger(y) && y >= 1900 && y <= 2100) years.add(y);
  };

  (animals || []).forEach((a) => {
    addYear(a.sale?.dateSold);
    addYear(a.purchaseDate);
  });
  (loadSales || []).forEach((l) => addYear(l.date));
  (haySales || []).forEach((s) => addYear(s.saleDate));
  (expenses || []).forEach((e) => addYear(e.date));

  return Array.from(years).sort((a, b) => b - a);
}

export const SCHEDULE_F_CSV_HEADERS = [
  "Date",
  "Description",
  "Vendor",
  "Category",
  "Amount",
  "Animal Tag",
  "Notes",
];

/** RFC 4180 field: quote when the value contains a comma, quote, CR, or LF. */
export function escapeCsvValue(value) {
  const s = value == null ? "" : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildScheduleFRows({ animals, loadSales, expenses, haySales, year } = {}) {
  const rows = [];
  const soldAnimals = (animals || [])
    .filter((a) => a.sale)
    .sort((x, y) => (y.sale?.dateSold || "").localeCompare(x.sale?.dateSold || ""));

  soldAnimals.forEach((a) => {
    if (a.excludeFromReports) return;
    if (!a.sale?.dateSold) return;
    const amt = Number(a.sale?.pricePerHead) || 0;
    if (amt === 0) return;
    rows.push({
      date: a.sale.dateSold,
      description: `Livestock sale — ${getAnimalName(a)}${a.species ? ` ${a.species}` : ""}`,
      vendor: "",
      category: "Livestock Sales",
      amount: amt,
      animalTag: a.tag || "",
      notes: a.sale?.notes || "",
    });
  });

  (loadSales || []).forEach((l) => {
    const amt = Number(l.totalAmount) || 0;
    if (!l.date || amt === 0) return;
    rows.push({
      date: l.date,
      description: `Load sale — ${l.headCount || 0} head ${l.species || ""}${l.buyerName ? ` to ${l.buyerName}` : ""}`,
      vendor: "",
      category: "Livestock Sales",
      amount: amt,
      animalTag: "",
      notes: l.notes || "",
    });
  });

  (animals || [])
    .filter((a) => !a.excludeFromReports && a.acquisitionType === "Purchased" && a.purchasePrice != null && a.purchasePrice > 0)
    .forEach((a) => {
      rows.push({
        date: a.purchaseDate || "",
        description: `Purchase — ${getAnimalName(a)}${a.species ? ` ${a.species}` : ""}${a.purchasedFrom ? ` from ${a.purchasedFrom}` : ""}`,
        vendor: "",
        category: "Livestock Purchased",
        amount: -(Number(a.purchasePrice) || 0),
        animalTag: a.tag || "",
        notes: "",
      });
    });

  (haySales || []).forEach((sale) => {
    const amt = Number(sale.totalAmount) || 0;
    if (!sale.saleDate || amt === 0) return;
    rows.push({
      date: sale.saleDate,
      description: `Hay sale — ${sale.quantity || 0} bales${sale.buyerName ? ` to ${sale.buyerName}` : ""}`,
      vendor: "",
      category: "Hay Sales",
      amount: amt,
      animalTag: "",
      notes: "",
    });
  });

  (expenses || []).forEach((e) => {
    const amt = -(Number(e.amount) || 0);
    if (amt === 0) return;
    let category = "Other Farm Expense";
    const cat = (e.category || "").toLowerCase();
    if (cat.includes("feed")) category = "Feed Expense";
    else if (cat.includes("vet") || cat.includes("medic")) category = "Veterinary";
    rows.push({
      date: e.date || "",
      description: (e.description || e.category || "Expense").slice(0, 200),
      vendor: expenseVendorPayee(e),
      category,
      amount: amt,
      animalTag: e.animalId ? ((animals || []).find((a) => a.id === e.animalId)?.tag || "") : "",
      notes: e.notes || "",
    });
  });

  rows.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  if (isScheduleFAllYears(year)) return rows;
  return rows.filter((r) => matchesScheduleFYear(r.date, year));
}

export function buildScheduleFCsv(data) {
  const rows = buildScheduleFRows(data);
  return [
    SCHEDULE_F_CSV_HEADERS.map(escapeCsvValue).join(","),
    ...rows.map((r) =>
      [r.date, r.description, r.vendor, r.category, r.amount, r.animalTag, r.notes]
        .map(escapeCsvValue)
        .join(","),
    ),
  ].join("\r\n");
}
