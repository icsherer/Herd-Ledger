/** Parse YYYY-MM-DD; returns normalized string or null if invalid calendar / year outside 1900–2100. */
export function parseISODateYMD(dateStr) {
  const t = String(dateStr || "").trim();
  if (!t) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (y < 1900 || y > 2100) return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return t;
}

export function isValidDate(dateStr) {
  if (dateStr == null || dateStr === "") return true;
  if (typeof dateStr !== "string") return false;
  const t = dateStr.trim();
  if (!t) return true;
  return parseISODateYMD(t) != null;
}

/** Returns trimmed valid YYYY-MM-DD, or "" if invalid. Empty input → "". */
export function sanitizeDate(dateStr) {
  if (typeof dateStr !== "string") return "";
  const t = dateStr.trim();
  if (!t) return "";
  return parseISODateYMD(t) || "";
}

/**
 * Value safe to put on <input type="date">.
 * Keep any yyyy-MM-dd string, including a year still being typed (0002-12-01).
 * Objects and other non-dates become "" so the control never receives "[object Object]".
 */
export function dateInputValue(value) {
  if (typeof value !== "string") return "";
  const t = value.trim();
  if (!t) return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
}

export function localISODateFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function todayLocalISODate() {
  return localISODateFromDate(new Date());
}

/** Local calendar date N days from today (YYYY-MM-DD). */
export function localISODatePlusDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** YYYY-MM-DD in local time from a date-only string or ISO timestamp. */
export function localISODateFromValue(value) {
  const t = String(value || "").trim();
  if (!t) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return t.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function sanitizeBirthDate(dateStr) {
  const s = sanitizeDate(dateStr);
  if (!s) return "";
  if (s > todayLocalISODate()) return "";
  return s;
}

/** Breeding / booster / task due: if year segment is two digits, expand to 20YY (e.g. 26 → 2026). */
export function fixBreedingDueTwoDigitYear(dateStr) {
  const t = String(dateStr || "").trim();
  const parts = t.split("-");
  if (parts.length !== 3) return t;
  const y = parts[0];
  if (y.length === 2 && /^\d{2}$/.test(y)) parts[0] = `20${y}`;
  return parts.join("-");
}

export const DATE_WARN_INVALID = "Invalid date — use a real calendar date (year 1900–2100).";
export const DATE_WARN_FUTURE_BIRTH = "Birth date cannot be in the future.";
