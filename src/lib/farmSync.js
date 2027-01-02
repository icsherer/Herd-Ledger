import { animalRowsAreStale, maxUpdatedAt } from "./animalSaveStale.js";

export const FARM_SYNC_CHANNEL = "herd-ledger-farm-sync";

export function farmRowsAreStale(newestUpdatedAt, lastSeenUpdatedAt) {
  return animalRowsAreStale(newestUpdatedAt, lastSeenUpdatedAt);
}

export function farmUpdatedAtFromLoad(result) {
  return Math.max(
    Number(result?.animalsUpdatedAt) || 0,
    Number(result?.farmUpdatedAt) || 0,
    maxUpdatedAt(result?.pastureRows),
    maxUpdatedAt(result?.notesRows),
    maxUpdatedAt(result?.gestationRows),
    maxUpdatedAt(result?.feedLogRows),
  );
}

export function newestFarmUpdatedAt(groups) {
  return maxUpdatedAt((groups || []).flat().filter(Boolean));
}
