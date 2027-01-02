import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ANIMAL_HISTORY_RETENTION_DAYS, animalsNeedingHistorySnapshot } from "./animalHistory.js";

describe("animalsNeedingHistorySnapshot", () => {
  it("keeps the 90-day retention window used by cleanup", () => {
    assert.equal(ANIMAL_HISTORY_RETENTION_DAYS, 90);
  });

  it("skips animals whose saved fields did not change", () => {
    const previous = [{ id: "a1", name: "Daisy", tag: "12" }];
    const next = [{ tag: "12", name: "Daisy", id: "a1" }];
    assert.deepEqual(animalsNeedingHistorySnapshot(previous, next), []);
  });

  it("snapshots only the animal that changed", () => {
    const previous = [{ id: "a1", name: "Daisy" }, { id: "a2", name: "Belle" }];
    const next = [{ id: "a1", name: "Daisy" }, { id: "a2", name: "Bella" }];
    assert.deepEqual(animalsNeedingHistorySnapshot(previous, next).map(animal => animal.id), ["a2"]);
  });
});
