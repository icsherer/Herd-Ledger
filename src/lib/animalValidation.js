import { sanitizeBirthDate, todayLocalISODate } from "./dateUtils.js";

export const ANIMAL_NAME_MAX = 100;

export function animalNameError(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return "Enter a name.";
  if (trimmed.length > ANIMAL_NAME_MAX) return `Name must be ${ANIMAL_NAME_MAX} characters or fewer.`;
  return "";
}

export function birthDateError(dob) {
  const raw = String(dob || "").trim();
  if (!raw) return "";
  if (!sanitizeBirthDate(raw)) {
    return raw > todayLocalISODate()
      ? "Birth date cannot be in the future."
      : "Enter a real birth date.";
  }
  return "";
}
