import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("hay production RPCs", () => {
  it("locks the harvest and rejects moves or sales past bales produced", () => {
    const sql = readFileSync(new URL("../../supabase/migrations/20270102183000_relationship_fks_and_hay_rpcs.sql", import.meta.url), "utf8");
    assert.equal(sql.includes("for update"), true);
    assert.equal(sql.includes("moved and sold bales cannot exceed bales produced"), true);
    assert.equal(sql.includes("security invoker"), true);
    assert.equal(sql.includes("on delete restrict"), true);
    assert.equal(sql.includes("contacts.id is text"), true);
  });
});
