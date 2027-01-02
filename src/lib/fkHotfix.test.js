import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("racing animal foreign key hotfix", () => {
  it("drops the constraints that rejected saves made before the parent row existed", () => {
    const sql = readFileSync(new URL("../../supabase/migrations/20270102184340_hotfix_drop_racing_animal_fks.sql", import.meta.url), "utf8");
    for (const name of [
      "expenses_animal_id_fkey",
      "feeder_programs_animal_id_fkey",
      "gestations_animal_id_fkey",
      "gestations_calf_animal_id_fkey",
      "gestations_sire_animal_id_fkey",
      "notes_animal_id_fkey",
      "pasture_feed_logs_expense_id_fkey",
      "tasks_animal_id_fkey",
      "transactions_animal_id_fkey",
    ]) {
      assert.match(sql, new RegExp(`drop constraint if exists ${name}`));
    }
    assert.equal(sql.includes("hay_harvest_moves_user_harvest_fkey"), false);
    assert.equal(sql.includes("add constraint"), false);
  });
});
