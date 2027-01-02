export const FLAT_SALE_PRICE_TYPE = "flat";

export function isFlatSale(sale) {
  if (sale?.type === "flat" || sale?.priceType === FLAT_SALE_PRICE_TYPE) return true;
  // Flat sales saved before price_type was stored have no price, weight, or linked animals.
  const animalIds = sale?.animalIds || [];
  return !sale?.priceType && sale?.priceValue == null && sale?.averageWeight == null && animalIds.length === 0 && sale?.headCount != null;
}

export function flatSaleAmountError(totalAmount) {
  if (totalAmount == null || totalAmount === "") return "";
  const amount = Number(totalAmount);
  if (!Number.isFinite(amount)) return "Enter a valid sale amount.";
  if (amount < 0) return "Sale amount cannot be negative.";
  return "";
}

export function haySalesIncome(haySales, year) {
  const yearStr = year ? String(year) : null;
  return (haySales || [])
    .filter(sale => !yearStr || String(sale.saleDate || "").startsWith(yearStr))
    .reduce((sum, sale) => sum + (Number(sale.totalAmount) || 0), 0);
}
