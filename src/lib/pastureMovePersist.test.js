import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getCanonicalPastureNames,
  leaveCurrentPasture,
  pastureMoveError,
  renamePastureKey,
  renamePastureOnAnimals,
  unassignAnimalsFromPasture,
} from "./helpers.js";

describe("pasture delete, rename, and move guards", () => {
  const duke = {
    id: "duke",
    movements: [
      { pastureName: "QA2 Pasture", dateMovedIn: "2026-12-30", movementId: "m1" },
    ],
  };

  it("clears the current pasture and keeps the movement record", () => {
    const left = leaveCurrentPasture(duke, "2027-01-02");
    assert.equal(left.movements.length, 2);
    assert.equal(left.movements[0].pastureName, "");
    assert.equal(left.movements[1].pastureName, "QA2 Pasture");
    assert.equal(left.movements[1].movementId, "m1");
  });

  it("unassigns animals when their pasture is deleted", () => {
    const [next] = unassignAnimalsFromPasture([duke], "QA2 Pasture", "2027-01-02");
    assert.equal(next.movements[0].pastureName, "");
    assert.equal(next.movements[1].pastureName, "QA2 Pasture");
  });

  it("renames pasture references on animals and feed logs", () => {
    const [next] = renamePastureOnAnimals([duke], "QA2 Pasture", "Calving Lot");
    assert.equal(next.movements[0].pastureName, "Calving Lot");
    assert.deepEqual(renamePastureKey({ "QA2 Pasture": [{ id: "f1" }] }, "QA2 Pasture", "Calving Lot"), {
      "Calving Lot": [{ id: "f1" }],
    });
  });

  it("blocks a move with no pasture or no date", () => {
    assert.equal(pastureMoveError("", "2027-01-02"), "Choose a pasture before saving the move.");
    assert.equal(pastureMoveError("Calving Lot", ""), "Choose a move date before saving the move.");
    assert.equal(pastureMoveError("Calving Lot", "2027-01-02"), "");
  });

  it("does not bring a deleted pasture back from movement history", () => {
    const [daisy] = unassignAnimalsFromPasture([duke], "QA2 Pasture", "2027-01-02");
    assert.deepEqual(getCanonicalPastureNames([daisy], ["Calving Lot", "North Pasture"]), ["Calving Lot", "North Pasture"]);
    assert.deepEqual(getCanonicalPastureNames([duke], ["Calving Lot"]), ["Calving Lot", "QA2 Pasture"]);
  });

  it("deletes an occupied pasture only after unassigning its animals", () => {
    const pastures = readFileSync(new URL("../components/Pastures.jsx", import.meta.url), "utf8");
    assert.match(pastures, /unassignAnimalsFromPasture\(prev, removed, todayLocalISODate\(\)\)/);
    assert.match(pastures, /Rename/);
  });
});
