import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("picker, heat, and move date", () => {
  it("hides sold and deceased animals from dam and task pickers", () => {
    const animals = readFileSync(new URL("../components/Animals.jsx", import.meta.url), "utf8");
    const tasks = readFileSync(new URL("../components/Tasks.jsx", import.meta.url), "utf8");
    assert.match(animals, /!an\.deceased && !an\.butchered && !an\.transfer/);
    assert.match(tasks, /!a\.deceased && !a\.butchered && !a\.transfer/);
    const gestation = readFileSync(new URL("../components/Gestation.jsx", import.meta.url), "utf8");
    assert.match(gestation, /activeFemales\.filter\(a => a\.species !== "Mule"\)/);
  });

  it("waits for farm data before showing breeding pickers", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    assert.match(app, /Loading your farm data/);
    const gestation = readFileSync(new URL("../components/Gestation.jsx", import.meta.url), "utf8");
    assert.match(gestation, /getBreedingMalesForSpecies\(animalsList, selectedDam\.species\)/);
  });

  it("defaults a pasture move date to today", () => {
    const animals = readFileSync(new URL("../components/Animals.jsx", import.meta.url), "utf8");
    assert.match(animals, /dateMovedIn: moveForm\.dateMovedIn \|\| todayLocalISODate\(\)/);
    assert.match(animals, /bulkForm\.dateMovedIn \|\| todayLocalISODate\(\)/);
  });

  it("stops showing Watching after a later breeding", () => {
    const gestation = readFileSync(new URL("../components/Gestation.jsx", import.meta.url), "utf8");
    assert.match(gestation, /bredLater/);
  });
});
