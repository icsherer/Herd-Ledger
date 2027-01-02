import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

describe("migration filenames", () => {
  it("matches the live migration versions for renamed files", () => {
    const files = readdirSync(new URL("../../supabase/migrations", import.meta.url));
    assert.equal(files.includes("20261229174742_persist_missing_ui_fields.sql"), true);
    assert.equal(files.includes("20270102163831_hay_production.sql"), true);
    assert.equal(files.includes("20270102172132_lock_down_storage.sql"), true);
    assert.equal(files.includes("20270102184340_hotfix_drop_racing_animal_fks.sql"), true);
    assert.equal(files.includes("20261229180000_persist_missing_ui_fields.sql"), false);
    assert.equal(files.includes("20270102160000_hay_production.sql"), false);
    assert.equal(files.includes("20270102170000_lock_down_storage.sql"), false);
    assert.equal(files.some(name => name.endsWith(".rollback.sql")), false);
  });
});
