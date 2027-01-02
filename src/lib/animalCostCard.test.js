import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shouldQueryAnimalCosts } from "./animalCosts.js";

describe("shouldQueryAnimalCosts", () => {
  it("does not query Supabase for a guest user id", () => {
    assert.equal(shouldQueryAnimalCosts("guest"), false);
    assert.equal(shouldQueryAnimalCosts(""), false);
    assert.equal(shouldQueryAnimalCosts(null), false);
  });

  it("queries costs for a signed-in user id", () => {
    assert.equal(shouldQueryAnimalCosts("80cd605b-afdf-4b5a-8801-44f20b0f638a"), true);
  });
});
