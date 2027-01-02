import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("hay load errors", () => {
  it("throws instead of returning an empty inventory", () => {
    const source = readFileSync(new URL("./db.js", import.meta.url), "utf8");
    const inventory = source.slice(source.indexOf("export async function loadHayInventory"), source.indexOf("export async function saveHayLot"));
    const production = source.slice(source.indexOf("export async function loadHayProduction"), source.indexOf("export async function saveHayHarvest"));
    assert.match(inventory, /if \(e1\) throw e1;/);
    assert.match(inventory, /if \(e2\) throw e2;/);
    assert.match(production, /if \(harvests\.error\) throw harvests\.error;/);
    assert.doesNotMatch(inventory, /return \{\s*hayLots: \[\]/);
  });
});
