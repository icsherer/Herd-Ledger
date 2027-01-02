import { useState } from "react";
import { fmt, getAnimalName, formatCompactDollar } from "../lib/helpers.js";
import {
  SCHEDULE_F_ALL_YEARS,
  buildScheduleFCsv,
  defaultScheduleFYear,
  scheduleFCsvFilename,
  scheduleFYearOptions,
} from "../lib/scheduleFExport.js";
import { SPECIES } from "../lib/constants.js";
import { sanitizeDate, todayLocalISODate, localISODateFromDate } from "../lib/dateUtils.js";
import { flatSaleAmountError, haySalesIncome, isFlatSale } from "../lib/flatSales.js";
import { Card, Btn, Input, Select, SectionTitle, Textarea } from "./ui.jsx";
import DateInputWithValidation from "./DateInputWithValidation.jsx";
import BillOfSaleModal from "./BillOfSaleModal.jsx";

const emptySaleEditForm = () => ({
  dateSold: "",
  pricePerHead: "",
  buyerName: "",
  buyerContact: "",
  saleType: "",
  weightAtSale: "",
  saleLocation: "",
  notes: "",
});

export default function Sales({ animals, setAnimals, loadSales, setLoadSales, haySales = [], expenses, settings, contacts, supabase, userId }) {
  const currentYear = new Date().getFullYear();
  const defaultTaxYear = defaultScheduleFYear();
  const [year, setYear] = useState(defaultTaxYear);
  const [exportAllYears, setExportAllYears] = useState(false);
  const [plYear, setPlYear] = useState(currentYear);
  const [showLoadForm, setShowLoadForm] = useState(false);
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");
  const [filterSpecies, setFilterSpecies] = useState("");
  const [filterMonthYear, setFilterMonthYear] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [editingSaleAnimalId, setEditingSaleAnimalId] = useState(null);
  const [expandedSaleId, setExpandedSaleId] = useState(null);
  const [expandedLoadSaleId, setExpandedLoadSaleId] = useState(null);
  const [selectedLoadAnimalIds, setSelectedLoadAnimalIds] = useState([]);
  const [saleEditForm, setSaleEditForm] = useState(emptySaleEditForm);
  const [showFlatSaleModal, setShowFlatSaleModal] = useState(false);
  const [editingFlatSaleId, setEditingFlatSaleId] = useState(null);
  const [flatSaleForm, setFlatSaleForm] = useState({
    date: todayLocalISODate(),
    species: "Cattle",
    headCount: "",
    totalAmount: "",
    buyerName: "",
    notes: "",
  });
  const [loadForm, setLoadForm] = useState({
    date: todayLocalISODate(),
    headCount: "",
    species: "Cattle",
    averageWeight: "",
    priceType: "perHead",
    priceValue: "",
    totalAmount: "",
    buyerName: "",
    notes: "",
  });

  const [bosModal, setBosModal] = useState(null); // { sale, saleType }
  const [ledgerTab, setLedgerTab] = useState("summary");
  const [showFilters, setShowFilters] = useState(false);

  const soldAnimals = (animals || []).filter(a => a.sale).sort((x, y) => (y.sale?.dateSold || "").localeCompare(x.sale?.dateSold || ""));
  const loadSalesSorted = [...(loadSales || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const speciesWithSales = Array.from(new Set([
    ...soldAnimals.map(a => a.species).filter(Boolean),
    ...(loadSales || []).map(l => l.species).filter(Boolean),
  ])).sort((a, b) => a.localeCompare(b));

  const filterStartSan = sanitizeDate(filterStartDate);
  const filterEndSan = sanitizeDate(filterEndDate);
  const inDateRange = (dateStr) => {
    if (!dateStr) return false;
    if (filterStartSan && dateStr < filterStartSan) return false;
    if (filterEndSan && dateStr > filterEndSan) return false;
    if (filterYear && !dateStr.startsWith(String(filterYear))) return false;
    return true;
  };

  const filteredSoldAnimals = soldAnimals.filter(a => {
    if (!inDateRange(a.sale?.dateSold)) return false;
    if (filterSpecies && a.species !== filterSpecies) return false;
    return true;
  });
  const filteredLoadSales = (loadSales || []).filter(l => {
    if (!inDateRange(l.date)) return false;
    if (filterSpecies && l.species !== filterSpecies) return false;
    return true;
  });

  const filterActive = filterStartDate || filterEndDate || filterSpecies || filterMonthYear || filterYear;

  const filteredHeadCount = filteredSoldAnimals.length + filteredLoadSales.reduce((s, l) => s + (Number(l.headCount) || 0), 0);
  const filteredRevenue = filteredSoldAnimals.reduce((s, a) => s + (Number(a.sale?.pricePerHead) || 0), 0) + filteredLoadSales.reduce((s, l) => s + (Number(l.totalAmount) || 0), 0);
  const filteredNetGain = filteredSoldAnimals.reduce((s, a) => {
    const salePrice = Number(a.sale?.pricePerHead) || 0;
    const purchasePrice = a.acquisitionType === "Purchased" && a.purchasePrice != null ? Number(a.purchasePrice) : 0;
    return s + (salePrice - purchasePrice);
  }, 0) + filteredLoadSales.reduce((s, l) => s + (Number(l.totalAmount) || 0), 0);

  function setMonthYear(value) {
    setFilterMonthYear(value);
    if (!value) {
      setFilterStartDate("");
      setFilterEndDate("");
      return;
    }
    const [y, m] = value.split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const last = new Date(y, m, 0);
    setFilterStartDate(localISODateFromDate(first));
    setFilterEndDate(localISODateFromDate(last));
  }

  function clearFilters() {
    setFilterStartDate("");
    setFilterEndDate("");
    setFilterSpecies("");
    setFilterMonthYear("");
    setFilterYear("");
  }

  const individualSalesYTD = soldAnimals
    .filter(a => a.sale?.dateSold && a.sale.dateSold.startsWith(String(year)))
    .reduce((sum, a) => sum + (Number(a.sale?.pricePerHead) || 0), 0);
  const loadSalesYTD = (loadSales || [])
    .filter(l => l.date && l.date.startsWith(String(year)))
    .reduce((sum, l) => sum + (Number(l.totalAmount) || 0), 0);
  const haySalesYTD = (haySales || [])
    .filter(s => s.saleDate && s.saleDate.startsWith(String(year)))
    .reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);
  const totalSalesRevenueYTD = individualSalesYTD + loadSalesYTD + haySalesYTD;
  const purchasesYTD = (animals || [])
    .filter(a => !a.excludeFromReports && a.acquisitionType === "Purchased" && a.purchasePrice != null && a.purchasePrice > 0 && a.purchaseDate && a.purchaseDate.startsWith(String(year)))
    .reduce((sum, a) => sum + (Number(a.purchasePrice) || 0), 0);
  const expensesYTD = (expenses || [])
    .filter(e => e.date && e.date.startsWith(String(year)))
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const netProfitLossYTD = totalSalesRevenueYTD - purchasesYTD - expensesYTD;

  // Tax summary card — scoped to filterYear (or all-time if none selected)
  const taxYearStr = filterYear ? String(filterYear) : null;
  const taxSalesIncome =
    soldAnimals
      .filter(a => !taxYearStr || a.sale?.dateSold?.startsWith(taxYearStr))
      .reduce((s, a) => s + (Number(a.sale?.pricePerHead) || 0), 0)
    + (loadSales || [])
      .filter(l => !taxYearStr || l.date?.startsWith(taxYearStr))
      .reduce((s, l) => s + (Number(l.totalAmount) || 0), 0)
    + haySalesIncome(haySales, taxYearStr);
  const taxPurchasesTotal = (animals || [])
    .filter(a => a.acquisitionType === "Purchased" && (Number(a.purchasePrice) || 0) > 0)
    .filter(a => !taxYearStr || (a.purchaseDate && a.purchaseDate.startsWith(taxYearStr)))
    .reduce((s, a) => s + (Number(a.purchasePrice) || 0), 0);
  const taxExpensesTotal = (expenses || [])
    .filter(e => !taxYearStr || (e.date && e.date.startsWith(taxYearStr)))
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const taxNet = taxSalesIncome - taxPurchasesTotal - taxExpensesTotal;

  // Purchases section display data
  const displayPurchases = (animals || [])
    .filter(a => a.acquisitionType === "Purchased" && (Number(a.purchasePrice) || 0) > 0)
    .filter(a => !filterYear || (a.purchaseDate && a.purchaseDate.startsWith(String(filterYear))))
    .sort((a, b) => (b.purchaseDate || "").localeCompare(a.purchaseDate || ""));
  const displayPurchasesTotal = displayPurchases.reduce((s, a) => s + (Number(a.purchasePrice) || 0), 0);

  function saveLoadSale() {
    const headCount = parseInt(loadForm.headCount, 10);
    const avgWt = loadForm.averageWeight?.trim() ? parseFloat(loadForm.averageWeight) : null;
    const priceVal = loadForm.priceValue?.trim() ? parseFloat(loadForm.priceValue) : null;
    let total = loadForm.totalAmount?.trim() ? parseFloat(loadForm.totalAmount) : null;
    if (total == null && priceVal != null && headCount >= 1) {
      if (loadForm.priceType === "perHead") total = headCount * priceVal;
      else if (loadForm.priceType === "perLb" && avgWt != null) total = headCount * avgWt * priceVal;
    }
    setLoadSales(prev => [...(prev || []), {
      id: Date.now().toString(),
      date: sanitizeDate(loadForm.date) || undefined,
      headCount: headCount >= 1 ? headCount : undefined,
      species: loadForm.species || undefined,
      averageWeight: avgWt ?? undefined,
      priceType: loadForm.priceType,
      priceValue: priceVal ?? undefined,
      totalAmount: total ?? undefined,
      buyerName: loadForm.buyerName?.trim() || undefined,
      notes: loadForm.notes?.trim() || undefined,
      animalIds: selectedLoadAnimalIds.length > 0 ? [...selectedLoadAnimalIds] : [],
    }]);
    setLoadForm({ date: todayLocalISODate(), headCount: "", species: "Cattle", averageWeight: "", priceType: "perHead", priceValue: "", totalAmount: "", buyerName: "", notes: "" });
    setSelectedLoadAnimalIds([]);
    setShowLoadForm(false);
  }

  function removeLoadSale(id) {
    setLoadSales(prev => (prev || []).filter(l => l.id !== id));
  }

  function saveFlatSale() {
    const headCount = parseInt(flatSaleForm.headCount, 10);
    if (!flatSaleForm.date || !Number.isFinite(headCount) || headCount < 1) return;
    const total = flatSaleForm.totalAmount.trim() ? parseFloat(flatSaleForm.totalAmount) : null;
    const amountError = flatSaleAmountError(flatSaleForm.totalAmount.trim() ? flatSaleForm.totalAmount : null);
    if (amountError) {
      window.alert(amountError);
      return;
    }
    const record = {
      id: editingFlatSaleId || Date.now().toString(),
      type: "flat",
      priceType: "flat",
      date: sanitizeDate(flatSaleForm.date) || undefined,
      species: flatSaleForm.species || undefined,
      headCount,
      totalAmount: total ?? undefined,
      buyerName: flatSaleForm.buyerName.trim() || undefined,
      notes: flatSaleForm.notes.trim() || undefined,
    };
    setLoadSales(prev => editingFlatSaleId
      ? (prev || []).map(sale => sale.id === editingFlatSaleId ? { ...sale, ...record } : sale)
      : [...(prev || []), record]);
    setFlatSaleForm({ date: todayLocalISODate(), species: "Cattle", headCount: "", totalAmount: "", buyerName: "", notes: "" });
    setEditingFlatSaleId(null);
    setShowFlatSaleModal(false);
  }

  function openSaleEdit(animal) {
    const s = animal?.sale;
    setEditingSaleAnimalId(animal.id);
    setSaleEditForm({
      dateSold: sanitizeDate(s?.dateSold ?? "") || (s?.dateSold ?? ""),
      pricePerHead: s?.pricePerHead != null ? String(s.pricePerHead) : "",
      buyerName: s?.buyerName ?? "",
      buyerContact: s?.buyerContact ?? "",
      saleType: s?.saleType ?? "",
      weightAtSale: s?.weightAtSale != null ? String(s.weightAtSale) : "",
      saleLocation: s?.saleLocation ?? "",
      notes: s?.notes ?? "",
    });
  }

  function closeSaleEdit() {
    setEditingSaleAnimalId(null);
    setSaleEditForm(emptySaleEditForm());
  }

  function saveSaleEdit() {
    if (!setAnimals || !editingSaleAnimalId) return;
    const priceVal = saleEditForm.pricePerHead?.trim() ? parseFloat(saleEditForm.pricePerHead) : undefined;
    const weightVal = saleEditForm.weightAtSale?.trim() ? parseFloat(saleEditForm.weightAtSale) : undefined;
    const saleRec = {
      dateSold: sanitizeDate(saleEditForm.dateSold) || undefined,
      pricePerHead: priceVal,
      buyerName: saleEditForm.buyerName?.trim() || undefined,
      buyerContact: saleEditForm.buyerContact?.trim() || undefined,
      saleType: saleEditForm.saleType?.trim() || undefined,
      weightAtSale: weightVal,
      saleLocation: saleEditForm.saleLocation?.trim() || undefined,
      notes: saleEditForm.notes?.trim() || undefined,
    };
    setAnimals(prev =>
      prev.map(an => (an.id === editingSaleAnimalId ? { ...an, sale: saleRec } : an))
    );
    closeSaleEdit();
  }

  function deleteSaleRecord(animalId) {
    const msg = "Are you sure you want to delete this sale record? The animal will be returned to your active herd.";
    if (!window.confirm(msg)) return;
    if (!setAnimals) return;
    setAnimals(prev =>
      prev.map(an => (an.id === animalId ? { ...an, sale: undefined } : an))
    );
    if (editingSaleAnimalId === animalId) closeSaleEdit();
  }

  function exportAnnualSummaryCSV() {
    const rows = [
      ["Schedule F Tax Summary", ""],
      ["Year", year],
      ["", ""],
      ["Income", ""],
      ["Total livestock sales (individual + load)", totalSalesRevenueYTD.toFixed(2)],
      ["", ""],
      ["Expenses / Cost of goods", ""],
      ["Total livestock purchased", purchasesYTD.toFixed(2)],
      ["Total farm expenses", expensesYTD.toFixed(2)],
      ["", ""],
      ["Net profit (loss)", netProfitLossYTD.toFixed(2)],
    ];
    const csv = rows.map(r => r.map(c => (typeof c === "string" && (c.includes(",") || c.includes('"')) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `schedule-f-summary-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const taxYearOptions = scheduleFYearOptions({ animals, loadSales, expenses, haySales });
  const exportYearValue = exportAllYears ? SCHEDULE_F_ALL_YEARS : year;

  function handleTaxYearChange(value) {
    if (value === SCHEDULE_F_ALL_YEARS) {
      setExportAllYears(true);
      return;
    }
    setExportAllYears(false);
    setYear(Number(value));
  }

  function exportScheduleF() {
    const csv = buildScheduleFCsv({ animals, loadSales, expenses, haySales, year: exportYearValue });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = scheduleFCsvFilename(exportYearValue);
    a.click();
    URL.revokeObjectURL(url);
  }

  const displaySoldAnimals = filterActive ? filteredSoldAnimals : soldAnimals;
  const displayLoadSales = filterActive ? filteredLoadSales : loadSalesSorted;
  const displayGroupLoadSales = displayLoadSales.filter(l => !isFlatSale(l));
  const displayFlatSales = displayLoadSales.filter(l => isFlatSale(l));

  const monthYearOptions = (() => {
    const seen = new Set();
    (soldAnimals || []).forEach(a => {
      const d = a.sale?.dateSold;
      if (d && d.length >= 7) {
        const ym = d.slice(0, 7);
        seen.add(ym);
      }
    });
    (loadSales || []).forEach(l => {
      const d = l.date;
      if (d && d.length >= 7) {
        const ym = d.slice(0, 7);
        seen.add(ym);
      }
    });
    return Array.from(seen)
      .sort((a, b) => b.localeCompare(a))
      .map(ym => {
        const [y, m] = ym.split("-").map(Number);
        const label = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
        return { value: ym, label };
      });
  })();
  const hasAnySales = soldAnimals.length > 0 || (loadSales || []).length > 0;

  // ── P&L report calculations ────────────────────────────────────────────────
  const plFarmName = settings?.farmName || "My Farm";
  const plOwnerName = settings?.ownerName || "";
  const plGeneratedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const plStr = String(plYear);

  const plIndividualSalesAmt = (animals || [])
    .filter(a => a.sale?.dateSold?.startsWith(plStr))
    .reduce((s, a) => s + (Number(a.sale?.pricePerHead) || 0), 0);
  const plGroupLoadSalesAmt = (loadSales || [])
    .filter(l => l.date?.startsWith(plStr) && !isFlatSale(l))
    .reduce((s, l) => s + (Number(l.totalAmount) || 0), 0);
  const plFlatSalesAmt = (loadSales || [])
    .filter(l => l.date?.startsWith(plStr) && isFlatSale(l))
    .reduce((s, l) => s + (Number(l.totalAmount) || 0), 0);
  const plHaySalesAmt = (haySales || [])
    .filter(s => s.saleDate?.startsWith(plStr))
    .reduce((s, sale) => s + (Number(sale.totalAmount) || 0), 0);
  const plTotalIncome = plIndividualSalesAmt + plGroupLoadSalesAmt + plFlatSalesAmt + plHaySalesAmt;

  const plExpenseCategories = ["Feed", "Veterinary", "Medicine", "Equipment", "Supplies", "Labor", "Fuel", "Land/Lease", "Other"];
  const plExpenseRows = plExpenseCategories.map(cat => ({
    cat,
    amt: (expenses || []).filter(e => e.date?.startsWith(plStr) && e.category === cat).reduce((s, e) => s + (Number(e.amount) || 0), 0),
  }));
  const plLivestockPurchasedAmt = (animals || [])
    .filter(a => !a.excludeFromReports && a.acquisitionType === "Purchased" && a.purchasePrice != null && a.purchaseDate?.startsWith(plStr))
    .reduce((s, a) => s + (Number(a.purchasePrice) || 0), 0);
  const plTotalExpenses = plExpenseRows.reduce((s, r) => s + r.amt, 0) + plLivestockPurchasedAmt;
  const plNetIncome = plTotalIncome - plTotalExpenses;

  const scheduleFLines = { Feed: "Line 15", Veterinary: "Line 32", Medicine: "Line 32", Equipment: "Line 18", Labor: "Line 22", Fuel: "Line 20", "Land/Lease": "Line 24", Supplies: "—", Other: "—" };
  const $pl = n => "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2 });

  function printPLReport() {
    const existing = document.getElementById("hl-pl-print-root");
    if (existing) existing.remove();

    const netColor = plNetIncome >= 0 ? "#1B3A2B" : "#C0392B";
    const incomeRows = [
      { label: "Livestock Sales (Individual)", amt: plIndividualSalesAmt },
      { label: "Load / Group Sales", amt: plGroupLoadSalesAmt },
      { label: "Flat Sales", amt: plFlatSalesAmt },
      { label: "Hay Sales", amt: plHaySalesAmt },
    ];
    const expenseRowsWithPurchases = [
      ...plExpenseRows,
      { cat: "Livestock Purchased", amt: plLivestockPurchasedAmt },
    ].filter(r => r.amt > 0);
    const scheduleFRef = [
      ...plExpenseRows.filter(r => r.amt > 0).map(r => ({ label: r.cat, line: scheduleFLines[r.cat] || "—" })),
      ...(plLivestockPurchasedAmt > 0 ? [{ label: "Livestock Purchased", line: "Line 10" }] : []),
      { label: "Livestock Sales Income", line: "Part I, Line 1a" },
    ];

    const purchasedDetail = (animals || [])
      .filter(a => !a.excludeFromReports && a.acquisitionType === "Purchased" && a.purchasePrice != null && Number(a.purchasePrice) > 0 && a.purchaseDate?.startsWith(plStr))
      .sort((a, b) => (a.purchaseDate || "").localeCompare(b.purchaseDate || ""));

    const soldDetail = (animals || [])
      .filter(a => !a.excludeFromReports && a.sale?.dateSold?.startsWith(plStr) && (Number(a.sale?.pricePerHead) || 0) > 0)
      .sort((a, b) => (a.sale.dateSold || "").localeCompare(b.sale.dateSold || ""));

    const rowHtml = (label, amt, bold = false, color = "#141A14") =>
      `<tr style="border-bottom:1px solid #EDE6D6;">
        <td style="padding:6px 12px;font-weight:${bold ? 700 : 400};color:${color}">${label}</td>
        <td style="padding:6px 12px;text-align:right;font-weight:${bold ? 700 : 400};color:${color}">${$pl(amt)}</td>
      </tr>`;

    const html = `
      <div id="hl-pl-print-root" style="font-family:Georgia,serif;color:#141A14;background:#fff;max-width:760px;margin:0 auto;padding:0;">
        <!-- Header -->
        <div style="background:#1B3A2B;color:#fff;padding:32px 40px 28px;margin-bottom:0;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:16px;">
            <div>
              <div style="font-family:'Playfair Display',Georgia,serif;font-size:28px;font-weight:700;letter-spacing:0.5px;line-height:1.1;">Herd Ledger</div>
              <div style="font-size:11px;color:#F0C060;letter-spacing:3px;text-transform:uppercase;margin-top:4px;">Livestock Management</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:13px;color:rgba(255,255,255,0.7);">Generated ${plGeneratedDate}</div>
            </div>
          </div>
          <div style="margin-top:24px;padding-top:20px;border-top:1px solid rgba(255,255,255,0.2);">
            <div style="font-family:'Playfair Display',Georgia,serif;font-size:22px;font-weight:600;color:#F0C060;margin-bottom:6px;">Farm Profit &amp; Loss Statement</div>
            <div style="font-size:15px;color:rgba(255,255,255,0.9);margin-bottom:2px;">
              ${plFarmName}${plOwnerName ? ` &mdash; ${plOwnerName}` : ""}
            </div>
            <div style="font-size:13px;color:rgba(255,255,255,0.6);">Tax Year ${plStr}</div>
          </div>
        </div>

        <!-- Body -->
        <div style="padding:20px 40px;">

          <!-- Income -->
          <div style="margin-bottom:18px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#1B3A2B;border-bottom:2px solid #1B3A2B;padding-bottom:6px;margin-bottom:0;">Income</div>
            <table style="width:100%;border-collapse:collapse;font-size:14px;">
              <tbody>
                ${incomeRows.map(r => rowHtml(r.label, r.amt)).join("")}
                ${rowHtml("Total Income", plTotalIncome, true, "#1B3A2B")}
              </tbody>
            </table>
          </div>

          <!-- Expenses -->
          <div style="margin-bottom:18px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#1B3A2B;border-bottom:2px solid #1B3A2B;padding-bottom:6px;margin-bottom:0;">Expenses</div>
            <table style="width:100%;border-collapse:collapse;font-size:14px;">
              <tbody>
                ${expenseRowsWithPurchases.map(r => rowHtml(r.cat, r.amt)).join("")}
                ${rowHtml("Total Expenses", plTotalExpenses, true, "#C0392B")}
              </tbody>
            </table>
          </div>

          <!-- Net Farm Income -->
          <div style="background:#F7F2E8;border:2px solid ${netColor};border-radius:6px;padding:20px 24px;margin-bottom:32px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#6B7B6B;margin-bottom:4px;">Net Farm Income</div>
              <div style="font-size:13px;color:#6B7B6B;">Total Income &minus; Total Expenses</div>
            </div>
            <div style="font-family:'Playfair Display',Georgia,serif;font-size:26px;font-weight:700;color:${netColor};">
              ${plNetIncome < 0 ? "(" : ""}${$pl(plNetIncome)}${plNetIncome < 0 ? ")" : ""}
            </div>
          </div>

          <!-- Schedule F Reference -->
          <div>
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#1B3A2B;border-bottom:2px solid #C9952A;padding-bottom:6px;margin-bottom:0;">Schedule F Reference</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <thead>
                <tr style="background:#F7F2E8;">
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Line Item</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Schedule F Line</th>
                </tr>
              </thead>
              <tbody>
                ${scheduleFRef.map(r => `<tr style="border-bottom:1px solid #EDE6D6;"><td style="padding:6px 12px;">${r.label}</td><td style="padding:6px 12px;color:#C9952A;font-weight:600;">${r.line}</td></tr>`).join("")}
              </tbody>
            </table>
            <div style="margin-top:8px;padding:8px 16px;background:#FFF8EC;border-left:3px solid #C9952A;font-size:12px;color:#6B7B6B;line-height:1.6;">
              <strong>Disclaimer:</strong> Consult your tax professional. This report is for reference only and does not constitute tax advice. Line numbers reference IRS Schedule F (Form 1040) and are subject to change.
            </div>
          </div>

          ${purchasedDetail.length > 0 ? `
          <!-- Livestock Purchased Detail -->
          <div style="margin-top:28px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#1B3A2B;border-bottom:2px solid #1B3A2B;padding-bottom:6px;margin-bottom:0;">Livestock Purchased Detail</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <thead>
                <tr style="background:#F7F2E8;">
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Animal Name</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Species</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Purchase Date</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Purchased From</th>
                  <th style="text-align:right;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${purchasedDetail.map(a => {
                  const name = [a.name, a.tag ? `#${a.tag}` : ""].filter(Boolean).join(" ");
                  return `<tr style="border-bottom:1px solid #EDE6D6;">
                    <td style="padding:6px 12px;">${name || "—"}</td>
                    <td style="padding:6px 12px;color:#6B7B6B;">${a.species || "—"}</td>
                    <td style="padding:6px 12px;">${a.purchaseDate ? fmt(a.purchaseDate) : "—"}</td>
                    <td style="padding:6px 12px;">${a.purchasedFrom || "—"}</td>
                    <td style="padding:6px 12px;text-align:right;">${$pl(Number(a.purchasePrice))}</td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
          ` : ""}

          ${soldDetail.length > 0 ? `
          <!-- Livestock Sales Detail -->
          <div style="margin-top:28px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#1B3A2B;border-bottom:2px solid #1B3A2B;padding-bottom:6px;margin-bottom:0;">Livestock Sales Detail</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <thead>
                <tr style="background:#F7F2E8;">
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Animal Name</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Species</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Date Sold</th>
                  <th style="text-align:left;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Buyer</th>
                  <th style="text-align:right;padding:8px 12px;font-weight:600;color:#6B7B6B;font-size:11px;letter-spacing:0.8px;text-transform:uppercase;">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${soldDetail.map(a => {
                  const name = [a.name, a.tag ? `#${a.tag}` : ""].filter(Boolean).join(" ");
                  return `<tr style="border-bottom:1px solid #EDE6D6;">
                    <td style="padding:6px 12px;">${name || "—"}</td>
                    <td style="padding:6px 12px;color:#6B7B6B;">${a.species || "—"}</td>
                    <td style="padding:6px 12px;">${a.sale?.dateSold ? fmt(a.sale.dateSold) : "—"}</td>
                    <td style="padding:6px 12px;">${a.sale?.buyerName || "—"}</td>
                    <td style="padding:6px 12px;text-align:right;">${$pl(Number(a.sale?.pricePerHead) || 0)}</td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
          ` : ""}

        </div>
      </div>
    `;

    const wrapper = document.createElement("div");
    wrapper.id = "hl-pl-print-root";
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);

    window.print();

    setTimeout(() => {
      const el = document.getElementById("hl-pl-print-root");
      if (el) el.remove();
    }, 1000);
  }

  return (
    <div className="hl-page hl-fade-in">
      <SectionTitle action={
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <Btn variant="secondary" onClick={() => setShowFlatSaleModal(true)}>+ Flat Sale</Btn>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <label htmlFor="hl-schedule-f-year" style={{ fontSize: "12px", fontWeight: 600, color: "var(--muted)", whiteSpace: "nowrap" }}>Tax year</label>
            <select
              id="hl-schedule-f-year"
              value={exportYearValue}
              onChange={e => handleTaxYearChange(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "13px", background: "#fff", height: "36px" }}
              aria-label="Schedule F tax year"
            >
              {taxYearOptions.map(y => <option key={y} value={y}>{y}</option>)}
              <option value={SCHEDULE_F_ALL_YEARS}>All years</option>
            </select>
            <Btn onClick={exportScheduleF}>Export Schedule F CSV</Btn>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <select
              value={plYear}
              onChange={e => setPlYear(Number(e.target.value))}
              style={{ padding: "8px 10px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "13px", background: "#fff", height: "36px" }}
              aria-label="P&L report year"
            >
              {[currentYear, currentYear - 1, currentYear - 2, currentYear - 3].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <Btn onClick={printPLReport}>Download P&amp;L Report</Btn>
          </div>
        </div>
      }>
        Ledger
      </SectionTitle>

      {showFlatSaleModal && (
        <div className="hl-modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => setShowFlatSaleModal(false)}>
          <Card style={{ maxWidth: "480px", width: "100%", margin: "20px", padding: "24px", borderLeft: "4px solid var(--brass)" }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'Playfair Display'", fontSize: "18px", fontWeight: 600, marginBottom: "16px" }}>{editingFlatSaleId ? "Edit Flat Sale" : "Record Flat Sale"}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <DateInputWithValidation label="Date *" value={flatSaleForm.date} onValueChange={v => setFlatSaleForm(p => ({ ...p, date: v }))} />
              <Select label="Species" value={flatSaleForm.species} onChange={e => setFlatSaleForm(p => ({ ...p, species: e.target.value }))}>
                {Object.keys(SPECIES).map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
              <Input label="Head count *" type="number" min="1" value={flatSaleForm.headCount} onChange={e => setFlatSaleForm(p => ({ ...p, headCount: e.target.value }))} placeholder="e.g. 25" />
              <Input label="Total amount ($)" type="number" min="0" step="0.01" value={flatSaleForm.totalAmount} onChange={e => setFlatSaleForm(p => ({ ...p, totalAmount: e.target.value }))} placeholder="e.g. 36250.00" />
              <Input label="Buyer name" value={flatSaleForm.buyerName} onChange={e => setFlatSaleForm(p => ({ ...p, buyerName: e.target.value }))} placeholder="e.g. Smith Livestock" />
              <Textarea label="Notes" value={flatSaleForm.notes} onChange={e => setFlatSaleForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional" rows={2} />
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "18px" }}>
              <Btn onClick={saveFlatSale} disabled={!flatSaleForm.date || !flatSaleForm.headCount || parseInt(flatSaleForm.headCount, 10) < 1}>Save</Btn>
              <Btn variant="secondary" onClick={() => { setShowFlatSaleModal(false); setEditingFlatSaleId(null); }}>Cancel</Btn>
            </div>
          </Card>
        </div>
      )}

      {/* Filter bar */}
      {(() => {
        const activeFilterCount = [filterSpecies, filterYear, filterMonthYear || filterStartDate || filterEndDate].filter(Boolean).length;
        return (
          <Card style={{ padding: "0", marginBottom: "12px", borderLeft: "4px solid var(--green3)", overflow: "hidden" }}>
            <div
              onClick={() => setShowFilters(f => !f)}
              style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", padding: "12px 20px", userSelect: "none" }}
            >
              <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px" }}>Filters</span>
              {activeFilterCount > 0 && (
                <span style={{ background: "var(--green)", color: "#fff", borderRadius: "999px", padding: "1px 8px", fontSize: "11px", fontWeight: 700, lineHeight: "18px" }}>
                  {activeFilterCount}
                </span>
              )}
              {filterActive && !showFilters && (
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); clearFilters(); }}
                  style={{ background: "none", border: "none", fontSize: "12px", color: "var(--muted)", cursor: "pointer", padding: "0 4px", textDecoration: "underline" }}
                >
                  Clear
                </button>
              )}
              <span style={{ marginLeft: "auto", fontSize: "12px", color: "var(--muted)" }}>{showFilters ? "▲" : "▼"}</span>
            </div>
            {showFilters && (
              <div style={{ padding: "0 20px 16px", borderTop: "1px solid var(--cream2)" }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: "12px", paddingTop: "12px" }}>
                  <DateInputWithValidation label="Start date" value={filterStartDate} onValueChange={setFilterStartDate} style={{ width: "140px" }} />
                  <DateInputWithValidation label="End date" value={filterEndDate} onValueChange={setFilterEndDate} style={{ width: "140px" }} />
                  <div style={{ minWidth: "120px" }}>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "4px" }}>Tax Year</label>
                    <select value={filterYear} onChange={e => setFilterYear(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "14px", background: "#fff" }}>
                      <option value="">All Years</option>
                      {[currentYear, currentYear - 1, currentYear - 2].map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                  <div style={{ minWidth: "140px" }}>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "4px" }}>Month / Year</label>
                    {!hasAnySales ? (
                      <div style={{ padding: "9px 12px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "14px", background: "var(--cream)", color: "var(--muted)" }}>No sales recorded yet</div>
                    ) : (
                      <select value={filterMonthYear} onChange={e => setMonthYear(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "14px", background: "#fff" }}>
                        <option value="">— Select —</option>
                        {monthYearOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    )}
                  </div>
                  <div style={{ minWidth: "160px" }}>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "4px" }}>Species</label>
                    <select value={filterSpecies} onChange={e => setFilterSpecies(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "var(--radius)", border: "1.5px solid var(--cream3)", fontSize: "14px", background: "#fff" }}>
                      <option value="">All Species</option>
                      {speciesWithSales.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <Btn size="sm" variant="secondary" onClick={clearFilters} disabled={!filterActive}>Clear Filters</Btn>
                </div>
                {filterActive && (
                  <div style={{ marginTop: "14px", paddingTop: "14px", borderTop: "1px solid var(--cream2)", display: "flex", flexWrap: "wrap", gap: "20px", fontSize: "14px" }}>
                    <span><strong>Filtered total:</strong> <span style={{ color: "var(--ink2)" }}>{filteredHeadCount}</span> head sold</span>
                    <span><strong>Revenue:</strong> <span style={{ fontWeight: 600, color: "var(--green)" }}>${filteredRevenue.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></span>
                    <span><strong>Net gain:</strong> <span style={{ fontWeight: 600, color: filteredNetGain >= 0 ? "var(--green)" : "var(--danger2)" }}>${filteredNetGain.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></span>
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })()}

      {/* Inner tab bar */}
      {(() => {
        const tabs = [
          { id: "summary", label: "Summary" },
          { id: "sales", label: "Sales" },
          { id: "load-sales", label: "Load Sales" },
          { id: "purchases", label: "Purchases" },
        ];
        return (
          <div style={{ display: "flex", gap: "8px", padding: "4px 0 16px", overflowX: "auto", whiteSpace: "nowrap" }}>
            {tabs.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setLedgerTab(t.id)}
                style={{
                  padding: "6px 14px",
                  borderRadius: "999px",
                  border: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                  background: ledgerTab === t.id ? "var(--green)" : "var(--cream2)",
                  color: ledgerTab === t.id ? "#fff" : "var(--ink)",
                  transition: "background 0.15s, color 0.15s",
                  whiteSpace: "nowrap",
                  touchAction: "manipulation",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        );
      })()}

      {/* Tax Summary */}
      {ledgerTab === "summary" && (
        <Card style={{ padding: "20px 24px", marginBottom: "16px", borderLeft: "4px solid var(--brass)" }}>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px", marginBottom: "14px" }}>
            Tax Summary{filterYear ? ` — ${filterYear}` : " — All Years"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px" }}>
            {[
              { label: "Total Sales Income", value: taxSalesIncome, color: "var(--green)" },
              { label: "Total Animal Purchases", value: taxPurchasesTotal, color: "var(--ink2)" },
              { label: "Total Expenses", value: taxExpensesTotal, color: "var(--ink2)" },
            ].map(({ label, value, color }) => (
              <div key={label} className="hl-sales-summary-tile">
                <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "6px", lineHeight: 1.3 }}>{label}</div>
                <div className="hl-sales-summary-value" style={{ fontFamily: "'Playfair Display'", fontWeight: 700, color }}>{formatCompactDollar(value)}</div>
              </div>
            ))}
            <div style={{ background: taxNet >= 0 ? "rgba(107,140,82,0.1)" : "rgba(192,57,43,0.07)", border: `1.5px solid ${taxNet >= 0 ? "var(--green3)" : "var(--danger2)"}`, borderRadius: "var(--radius)", padding: "12px 14px" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "6px", lineHeight: 1.3 }}>Net (Income − Purchases − Expenses)</div>
              <div className="hl-sales-summary-value" style={{ fontFamily: "'Playfair Display'", fontWeight: 700, color: taxNet >= 0 ? "var(--green)" : "var(--danger2)" }}>{formatCompactDollar(taxNet)}</div>
            </div>
          </div>
        </Card>
      )}

      {ledgerTab === "sales" && (
      <Card style={{ padding: "0", marginBottom: "24px", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--cream2)", fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px" }}>Individual Sales</div>
        {editingSaleAnimalId && (() => {
          const animal = (animals || []).find(a => a.id === editingSaleAnimalId);
          return animal ? (
            <div style={{ padding: "20px", background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
              <div style={{ fontFamily: "'Playfair Display'", fontSize: "16px", fontWeight: 600, marginBottom: "14px" }}>Edit sale — {getAnimalName(animal)}{animal.tag ? ` #${animal.tag}` : ""}</div>
              <div className="hl-form-grid-3" style={{ marginBottom: "12px" }}>
                <DateInputWithValidation label="Sale date" value={saleEditForm.dateSold} onValueChange={v => setSaleEditForm(p => ({ ...p, dateSold: v }))} />
                <Input label="Sale price ($)" type="number" min="0" step="0.01" value={saleEditForm.pricePerHead} onChange={e => setSaleEditForm(p => ({ ...p, pricePerHead: e.target.value }))} placeholder="e.g. 1250.00" />
                <Input label="Buyer name" value={saleEditForm.buyerName} onChange={e => setSaleEditForm(p => ({ ...p, buyerName: e.target.value }))} placeholder="e.g. Smith Livestock" />
                <Input label="Buyer contact" value={saleEditForm.buyerContact} onChange={e => setSaleEditForm(p => ({ ...p, buyerContact: e.target.value }))} placeholder="Phone or email" />
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", marginBottom: "4px" }}>Sale type</label>
                  <select value={saleEditForm.saleType} onChange={e => setSaleEditForm(p => ({ ...p, saleType: e.target.value }))} style={{ width: "100%", padding: "10px 12px", borderRadius: "var(--radius)", border: "1px solid var(--cream2)", fontSize: "14px" }}>
                    <option value="">— Select —</option>
                    <option value="Private">Private</option>
                    <option value="Auction">Auction</option>
                    <option value="Sale barn">Sale barn</option>
                  </select>
                </div>
                <Input label="Weight at sale (lbs)" type="number" min="0" step="0.1" value={saleEditForm.weightAtSale} onChange={e => setSaleEditForm(p => ({ ...p, weightAtSale: e.target.value }))} placeholder="Optional" />
                <Input label="Sale location" value={saleEditForm.saleLocation} onChange={e => setSaleEditForm(p => ({ ...p, saleLocation: e.target.value }))} placeholder="e.g. Sale barn name" style={{ gridColumn: "1 / -1" }} />
              </div>
              <Textarea label="Notes" value={saleEditForm.notes} onChange={e => setSaleEditForm(p => ({ ...p, notes: e.target.value }))} rows={2} style={{ marginBottom: "12px" }} />
              <div style={{ display: "flex", gap: "10px" }}>
                <Btn size="sm" onClick={saveSaleEdit}>Save</Btn>
                <Btn size="sm" variant="ghost" onClick={closeSaleEdit}>Cancel</Btn>
              </div>
            </div>
          ) : null;
        })()}
        {displaySoldAnimals.length === 0 ? (
          <div style={{ padding: "24px", color: "var(--muted)", fontSize: "14px" }}>{filterActive ? "No sales match the current filters." : "No sold animals recorded yet."}</div>
        ) : (
          <>
            {/* ── Desktop table (hidden on mobile via CSS) ── */}
            <div className="hl-sales-desktop-table">
              <table className="hl-sales-individual-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", tableLayout: "fixed" }}>
                <thead>
                  <tr style={{ background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
                    <th className="hl-sales-col-name" style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Name / Tag</th>
                    <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Species</th>
                    <th className="hl-sales-col-date" style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Sale date</th>
                    <th className="hl-sales-col-price" style={{ textAlign: "right", padding: "10px 12px", fontWeight: 600 }}>Sale price</th>
                  </tr>
                </thead>
                <tbody>
                  {displaySoldAnimals.map(a => {
                    const salePrice = Number(a.sale?.pricePerHead) || 0;
                    const isExpanded = expandedSaleId === a.id;
                    const rowBg = isExpanded ? "rgba(201,149,42,0.06)" : "transparent";
                    return (
                      <>
                        <tr
                          key={a.id}
                          onClick={() => setExpandedSaleId(isExpanded ? null : a.id)}
                          style={{
                            borderBottom: isExpanded ? "none" : "1px solid var(--cream2)",
                            background: rowBg,
                            cursor: "pointer",
                            userSelect: "none",
                          }}
                        >
                          <td className="hl-sales-col-name" style={{ padding: "11px 12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: rowBg }}>{getAnimalName(a)}{a.tag ? ` #${a.tag}` : ""}</td>
                          <td style={{ padding: "11px 12px", color: "var(--muted)", background: rowBg }}>{a.species || "—"}</td>
                          <td className="hl-sales-col-date" style={{ padding: "11px 12px", whiteSpace: "nowrap", background: rowBg }}>{a.sale?.dateSold ? fmt(a.sale.dateSold) : "—"}</td>
                          <td className="hl-sales-col-price" style={{ padding: "11px 12px", textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", background: rowBg }}>
                            ${salePrice.toLocaleString("en-US", { minimumFractionDigits: salePrice % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}{" "}
                            <span style={{ color: "var(--muted)", fontSize: "11px", fontWeight: 400 }}>{isExpanded ? "▲" : "▼"}</span>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr key={`${a.id}-detail`} style={{ borderBottom: "1px solid var(--cream2)", background: "rgba(201,149,42,0.06)" }}>
                            <td colSpan={4} style={{ padding: "0 12px 14px" }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", fontSize: "13px", color: "var(--ink2)", marginBottom: setAnimals ? "12px" : "0" }}>
                                <div><span style={{ color: "var(--muted)", fontWeight: 600 }}>Buyer: </span>{a.sale?.buyerName || "—"}{a.sale?.buyerContact ? ` · ${a.sale.buyerContact}` : ""}</div>
                                <div><span style={{ color: "var(--muted)", fontWeight: 600 }}>Location: </span>{a.sale?.saleLocation || "—"}</div>
                                {a.sale?.notes && <div style={{ width: "100%" }}><span style={{ color: "var(--muted)", fontWeight: 600 }}>Notes: </span>{a.sale.notes}</div>}
                              </div>
                              {setAnimals && (
                                <div style={{ display: "flex", gap: "8px" }}>
                                  <Btn size="sm" variant="secondary" onClick={e => { e.stopPropagation(); openSaleEdit(a); setExpandedSaleId(null); }}>Edit</Btn>
                                  <Btn size="sm" variant="secondary" onClick={e => { e.stopPropagation(); setBosModal({ sale: a, saleType: "individual" }); }}>Bill of Sale</Btn>
                                  <Btn size="sm" variant="danger" onClick={e => { e.stopPropagation(); deleteSaleRecord(a.id); }}>Delete</Btn>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ── Mobile card rows (hidden on desktop via CSS) ── */}
            <div className="hl-sales-mobile-rows">
              {displaySoldAnimals.map(a => {
                const salePrice = Number(a.sale?.pricePerHead) || 0;
                const isExpanded = expandedSaleId === a.id;
                return (
                  <div key={a.id}>
                    <div
                      className="hl-sales-mobile-row"
                      onClick={() => setExpandedSaleId(isExpanded ? null : a.id)}
                      style={{ background: isExpanded ? "rgba(201,149,42,0.06)" : "transparent", borderBottom: isExpanded ? "none" : "1px solid var(--cream2)" }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="hl-sales-mobile-row-name">{getAnimalName(a)}{a.tag ? ` #${a.tag}` : ""}</div>
                        <div className="hl-sales-mobile-row-date">{a.sale?.dateSold ? fmt(a.sale.dateSold) : "—"}</div>
                      </div>
                      <div className="hl-sales-mobile-row-price">
                        ${salePrice.toLocaleString("en-US", { minimumFractionDigits: salePrice % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}{" "}
                        <span style={{ color: "var(--muted)", fontSize: "11px", fontWeight: 400 }}>{isExpanded ? "▲" : "▼"}</span>
                      </div>
                    </div>
                    {isExpanded && (
                      <div className="hl-sales-mobile-row-detail">
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", fontSize: "13px", color: "var(--ink2)", marginBottom: setAnimals ? "12px" : "4px", paddingTop: "10px" }}>
                          <div><span style={{ color: "var(--muted)", fontWeight: 600 }}>Buyer: </span>{a.sale?.buyerName || "—"}{a.sale?.buyerContact ? ` · ${a.sale.buyerContact}` : ""}</div>
                          <div><span style={{ color: "var(--muted)", fontWeight: 600 }}>Location: </span>{a.sale?.saleLocation || "—"}</div>
                          {a.sale?.notes && <div style={{ width: "100%" }}><span style={{ color: "var(--muted)", fontWeight: 600 }}>Notes: </span>{a.sale.notes}</div>}
                        </div>
                        {setAnimals && (
                          <div style={{ display: "flex", gap: "8px" }}>
                            <Btn size="sm" variant="secondary" onClick={e => { e.stopPropagation(); openSaleEdit(a); setExpandedSaleId(null); }}>Edit</Btn>
                            <Btn size="sm" variant="secondary" onClick={e => { e.stopPropagation(); setBosModal({ sale: a, saleType: "individual" }); }}>Bill of Sale</Btn>
                            <Btn size="sm" variant="danger" onClick={e => { e.stopPropagation(); deleteSaleRecord(a.id); }}>Delete</Btn>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>
      )}

      {ledgerTab === "load-sales" && (
      <Card style={{ padding: "0", marginBottom: "24px", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--cream2)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px" }}>Group / Load Sales</span>
          <Btn size="sm" onClick={() => setShowLoadForm(true)}>+ Log sale barn load</Btn>
        </div>
        {showLoadForm && (
          <div style={{ padding: "20px", background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
            <div style={{ fontFamily: "'Playfair Display'", fontSize: "16px", fontWeight: 600, marginBottom: "14px" }}>Log sale barn load</div>
            <div className="hl-form-grid-3" style={{ marginBottom: "12px" }}>
              <DateInputWithValidation label="Date" value={loadForm.date} onValueChange={v => setLoadForm(p => ({ ...p, date: v }))} />
              <Input label="Number of head" type="number" min="1" value={loadForm.headCount} onChange={e => setLoadForm(p => ({ ...p, headCount: e.target.value }))} placeholder="e.g. 12" />
              <Select label="Species" value={loadForm.species} onChange={e => setLoadForm(p => ({ ...p, species: e.target.value }))}>
                {Object.keys(SPECIES).map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
              <Input label="Average weight (lbs)" type="number" min="0" step="0.1" value={loadForm.averageWeight} onChange={e => setLoadForm(p => ({ ...p, averageWeight: e.target.value }))} placeholder="Optional" />
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", marginBottom: "4px" }}>Pricing</label>
                <select value={loadForm.priceType} onChange={e => setLoadForm(p => ({ ...p, priceType: e.target.value }))} style={{ width: "100%", padding: "10px 12px", borderRadius: "var(--radius)", border: "1px solid var(--cream2)", fontSize: "14px" }}>
                  <option value="perHead">Price per head</option>
                  <option value="perLb">Price per lb</option>
                </select>
              </div>
              <Input label={loadForm.priceType === "perHead" ? "Price per head ($)" : "Price per lb ($)"} type="number" min="0" step="0.01" value={loadForm.priceValue} onChange={e => setLoadForm(p => ({ ...p, priceValue: e.target.value }))} placeholder="e.g. 1.25" />
              <Input label="Total sale amount ($) — optional" type="number" min="0" step="0.01" value={loadForm.totalAmount} onChange={e => setLoadForm(p => ({ ...p, totalAmount: e.target.value }))} placeholder="Override calculated total" />
              <Input label="Buyer / sale barn name" value={loadForm.buyerName} onChange={e => setLoadForm(p => ({ ...p, buyerName: e.target.value }))} placeholder="e.g. Smith Sale Barn" style={{ gridColumn: "1 / -1" }} />
            </div>
            <Textarea label="Notes" value={loadForm.notes} onChange={e => setLoadForm(p => ({ ...p, notes: e.target.value }))} rows={2} style={{ marginBottom: "12px" }} />
            {(() => {
              const loadFormAnimals = (animals || []).filter(a => {
                const isSold = a.sale && a.sale.dateSold;
                if (isSold || a.deceased || a.butchered || a.transfer) return false;
                if (loadForm.species && a.species !== loadForm.species) return false;
                return true;
              });
              if (loadFormAnimals.length === 0) return null;
              return (
                <div style={{ marginBottom: "12px" }}>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "6px" }}>
                    Animals included ({selectedLoadAnimalIds.length} selected — optional)
                  </label>
                  <div style={{ maxHeight: "160px", overflowY: "auto", border: "1.5px solid var(--cream3)", borderRadius: "var(--radius)", padding: "8px 10px", background: "#fff", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {loadFormAnimals.map(a => (
                      <label key={a.id} style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "14px", padding: "2px 0" }}>
                        <input
                          type="checkbox"
                          checked={selectedLoadAnimalIds.includes(a.id)}
                          onChange={e => setSelectedLoadAnimalIds(prev =>
                            e.target.checked ? [...prev, a.id] : prev.filter(id => id !== a.id)
                          )}
                        />
                        {getAnimalName(a)}{a.tag ? ` #${a.tag}` : ""}
                      </label>
                    ))}
                  </div>
                </div>
              );
            })()}
            <div style={{ display: "flex", gap: "10px" }}>
              <Btn size="sm" onClick={saveLoadSale} disabled={!loadForm.date || !loadForm.headCount || parseInt(loadForm.headCount, 10) < 1}>Save load sale</Btn>
              <Btn size="sm" variant="ghost" onClick={() => { setShowLoadForm(false); setSelectedLoadAnimalIds([]); setLoadForm({ date: todayLocalISODate(), headCount: "", species: "Cattle", averageWeight: "", priceType: "perHead", priceValue: "", totalAmount: "", buyerName: "", notes: "" }); }}>Cancel</Btn>
            </div>
          </div>
        )}
        {displayGroupLoadSales.length === 0 ? (
          <div style={{ padding: "24px", color: "var(--muted)", fontSize: "14px" }}>{filterActive ? "No load sales match the current filters." : "No load sales recorded yet. Use the button above to log a sale barn load."}</div>
        ) : (
          <div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", tableLayout: "fixed" }}>
              <thead>
                <tr style={{ background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
                  <th className="hl-hide-mobile" style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600, whiteSpace: "nowrap" }}>Date</th>
                  <th style={{ width: "14%", textAlign: "left", padding: "10px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>Head</th>
                  <th className="hl-hide-mobile" style={{ textAlign: "left", padding: "10px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>Species</th>
                  <th style={{ width: "22%", textAlign: "right", padding: "10px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>Total</th>
                  <th style={{ textAlign: "left", padding: "10px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>Buyer</th>
                  <th style={{ width: "90px", padding: "10px 4px" }} />
                </tr>
              </thead>
              <tbody>
                {[...displayGroupLoadSales].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map(l => {
                  const isExpanded = expandedLoadSaleId === l.id;
                  const linkedAnimals = (l.animalIds || []).map(id => (animals || []).find(a => a.id === id)).filter(Boolean);
                  const rowBg = isExpanded ? "rgba(201,149,42,0.06)" : "transparent";
                  return (
                    <>
                      <tr
                        key={l.id}
                        onClick={() => setExpandedLoadSaleId(isExpanded ? null : l.id)}
                        style={{ borderBottom: isExpanded ? "none" : "1px solid var(--cream2)", background: rowBg, cursor: "pointer", userSelect: "none" }}
                      >
                        <td className="hl-hide-mobile" style={{ padding: "10px 12px", whiteSpace: "nowrap", background: rowBg }}>{l.date ? fmt(l.date) : "—"}</td>
                        <td style={{ padding: "10px 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: rowBg }}>{l.headCount ?? "—"}</td>
                        <td className="hl-hide-mobile" style={{ padding: "10px 8px", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: rowBg }}>{l.species || "—"}</td>
                        <td style={{ padding: "10px 8px", textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", background: rowBg }}>
                          ${(Number(l.totalAmount) || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}{" "}
                          <span style={{ color: "var(--muted)", fontSize: "11px", fontWeight: 400 }}>{isExpanded ? "▲" : "▼"}</span>
                        </td>
                        <td style={{ padding: "10px 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: rowBg }}>{l.buyerName || "—"}</td>
                        <td style={{ padding: "4px 4px", whiteSpace: "nowrap", textAlign: "right", background: rowBg }}>
                          <button type="button" onClick={e => { e.stopPropagation(); setBosModal({ sale: l, saleType: "load" }); }} style={{ background: "transparent", border: "1.5px solid var(--green)", color: "var(--green)", borderRadius: "var(--radius)", padding: "6px 10px", fontSize: "12px", fontWeight: 600, minHeight: "36px", cursor: "pointer", touchAction: "manipulation", marginRight: "4px" }}>BOS</button>
                          <button type="button" onClick={e => { e.stopPropagation(); removeLoadSale(l.id); }} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: "18px", display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: "36px", minWidth: "28px", padding: "0", touchAction: "manipulation" }} aria-label="Remove">×</button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${l.id}-detail`} style={{ borderBottom: "1px solid var(--cream2)", background: "rgba(201,149,42,0.06)" }}>
                          <td colSpan={6} style={{ padding: "0 12px 14px" }}>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "13px", color: "var(--ink2)", paddingTop: "10px", overflowWrap: "break-word", wordBreak: "break-word", minWidth: 0 }}>
                              {l.priceType && l.priceValue != null && (
                                <div>
                                  <span style={{ color: "var(--muted)", fontWeight: 600 }}>Price: </span>
                                  ${l.priceValue}/{l.priceType === "perLb" ? "lb" : "head"}
                                  {l.averageWeight != null && l.priceType === "perLb" && ` · avg ${l.averageWeight} lbs/head`}
                                </div>
                              )}
                              {l.averageWeight != null && l.priceType !== "perLb" && (
                                <div><span style={{ color: "var(--muted)", fontWeight: 600 }}>Avg weight: </span>{l.averageWeight} lbs</div>
                              )}
                              {l.notes && (
                                <div style={{ width: "100%" }}><span style={{ color: "var(--muted)", fontWeight: 600 }}>Notes: </span>{l.notes}</div>
                              )}
                              <div style={{ width: "100%" }}>
                                <span style={{ color: "var(--muted)", fontWeight: 600 }}>Animals: </span>
                                {linkedAnimals.length === 0
                                  ? <span style={{ color: "var(--muted)" }}>No individual animals linked</span>
                                  : linkedAnimals.map(a => `${getAnimalName(a)}${a.tag ? ` #${a.tag}` : ""}`).join(", ")
                                }
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {ledgerTab === "sales" && (
      <Card style={{ padding: "0", marginBottom: "24px", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--cream2)", fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px" }}>Flat Sales</div>
        {displayFlatSales.length === 0 ? (
          <div style={{ padding: "24px", color: "var(--muted)", fontSize: "14px" }}>{filterActive ? "No flat sales match the current filters." : "No flat sales recorded yet. Use the \u201c+ Flat Sale\u201d button to record one."}</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
                  <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Date</th>
                  <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Species</th>
                  <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Head</th>
                  <th style={{ textAlign: "right", padding: "10px 12px", fontWeight: 600 }}>Total</th>
                  <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Buyer</th>
                  <th style={{ width: "40px" }} />
                </tr>
              </thead>
              <tbody>
                {[...displayFlatSales].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map(l => (
                  <tr key={l.id} style={{ borderBottom: "1px solid var(--cream2)" }}>
                    <td style={{ padding: "10px 12px" }}>{l.date ? fmt(l.date) : "—"}</td>
                    <td style={{ padding: "10px 12px", color: "var(--muted)" }}>{l.species || "—"}</td>
                    <td style={{ padding: "10px 12px" }}>{l.headCount ?? "—"}</td>
                    <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 600 }}>${(Number(l.totalAmount) || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
                    <td style={{ padding: "10px 12px" }}>{l.buyerName || "—"}</td>
                    <td style={{ padding: "8px", whiteSpace: "nowrap" }}>
                      <button type="button" onClick={() => {
                        setEditingFlatSaleId(l.id);
                        setFlatSaleForm({
                          date: l.date || todayLocalISODate(),
                          species: l.species || "Cattle",
                          headCount: l.headCount != null ? String(l.headCount) : "",
                          totalAmount: l.totalAmount != null ? String(l.totalAmount) : "",
                          buyerName: l.buyerName || "",
                          notes: l.notes || "",
                        });
                        setShowFlatSaleModal(true);
                      }} style={{ background: "none", border: "none", color: "var(--green)", cursor: "pointer", fontSize: "12px", fontWeight: 600, marginRight: "6px" }}>Edit</button>
                      <button type="button" onClick={() => removeLoadSale(l.id)} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: "18px", lineHeight: 1 }} aria-label="Remove">×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {ledgerTab === "purchases" && (
      <Card style={{ padding: "0", marginBottom: "24px", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--cream2)", fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px" }}>Animal Purchases</div>
        {displayPurchases.length === 0 ? (
          <div style={{ padding: "24px", color: "var(--muted)", fontSize: "14px" }}>
            {filterYear ? `No purchased animals recorded for ${filterYear}.` : "No purchased animals recorded yet."}
          </div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead>
                  <tr style={{ background: "var(--cream)", borderBottom: "1px solid var(--cream2)" }}>
                    <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Name</th>
                    <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600 }}>Species</th>
                    <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600, whiteSpace: "nowrap" }}>Date Purchased</th>
                    <th style={{ textAlign: "right", padding: "10px 12px", fontWeight: 600 }}>Amount</th>
                    <th style={{ textAlign: "left", padding: "10px 12px", fontWeight: 600, whiteSpace: "nowrap" }}>Purchased From</th>
                  </tr>
                </thead>
                <tbody>
                  {displayPurchases.map(a => (
                    <tr key={a.id} style={{ borderBottom: "1px solid var(--cream2)" }}>
                      <td style={{ padding: "10px 12px" }}>{getAnimalName(a)}{a.tag ? ` #${a.tag}` : ""}</td>
                      <td style={{ padding: "10px 12px", color: "var(--muted)" }}>{a.species || "—"}</td>
                      <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{a.purchaseDate ? fmt(a.purchaseDate) : "—"}</td>
                      <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 600 }}>${(Number(a.purchasePrice) || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
                      <td style={{ padding: "10px 12px" }}>{a.purchasedFrom || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ padding: "12px 20px", borderTop: "1px solid var(--cream2)", display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "10px", fontSize: "14px" }}>
              <span style={{ color: "var(--muted)" }}>Total Purchases:</span>
              <span style={{ fontWeight: 700, color: "var(--ink)", fontFamily: "'Playfair Display'" }}>${displayPurchasesTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
            </div>
          </>
        )}
      </Card>
      )}

      {/* Bill of Sale Modal */}
      {bosModal && (
        <BillOfSaleModal
          isOpen={!!bosModal}
          onClose={() => setBosModal(null)}
          sale={bosModal.sale}
          saleType={bosModal.saleType}
          animals={animals || []}
          contacts={contacts || []}
          settings={settings}
          supabase={supabase}
          userId={userId}
        />
      )}

      {ledgerTab === "summary" && (
      <Card style={{ padding: "24px", marginBottom: "24px", borderLeft: "4px solid var(--brass)" }}>
        <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px", marginBottom: "14px" }}>Annual Summary ({year})</div>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "18px" }}>
          <label style={{ fontSize: "14px", color: "var(--ink2)" }}>Year</label>
          <select value={year} onChange={e => handleTaxYearChange(e.target.value)} style={{ padding: "8px 12px", borderRadius: "var(--radius)", border: "1px solid var(--cream2)", fontSize: "14px", background: "#fff" }} aria-label="Annual summary year">
            {taxYearOptions.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <Btn size="sm" variant="secondary" onClick={exportAnnualSummaryCSV}>Export Summary</Btn>
        </div>
        <div className="hl-sales-summary-tiles" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "16px", marginBottom: "20px" }}>
          {[
            { label: "Total revenue (animal sales)", value: totalSalesRevenueYTD, color: "var(--green)" },
            { label: "Total purchases (animals)", value: purchasesYTD, color: "var(--ink2)" },
            { label: "Total expenses", value: expensesYTD, color: "var(--ink2)" },
          ].map(({ label, value, color }) => (
              <div key={label} className="hl-sales-summary-tile">
                <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "6px", lineHeight: 1.3 }}>{label}</div>
                <div className="hl-sales-summary-value" style={{ fontFamily: "'Playfair Display'", fontWeight: 700, color }}>{formatCompactDollar(value)}</div>
              </div>
            ))}
        </div>
        <div style={{ paddingTop: "16px", borderTop: "1px solid var(--cream2)" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "6px" }}>Net profit (loss) for {year}</div>
          <div className="hl-sales-summary-value hl-sales-summary-net" style={{ fontFamily: "'Playfair Display'", fontWeight: 700, color: netProfitLossYTD >= 0 ? "var(--green)" : "var(--danger2)" }}>
            {formatCompactDollar(netProfitLossYTD)}
          </div>
          <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>Sales − Purchases − Expenses</div>
        </div>
      </Card>
      )}
    </div>
  );
}
