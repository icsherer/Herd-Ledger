import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  compareBreedingRecency,
  currentBreedingGestations,
  getNextExpectedHeatDate,
  latestBreedingForAnimal,
} from "./helpers.js";

const older = {
  id: "g-old",
  animalId: "cow-1",
  breedingDate: "2026-01-10",
  dueDate: "2026-10-20",
  dueDateStart: "2026-10-10",
  dueDateEnd: "2026-10-30",
  status: "Active",
  createdAt: "2026-01-10T12:00:00Z",
};
const newer = {
  id: "g-new",
  animalId: "cow-1",
  breedingDate: "2026-03-01",
  dueDate: "2026-12-09",
  dueDateStart: "2026-11-29",
  dueDateEnd: "2026-12-19",
  status: "Active",
  createdAt: "2026-03-01T12:00:00Z",
};
const otherCow = {
  id: "g-other",
  animalId: "cow-2",
  breedingDate: "2026-02-01",
  status: "Active",
  createdAt: "2026-02-01T12:00:00Z",
};

describe("latest breeding supersedes earlier records", () => {
  it("picks the later breeding date, then createdAt", () => {
    assert.equal(latestBreedingForAnimal([older, newer, otherCow], "cow-1").id, "g-new");
    const sameDayEarlier = { ...newer, id: "g-same-a", createdAt: "2026-03-01T08:00:00Z" };
    const sameDayLater = { ...newer, id: "g-same-b", createdAt: "2026-03-01T18:00:00Z" };
    assert.ok(compareBreedingRecency(sameDayLater, sameDayEarlier) > 0);
    assert.equal(latestBreedingForAnimal([sameDayEarlier, sameDayLater], "cow-1").id, "g-same-b");
  });

  it("keeps one current breeding per cow and drops a cycle closed by a later calving", () => {
    const current = currentBreedingGestations([older, newer, otherCow]);
    assert.deepEqual(current.map(g => g.id).sort(), ["g-new", "g-other"]);

    const calved = { ...newer, status: "Delivered", deliveredAt: "2026-12-12" };
    const afterCalving = currentBreedingGestations([older, calved, otherCow]);
    assert.deepEqual(afterCalving.map(g => g.id), ["g-other"]);
  });

  it("ignores heats on or before the latest breeding when projecting the next heat", () => {
    const animal = {
      species: "Cattle",
      heatCycles: [
        { id: "h1", observedDate: "2026-02-10" },
        { id: "h2", observedDate: "2026-03-20" },
      ],
    };
    assert.equal(getNextExpectedHeatDate({ species: "Cattle", heatCycles: [{ id: "h1", observedDate: "2026-02-10" }] }, "2026-03-01"), null);
    assert.ok(getNextExpectedHeatDate(animal, "2026-03-01"));
  });
});
