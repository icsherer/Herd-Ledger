/** Production web origin. Native Capacitor shells must use this, not localhost. */
export const APP_WEB_ORIGIN = "https://app.herdledger.app";

const STORAGE_KEY = "herd_ledger_password_recovery";

let pending = false;
const listeners = new Set();

function canUseDom() {
  return typeof window !== "undefined";
}

function readStoredFlag() {
  try {
    return canUseDom() && window.sessionStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredFlag(value) {
  try {
    if (!canUseDom()) return;
    if (value) window.sessionStorage.setItem(STORAGE_KEY, "1");
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private-mode or blocked storage should not break password reset.
  }
}

function notify(next) {
  listeners.forEach((listener) => listener(next));
}

/**
 * Redirect target for resetPasswordForEmail.
 * Web uses the current origin so local Vite and production both return to the app.
 * Native uses the public web origin because email links open in the system browser.
 */
export function getPasswordResetRedirectTo({
  native = false,
  origin = canUseDom() ? window.location.origin : "",
} = {}) {
  if (native) return APP_WEB_ORIGIN;
  if (typeof origin === "string" && /^https?:\/\//.test(origin)) return origin;
  return APP_WEB_ORIGIN;
}

/** True when a Supabase recovery redirect is present on the URL (hash or query). */
export function urlIndicatesPasswordRecovery(href) {
  if (!href || typeof href !== "string") return false;
  try {
    const url = new URL(href, APP_WEB_ORIGIN);
    const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
    const hashParams = new URLSearchParams(hash);
    return hashParams.get("type") === "recovery" || url.searchParams.get("type") === "recovery";
  } catch {
    return false;
  }
}

export function isPasswordRecoveryPending() {
  return pending || readStoredFlag();
}

export function markPasswordRecovery() {
  pending = true;
  writeStoredFlag(true);
  notify(true);
}

export function clearPasswordRecovery() {
  pending = false;
  writeStoredFlag(false);
  notify(false);
}

export function subscribePasswordRecovery(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Capture recovery intent from the landing URL before supabase-js consumes the hash
 * and signs the user in. Safe to call more than once.
 */
export function capturePasswordRecoveryFromUrl(href = canUseDom() ? window.location.href : "") {
  if (urlIndicatesPasswordRecovery(href)) markPasswordRecovery();
  return isPasswordRecoveryPending();
}

/** Re-check the URL if a recovery hash is applied after the app is already open. */
export function listenForPasswordRecoveryUrl() {
  if (!canUseDom()) return () => {};
  const onUrlChange = () => capturePasswordRecoveryFromUrl();
  window.addEventListener("hashchange", onUrlChange);
  window.addEventListener("popstate", onUrlChange);
  return () => {
    window.removeEventListener("hashchange", onUrlChange);
    window.removeEventListener("popstate", onUrlChange);
  };
}
