import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("pasture feed save", () => {
  it("disables Save while a feed entry is being written", () => {
    const source = readFileSync(new URL("../components/Pastures.jsx", import.meta.url), "utf8");
    assert.match(source, /if \(!logFeedPasture \|\| !setPastureFeedLogs \|\| savingFeed\) return;/);
    assert.match(source, /disabled=\{savingFeed\}/);
  });
});
