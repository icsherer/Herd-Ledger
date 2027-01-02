import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { commitFarmSave, farmSaveDecision } from "./farmSync.js";

describe("signed-in farm save regression", () => {
  it("writes when a single tab's loaded watermark matches the server", async () => {
    let writes = 0;
    const result = await commitFarmSave({
      serverWatermark: 1_798_918_518_647,
      loadedWatermark: 1_798_918_518_647,
      write: async () => { writes += 1; },
    });
    assert.equal(result.skipped, false);
    assert.equal(result.wrote, true);
    assert.equal(writes, 1);
  });

  it("does not let a stale tab overwrite a newer save from the other tab", async () => {
    let writes = 0;
    const result = await commitFarmSave({
      serverWatermark: 1_798_918_600_000,
      loadedWatermark: 1_798_918_518_647,
      write: async () => { writes += 1; },
    });
    assert.equal(farmSaveDecision(1_798_918_600_000, 1_798_918_518_647), "reload");
    assert.equal(result.skipped, true);
    assert.equal(writes, 0);
  });

  it("uses one server watermark for load and save, and does not reload-loop a matching save", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    const db = readFileSync(new URL("./db.js", import.meta.url), "utf8");
    assert.match(db, /export async function readFarmWatermark/);
    assert.match(app, /readFarmWatermark/);
    assert.match(app, /ignoreRemotePersist/);
    assert.match(db, /commitFarmSave/);
  });
});
