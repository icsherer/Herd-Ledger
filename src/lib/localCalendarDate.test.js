import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { localISODateFromDate } from "./dateUtils.js";
import { dueDate } from "./helpers.js";

describe("local calendar dates", () => {
  it("keeps the local calendar day instead of the UTC day", () => {
    const localNoon = new Date(2026, 0, 1, 12, 0, 0);
    assert.equal(localISODateFromDate(localNoon), "2026-01-01");
  });

  it("adds gestation days on the local calendar", () => {
    assert.equal(dueDate("2026-04-01", 283), "2027-01-09");
  });
});
