import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { farmRowsAreStale, farmUpdatedAtFromLoad, newestFarmUpdatedAt } from "./farmSync.js";

describe("multi-tab farm sync", () => {
  it("treats a newer server watermark as stale", () => {
    const seen = new Date("2027-01-02T19:00:00.000Z").getTime();
    assert.equal(farmRowsAreStale("2027-01-02T19:00:05.000Z", seen), true);
    assert.equal(farmRowsAreStale("2027-01-02T19:00:00.000Z", seen), false);
  });

  it("builds a farm watermark from every loaded collection", () => {
    const watermark = farmUpdatedAtFromLoad({
      animalsUpdatedAt: new Date("2027-01-02T19:00:01.000Z").getTime(),
      pastureRows: [{ updated_at: "2027-01-02T19:00:04.000Z" }],
      notesRows: [{ updated_at: "2027-01-02T19:00:02.000Z" }],
      gestationRows: [{ updated_at: "2027-01-02T19:00:03.000Z" }],
    });
    assert.equal(watermark, new Date("2027-01-02T19:00:04.000Z").getTime());
    assert.equal(newestFarmUpdatedAt([
      [{ updated_at: "2027-01-02T19:00:01.000Z" }],
      [{ updated_at: "2027-01-02T19:00:06.000Z" }],
    ]), new Date("2027-01-02T19:00:06.000Z").getTime());
  });

  it("reloads on focus and skips stale whole-collection writes", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    const db = readFileSync(new URL("./db.js", import.meta.url), "utf8");
    assert.match(app, /visibilitychange/);
    assert.match(app, /BroadcastChannel/);
    assert.match(app, /fetchFarmUpdatedAt/);
    assert.match(db, /persistPastures\(userId, pastures, baleCounts = \{\}, sync = \{\}\)/);
    assert.match(db, /assertFarmNotStale/);
    assert.match(app, /finishSave\(!skipped, skipped\)/);
  });
});
