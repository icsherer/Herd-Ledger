import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findGestationForCalf, gestationWithCalf, reopenGestationAfterDeliveryDelete } from "./calvingSync.js";

const active = {
  id: "g1",
  animalId: "daisy",
  status: "Active",
  breedingDate: "2026-05-01",
  dueDate: "2027-02-08",
  dueDateStart: "2027-01-29",
  dueDateEnd: "2027-02-18",
};

const delivered = {
  ...active,
  status: "Delivered",
  deliveredAt: "2027-01-02T12:00:00.000Z",
  calf: { birthWeight: 70 },
};

describe("calving sync", () => {
  it("links a calf to the delivered record instead of opening a second delivery", () => {
    const match = findGestationForCalf([delivered], "daisy", "2027-01-02");
    assert.equal(match.id, "g1");
  });

  it("still matches an active pregnancy in the due window", () => {
    const match = findGestationForCalf([active], "daisy", "2027-02-01");
    assert.equal(match.id, "g1");
  });

  it("reopens the pregnancy when the delivery record is deleted", () => {
    const reopened = reopenGestationAfterDeliveryDelete(delivered);
    assert.equal(reopened.status, "Active");
    assert.equal(reopened.deliveredAt, null);
    assert.equal(reopened.calf, undefined);
  });

  it("keeps the calf link when the delivery is edited", () => {
    const next = gestationWithCalf(delivered, { animalId: "calf-1", birthWeight: 72 }, "2027-01-03");
    assert.equal(next.calf.animalId, "calf-1");
    assert.equal(next.calf.birthWeight, 72);
    assert.equal(next.deliveredAt, "2027-01-03");
  });
});
