export const ANIMAL_HISTORY_RETENTION_DAYS = 90;

export function animalHistoryKey(animal) {
  if (!animal || typeof animal !== "object") return "";
  return JSON.stringify(animal, Object.keys(animal).sort());
}

export function animalsNeedingHistorySnapshot(previousAnimals, nextAnimals) {
  const previous = new Map((previousAnimals || []).map(animal => [animal.id, animalHistoryKey(animal)]));
  return (nextAnimals || []).filter(animal => previous.get(animal.id) !== animalHistoryKey(animal));
}
