import { birthDateWithinGestationWindow, currentBreedingGestations } from "./helpers.js";

function deliveredDay(gestation) {
  return String(gestation?.deliveredAt || "").slice(0, 10);
}

/** Current active pregnancy for this dam, or the delivered record that still has no linked calf. */
export function findGestationForCalf(gestations, animalId, dob) {
  const current = currentBreedingGestations(gestations).find(g => g.animalId === animalId);
  if (current) return current;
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

export function calfAnimalFromDelivery({ id, mother, name, tag, sex, dob, birthWeight }) {
  if (!mother || !id) return null;
  return {
    id,
    name: name || undefined,
    tag: tag || undefined,
    sex: sex || undefined,
    species: mother.species,
    dob: dob || undefined,
    breed: mother.breed || undefined,
    acquisitionType: "Home Raised",
    motherId: mother.id,
    motherName: mother.name || mother.tag || undefined,
    damId: mother.id,
    damName: mother.name || mother.tag || undefined,
    birthWeight: birthWeight != null && birthWeight !== "" ? Number(birthWeight) : undefined,
  };
}
