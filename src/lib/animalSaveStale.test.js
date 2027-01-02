import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { animalRowsAreStale, maxUpdatedAt } from "./animalSaveStale.js";

describe("animal save stale check", () => {
  it("does not treat this tab's own updated_at as an external change", () => {
    const written = "2027-01-02T18:46:38.712Z";
    const seen = new Date(written).getTime();
    assert.equal(animalRowsAreStale(written, seen), false);
    assert.equal(animalRowsAreStale("2027-01-02 18:46:38.712+00", seen), false);
  });

  it("treats a newer database timestamp as stale", () => {
    const seen = new Date("2027-01-02T18:46:38.712Z").getTime();
    assert.equal(animalRowsAreStale("2027-01-02T18:46:48.000Z", seen), true);
  });

  it("does not compare the database timestamp with the local clock", () => {
    const source = readFileSync(new URL("./db.js", import.meta.url), "utf8");
    assert.equal(source.includes("getTime() > lastLoadedAt"), false);
    assert.match(source, /newest > \(Number\(lastLoadedAt\) \|\| 0\)/);
  });

  it("loads the animal timestamp watermark and flushes pastures on page hide", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    assert.match(app, /lastLoadedAt\.current = Math\.max\(Number\(farmUpdatedAt\) \|\| 0, Number\(animalsUpdatedAt\) \|\| 0\)/);
    assert.match(app, /pagehide/);
    assert.match(app, /persistPastures\(user\.id, pasturesRef\.current/);
    assert.equal(app.includes("[user, animals]"), false);
  });

  it("records the newest animal updated_at from a load", () => {
    assert.equal(maxUpdatedAt([
      { updated_at: "2027-01-02T18:46:21.000Z" },
      { updated_at: "2027-01-02T18:46:38.712Z" },
    ]), new Date("2027-01-02T18:46:38.712Z").getTime());
  });
});
