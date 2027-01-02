import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sanitizeBirthDate } from "./dateUtils.js";

describe("delivery date", () => {
  it("rejects a future or invalid birth date instead of treating it as today", () => {
    assert.equal(sanitizeBirthDate("2026-02-31"), "");
    assert.equal(sanitizeBirthDate("2099-01-01"), "");
    const source = readFileSync(new URL("../components/Gestation.jsx", import.meta.url), "utf8");
    assert.match(source, /const deliveryDate = sanitizeBirthDate\(deliveryForm\.deliveryDate\);/);
    assert.doesNotMatch(source, /sanitizeBirthDate\(deliveryForm\.deliveryDate\) \|\| todayLocalISODate\(\)/);
  });
});
