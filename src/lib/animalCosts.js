/** Guest sessions use the non-UUID id "guest", which the transactions table rejects. */
export function shouldQueryAnimalCosts(userId) {
  return Boolean(userId) && userId !== "guest";
}
