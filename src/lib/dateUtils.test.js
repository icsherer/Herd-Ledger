import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  dateInputValue,
  isValidDate,
  parseISODateYMD,
  sanitizeDate,
} from "./dateUtils.js";
import { applyHayLogEdit } from "./hayInventory.js";
import { buildHarvestRecord } from "./hayProduction.js";
import { getAgeBasedSexTerm } from "./helpers.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("date input values", () => {
  it("keeps a real calendar date and rejects objects that stringify to [object Object]", () => {
    assert.equal(parseISODateYMD("2026-12-01"), "2026-12-01");
    assert.equal(sanitizeDate("2026-06-20"), "2026-06-20");
    assert.equal(dateInputValue("2026-12-01"), "2026-12-01");
    assert.equal(dateInputValue("0002-12-01"), "0002-12-01");
    assert.equal(sanitizeDate({ target: { value: "2026-12-01" } }), "");
    assert.equal(dateInputValue({ target: { value: "2026-12-01" } }), "");
    assert.equal(isValidDate({ target: { value: "2026-12-01" } }), false);
    assert.equal(sanitizeDate("2026-02-31"), "");
    assert.equal(isValidDate(""), true);
  });
});

describe("hay dates are not replaced with today", () => {
  it("rejects a delivery edit when the date is an event object", () => {
    const result = applyHayLogEdit({
      lot: { id: "lot-1", quantity: 10 },
      log: { id: "log-1", lotId: "lot-1", action: "delivery", quantity: 10, date: "2026-06-01" },
      form: { quantity: "10", date: { target: { value: "2026-12-01" } }, pastureId: "", notes: "" },
      sanitizeDate,
    });
    assert.equal(result, null);
  });

  it("keeps the chosen harvest date", () => {
    const record = buildHarvestRecord({
      fieldName: "North",
      harvestDate: "2026-06-20",
      balesProduced: "12",
      hayType: "Grass",
      baleType: "Round",
    }, { id: "h1", sanitizeDate });
    assert.equal(record.harvestDate, "2026-06-20");
  });

  it("does not build a harvest from an event object date", () => {
    const record = buildHarvestRecord({
      fieldName: "North",
      harvestDate: { target: { value: "2026-06-20" } },
      balesProduced: "12",
      hayType: "Grass",
      baleType: "Round",
    }, { id: "h1", sanitizeDate });
    assert.equal(record, null);
  });
});

describe("hay date inputs use the string callback", () => {
  it("wires Hay and Forage and Hay Production through onValueChange", () => {
    const hay = readFileSync(join(root, "src/components/HayInventory.jsx"), "utf8");
    const production = readFileSync(join(root, "src/components/HayProduction.jsx"), "utf8");
    const picker = readFileSync(join(root, "src/components/DateInputWithValidation.jsx"), "utf8");
    assert.equal(hay.includes("onChange={val => setDeliveryForm"), false);
    assert.equal(hay.includes("onChange={val => setUsageForm"), false);
    assert.equal(hay.includes("onChange={val => setLogEditForm"), false);
    assert.match(hay, /onValueChange=\{val => setDeliveryForm/);
    assert.match(production, /onValueChange=\{val => setForm/);
    assert.match(picker, /onChange=\{e =>/);
    assert.match(picker, /\{\.\.\.rest\}[\s\S]*onChange=\{e =>/);
  });
});

describe("saved cow sex", () => {
  it("keeps Cow on the list even before a breeding is logged", () => {
    const cow = { id: "a1", species: "Cattle", sex: "Cow", dob: "2022-01-15" };
    assert.equal(getAgeBasedSexTerm(cow, []), "Cow");
    assert.equal(getAgeBasedSexTerm({ ...cow, sex: "Heifer" }, []), "Heifer");
    assert.equal(getAgeBasedSexTerm({ ...cow, sex: "Heifer" }, [{ animalId: "a1" }]), "Cow");
  });
});
