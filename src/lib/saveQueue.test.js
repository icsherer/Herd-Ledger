import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runSaveWithRetry, saveStatusLabel, shouldWarnBeforeUnload } from "./saveQueue.js";

describe("save queue", () => {
  it("warns before unload while a save is pending or failed", () => {
    assert.equal(shouldWarnBeforeUnload("unsaved"), true);
    assert.equal(shouldWarnBeforeUnload("saving"), true);
    assert.equal(shouldWarnBeforeUnload("error"), true);
    assert.equal(shouldWarnBeforeUnload("saved"), false);
    assert.equal(shouldWarnBeforeUnload(null), false);
  });

  it("labels unsaved and failed saves without calling them saved", () => {
    assert.equal(saveStatusLabel("unsaved"), "Unsaved changes");
    assert.equal(saveStatusLabel("error"), "⚠ Save failed — check connection");
    assert.notEqual(saveStatusLabel("error"), "✓ Saved");
  });

  it("retries a failed save and succeeds on a later attempt", async () => {
    let calls = 0;
    await runSaveWithRetry(async () => {
      calls += 1;
      if (calls < 3) throw new Error("offline");
    }, { delays: [1, 1], wait: async () => {} });
    assert.equal(calls, 3);
  });

  it("throws after the last retry fails", async () => {
    await assert.rejects(
      () => runSaveWithRetry(async () => { throw new Error("offline"); }, { delays: [1], wait: async () => {} }),
      /offline/,
    );
  });
});
