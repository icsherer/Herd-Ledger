import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("bulk animal delete", () => {
  it("stops before changing local state when Supabase returns an error", () => {
    const source = readFileSync(new URL("../components/Animals.jsx", import.meta.url), "utf8");
    const start = source.indexOf("async function bulkDeleteSelected()");
    const end = source.indexOf("const selectedAnimals", start);
    const body = source.slice(start, end);
    assert.match(body, /Could not delete the selected animals/);
    assert.match(body, /if \(failed\?\.error\)/);
    assert.ok(body.indexOf("return;") < body.indexOf("setAnimals(prev => prev.filter"));
  });
});
