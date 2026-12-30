import { getAnimalName } from "./helpers.js";
import { expenseVendorPayee } from "./expenseVendor.js";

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

export function buildScheduleFRows({ animals, loadSales, expenses } = {}) {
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
  return rows;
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
