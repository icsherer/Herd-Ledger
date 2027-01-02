export function maxUpdatedAt(rows) {
  let max = 0;
  for (const row of rows || []) {
    const time = row?.updated_at ? new Date(row.updated_at).getTime() : 0;
    if (Number.isFinite(time) && time > max) max = time;
  }
  return max;
}

export function animalRowsAreStale(newestUpdatedAt, lastSeenUpdatedAt) {
  if (!newestUpdatedAt) return false;
  const newest = new Date(newestUpdatedAt).getTime();
  if (!Number.isFinite(newest)) return false;
  const seen = Number(lastSeenUpdatedAt) || 0;
  return newest > seen;
}
