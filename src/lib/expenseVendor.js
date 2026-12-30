/** Resolve an expense vendor/payee from current and legacy field names. */
export function expenseVendorPayee(expense) {
  if (!expense || typeof expense !== "object") return "";
  const raw = expense.vendorPayee ?? expense.vendor_payee ?? expense.vendor ?? expense.payee ?? "";
  return String(raw).trim();
}

/**
 * Fill empty expense vendors from leftover user_data.expenses JSON.
 * Table/app values win when they are already present.
 */
export function mergeLegacyExpenseVendors(expenses, legacyExpenses) {
  const byId = new Map();
  for (const row of legacyExpenses || []) {
    if (row?.id == null || row.id === "") continue;
    const vendor = expenseVendorPayee(row);
    if (vendor) byId.set(String(row.id), vendor);
  }
  return (expenses || []).map((expense) => {
    if (expenseVendorPayee(expense)) return expense;
    const vendor = byId.get(String(expense?.id ?? ""));
    return vendor ? { ...expense, vendorPayee: vendor } : expense;
  });
}
