import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { baleQuantityError, moneyAmountError } from "./inputLimits.js";

describe("farm input limits", () => {
  it("rejects zero expenses and amounts above the cap", () => {
    assert.equal(moneyAmountError(0), "Amount must be greater than zero.");
    assert.equal(moneyAmountError(250), "");
    assert.match(moneyAmountError(999999999), /cannot be more/);
  });

  it("rejects bale counts above the cap", () => {
    assert.equal(baleQuantityError(0), "Bales must be greater than zero.");
    assert.equal(baleQuantityError(32), "");
    assert.match(baleQuantityError(999999999), /cannot be more/);
  });
});
