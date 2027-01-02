import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fertilitySummaryForDam, weightSpanDays } from "./helpers.js";

describe("ADG and fertility summary", () => {
  it("skips ADG when two weights share the same day", () => {
    assert.equal(weightSpanDays([
      { date: "2027-01-02", weight: 800 },
      { date: "2027-01-02", weight: 810 },
    ]), 0);
    assert.equal(weightSpanDays([
      { date: "2027-01-01", weight: 800 },
      { date: "2027-01-03", weight: 810 },
    ]), 2);
  });

  it("counts linked offspring and pregnancies the profile already lists", () => {
    const summary = fertilitySummaryForDam("rosie", {
      offspring: {},
      animals: [{ id: "calf", damId: "rosie", motherId: "rosie", dob: "2026-01-02" }],
      gestations: [{ id: "g1", animalId: "rosie", status: "Active" }],
    });
    assert.equal(summary.offspringCount, 1);
    assert.equal(summary.liveBirths, 1);
    assert.equal(summary.totalPregnancies, 1);
  });
});
