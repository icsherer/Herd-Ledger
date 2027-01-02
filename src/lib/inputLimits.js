export const MAX_BALES = 100000;
export const MAX_MONEY = 10000000;

export function baleQuantityError(quantity, label = "Bales") {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return `${label} must be greater than zero.`;
  if (qty > MAX_BALES) return `${label} cannot be more than ${MAX_BALES.toLocaleString("en-US")}.`;
  return "";
}

export function moneyAmountError(amount, { allowZero = false } = {}) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return "Enter a valid amount.";
  if (allowZero ? value < 0 : value <= 0) return allowZero ? "Amount cannot be negative." : "Amount must be greater than zero.";
  if (value > MAX_MONEY) return `Amount cannot be more than $${MAX_MONEY.toLocaleString("en-US")}.`;
  return "";
}
