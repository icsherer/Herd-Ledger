import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("expense amount", () => {
  it("does not save a blank amount as zero", () => {
    const source = readFileSync(new URL("../components/Expenses.jsx", import.meta.url), "utf8");
    assert.equal(source.includes("parseFloat(form.amount) : 0"), false);
    assert.match(source, /moneyAmountError\(amount\)/);
    assert.equal(source.includes("amount < 0"), false);
  });
});
