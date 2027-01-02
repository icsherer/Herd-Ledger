import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("account deletion migration", () => {
  it("backs up orphan history before deleting it and cascades user rows", () => {
    const sql = readFileSync(new URL("../../supabase/migrations/20270102181000_account_deletion_fks.sql", import.meta.url), "utf8");
    const backupAt = sql.indexOf("animal_history_orphan_backup_20270102");
    const deleteAt = sql.indexOf("delete from public.animal_history");
    assert.equal(backupAt >= 0 && deleteAt > backupAt, true);
    assert.equal(sql.includes("on delete cascade"), true);
    assert.equal(sql.includes("storage.objects"), false);
    assert.equal(sql.includes("including all excluding identity"), true);
  });
});
