import { birthDateWithinGestationWindow } from "./helpers.js";

function deliveredDay(gestation) {
  return String(gestation?.deliveredAt || "").slice(0, 10);
}

/** Active pregnancy for this birth, or the delivered record that still has no linked calf. */
export function findGestationForCalf(gestations, animalId, dob) {
  const rows = (gestations || []).filter(g => g.animalId === animalId);
  const active = rows.find(g => g.status !== "Delivered" && (!dob || birthDateWithinGestationWindow(dob, g)));
  if (active) return active;
  const openDelivery = rows.find(g => g.status === "Delivered" && !g.calf?.animalId && (!dob || !deliveredDay(g) || deliveredDay(g) === dob));
  return openDelivery || null;
}

export function gestationWithCalf(gestation, calf, deliveredAt) {
  return {
    ...gestation,
    status: "Delivered",
    deliveredAt: deliveredAt || gestation.deliveredAt,
    calf: { ...(gestation.calf || {}), ...calf },
  };
}

export function reopenGestationAfterDeliveryDelete(gestation) {
  return { ...gestation, status: "Active", deliveredAt: null, calf: undefined };
}
