import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { animalNameError, birthDateError } from "./animalValidation.js";

describe("animal validation", () => {
  it("rejects blank names, whitespace names, and names over 100 characters", () => {
    assert.equal(animalNameError(""), "Enter a name.");
    assert.equal(animalNameError("   "), "Enter a name.");
    assert.equal(animalNameError("A".repeat(101)).includes("100"), true);
    assert.equal(animalNameError("Daisy"), "");
  });

  it("rejects a future birth date", () => {
    assert.equal(birthDateError("2099-01-01"), "Birth date cannot be in the future.");
    assert.equal(birthDateError(""), "");
  });
});
