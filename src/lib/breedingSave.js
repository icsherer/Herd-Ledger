/** unique_gestation is UNIQUE (user_id, animal_id, breeding_date, due_date). */
export function findGestationConflict(gestations, { animalId, breedingDate, dueDate, ignoreId } = {}) {
  return (gestations || []).find(g =>
    g.animalId === animalId
    && g.id !== ignoreId
    && g.breedingDate === breedingDate
    && (g.dueDate || g.dueDateStart || null) === (dueDate || null)
  ) || null;
}

export function activePregnancyForAnimal(gestations, animalId) {
  return (gestations || []).find(g => g.animalId === animalId && g.status !== "Delivered") || null;
}
