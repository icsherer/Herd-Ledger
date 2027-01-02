export const SAVE_DEBOUNCE_MS = 400;
export const SAVE_RETRY_DELAYS_MS = [500, 1500, 4000];

export function saveStatusLabel(status) {
  if (status === "unsaved") return "Unsaved changes";
  if (status === "saving") return "Saving...";
  if (status === "saved") return "✓ Saved";
  if (status === "error") return "⚠ Save failed — check connection";
  return "";
}

export function shouldWarnBeforeUnload(status) {
  return status === "unsaved" || status === "saving" || status === "error";
}

export async function runSaveWithRetry(save, { delays = SAVE_RETRY_DELAYS_MS, wait = defaultWait } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      await save();
      return;
    } catch (error) {
      lastError = error;
      if (attempt === delays.length) break;
      await wait(delays[attempt]);
    }
  }
  throw lastError;
}

function defaultWait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
