import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TicketDto } from "@sierra/shared";
import { smartSort } from "../src/features/tickets/TicketRow";

let seq = 0;
function ticket(id: string, fields: Partial<TicketDto> = {}): TicketDto {
  seq++;
  return {
    id,
    number: seq,
    key: `ALP-${seq}`,
    title: id,
    status: "todo",
    priority: "normal",
    categoryId: null,
    reporterId: null,
    assigneeIds: [],
    assetIds: [],
    contactIds: [],
    dueDate: null,
    estimateMinutes: null,
    spentMinutes: 0,
    labels: [],
    commentCount: 0,
    photoCount: 0,
    checklistTotal: 0,
    checklistDone: 0,
    createdAt: "2027-06-01T08:00:00.000Z",
    updatedAt: "2027-06-01T08:00:00.000Z",
    completedAt: null,
    ...fields,
  };
}

/** Ids in the order smartSort puts them, checked from both starting orders. */
function order(...tickets: TicketDto[]) {
  const sorted = [...tickets].sort(smartSort).map((t) => t.id);
  const fromReversed = [...tickets].reverse().sort(smartSort).map((t) => t.id);
  assert.deepEqual(fromReversed, sorted, "the order must not depend on the input order");
  return sorted;
}

describe("smartSort", () => {
  test("open tickets come before done and cancelled ones, whatever their deadline or priority", () => {
    assert.deepEqual(
      order(ticket("done", { status: "done", dueDate: "2027-01-01", priority: "urgent" }), ticket("cancelled", { status: "cancelled", dueDate: "2027-01-02", priority: "urgent" }), ticket("open", { status: "todo", priority: "low" })),
      ["open", "done", "cancelled"],
    );
    for (const status of ["todo", "in_progress", "blocked"] as const) assert.ok(smartSort(ticket("open", { status }), ticket("closed", { status: "done" })) < 0, status);
  });

  test("then the earliest deadline first, so overdue work is on top", () => {
    assert.deepEqual(order(ticket("next-week", { dueDate: "2027-06-22" }), ticket("overdue", { dueDate: "2027-05-30" }), ticket("tomorrow", { dueDate: "2027-06-16" }), ticket("next-year", { dueDate: "2028-01-05" })), ["overdue", "tomorrow", "next-week", "next-year"]);
  });

  test("tickets without a deadline come after those with one", () => {
    assert.deepEqual(order(ticket("no-deadline", { priority: "urgent" }), ticket("far-deadline", { dueDate: "2030-12-31", priority: "low" })), ["far-deadline", "no-deadline"]);
  });

  test("on the same deadline, the higher priority first", () => {
    assert.deepEqual(order(ticket("low", { priority: "low" }), ticket("urgent", { priority: "urgent" }), ticket("normal", { priority: "normal" }), ticket("high", { priority: "high" })), ["urgent", "high", "normal", "low"]);
    assert.deepEqual(order(ticket("normal", { priority: "normal", dueDate: "2027-06-20" }), ticket("high", { priority: "high", dueDate: "2027-06-20" })), ["high", "normal"]);
  });

  test("on the same deadline and priority: in progress, then blocked, then to do", () => {
    assert.deepEqual(order(ticket("todo", { status: "todo" }), ticket("blocked", { status: "blocked" }), ticket("in-progress", { status: "in_progress" })), ["in-progress", "blocked", "todo"]);
  });

  test("among closed tickets on the same deadline and priority, done comes before cancelled", () => {
    assert.deepEqual(order(ticket("cancelled", { status: "cancelled" }), ticket("done", { status: "done" })), ["done", "cancelled"]);
  });

  test("otherwise the newest first", () => {
    assert.deepEqual(order(ticket("old", { createdAt: "2027-05-01T08:00:00.000Z" }), ticket("new", { createdAt: "2027-06-10T08:00:00.000Z" }), ticket("middle", { createdAt: "2027-06-01T08:00:00.000Z" })), ["new", "middle", "old"]);
  });

  test("tickets equal in every respect compare as equal", () => {
    assert.equal(smartSort(ticket("a"), ticket("b")), 0);
  });

  test("the rules apply in that order: open, deadline, priority, status, age", () => {
    const tickets = [
      ticket("closed-urgent-overdue", { status: "done", priority: "urgent", dueDate: "2027-01-01" }),
      ticket("cancelled-no-deadline", { status: "cancelled" }),
      ticket("no-deadline-urgent", { priority: "urgent" }),
      ticket("no-deadline-normal-old", { createdAt: "2027-01-01T08:00:00.000Z" }),
      ticket("no-deadline-normal-new", { createdAt: "2027-06-14T08:00:00.000Z" }),
      ticket("no-deadline-normal-in-progress", { status: "in_progress", createdAt: "2026-01-01T08:00:00.000Z" }),
      ticket("due-later-urgent", { priority: "urgent", dueDate: "2027-07-01" }),
      ticket("due-soon-low", { priority: "low", dueDate: "2027-06-16" }),
      ticket("due-soon-high-blocked", { priority: "high", status: "blocked", dueDate: "2027-06-16" }),
    ];
    assert.deepEqual(order(...tickets), [
      "due-soon-high-blocked",
      "due-soon-low",
      "due-later-urgent",
      "no-deadline-urgent",
      "no-deadline-normal-in-progress",
      "no-deadline-normal-new",
      "no-deadline-normal-old",
      "closed-urgent-overdue",
      "cancelled-no-deadline",
    ]);
  });
});
