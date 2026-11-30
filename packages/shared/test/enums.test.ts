import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { absenceKinds, dayKinds } from "../src/features/worktime/enums";
import { assetKinds, assetTypes } from "../src/features/assets/enums";
import { isOpenStatus, openStatuses, ticketStatuses, type TicketStatus } from "../src/features/tickets/enums";

describe("isOpenStatus", () => {
  const expected: Record<TicketStatus, boolean> = { todo: true, in_progress: true, blocked: true, done: false, cancelled: false };

  for (const status of ticketStatuses) {
    test(`${status} is ${expected[status] ? "open" : "closed"}`, () => {
      assert.equal(isOpenStatus(status), expected[status]);
    });
  }

  test("every open status is a ticket status", () => {
    for (const status of openStatuses) assert.ok(ticketStatuses.includes(status), status);
  });
});

describe("assetTypes", () => {
  test("lists types for exactly the asset kinds", () => {
    assert.deepEqual(Object.keys(assetTypes).sort(), [...assetKinds].sort());
  });

  for (const kind of assetKinds) {
    test(`${kind} types are unique and include the "other" fallback`, () => {
      const types: readonly string[] = assetTypes[kind];
      assert.equal(new Set(types).size, types.length);
      assert.ok(types.includes("other"));
    });
  }
});

describe("day kinds", () => {
  test("a day is either work or one of the absence kinds", () => {
    assert.deepEqual([...dayKinds], ["work", ...absenceKinds]);
  });
});
