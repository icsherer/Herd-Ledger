import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activePregnancyForAnimal, findGestationConflict } from "./breedingSave.js";

const existing = {
  id: "g1",
  animalId: "cow-1",
  status: "Active",
  breedingDate: "2026-05-01",
  dueDate: "2027-02-08",
};

describe("breeding save guards", () => {
  it("finds the unique_gestation collision on animal, breeding date, and due date", () => {
    const hit = findGestationConflict([existing], {
      animalId: "cow-1",
      breedingDate: "2026-05-01",
      dueDate: "2027-02-08",
    });
    assert.equal(hit.id, "g1");
  });

  it("treats the same breeding date as a duplicate even when the stored due date differs", () => {
    const hit = findGestationConflict([existing], {
      animalId: "cow-1",
      breedingDate: "2026-05-01",
    });
    assert.equal(hit.id, "g1");
  });

  it("does not treat a later breeding date as the same unique row", () => {
    const hit = findGestationConflict([existing], {
      animalId: "cow-1",
      breedingDate: "2026-06-01",
      dueDate: "2027-03-11",
    });
    assert.equal(hit, null);
  });

  it("reports an active pregnancy that a new breeding would supersede", () => {
    assert.equal(activePregnancyForAnimal([existing], "cow-1").id, "g1");
    assert.equal(activePregnancyForAnimal([{ ...existing, status: "Delivered" }], "cow-1"), null);
  });
});
