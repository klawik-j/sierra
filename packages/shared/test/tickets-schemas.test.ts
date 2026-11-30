import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { priorities, ticketStatuses } from "../src/features/tickets/enums";
import { categoryInput, checklistItemInput, checklistItemUpdate, commentInput, ticketCreateInput, ticketInput, timeLogInput } from "../src/features/tickets/schemas";
import { chars, issues, parsed } from "./helpers";

describe("ticket inputs", () => {
  const defaults = { description: null, status: "todo", priority: "normal", categoryId: null, assigneeIds: [], assetIds: [], contactIds: [], dueDate: null, estimateMinutes: null, labels: [] };

  test("a ticket only needs a title; everything else gets a default", () => {
    assert.deepEqual(parsed(ticketInput, { title: " Fix the gate " }), { title: "Fix the gate", ...defaults });
  });

  test("a ticket keeps everything that is given", () => {
    const given = { title: "Fix", description: "Hinge", status: "blocked", priority: "urgent", categoryId: "cat1", assigneeIds: ["u1", "u2"], assetIds: ["a1"], contactIds: ["c1"], dueDate: "2027-03-01", estimateMinutes: 90, labels: ["gate"] };
    assert.deepEqual(parsed(ticketInput, given), given);
  });

  test("a ticket title is required and at most 200 characters", () => {
    assert.deepEqual(issues(ticketInput, {}), ["title:invalid_type"]);
    assert.deepEqual(issues(ticketInput, { title: "  " }), ["title:too_small"]);
    assert.deepEqual(issues(ticketInput, { title: chars(200), description: chars(20000) }), []);
    assert.deepEqual(issues(ticketInput, { title: chars(201), description: chars(20001) }), ["title:too_big", "description:too_big"]);
  });

  test("a ticket accepts every status and priority, and rejects unknown ones", () => {
    for (const status of ticketStatuses) for (const priority of priorities) assert.deepEqual(issues(ticketInput, { title: "Fix", status, priority }), []);
    assert.deepEqual(issues(ticketInput, { title: "Fix", status: "open", priority: "critical" }), ["status:invalid_value", "priority:invalid_value"]);
  });

  test("the due date must be written as YYYY-MM-DD; null clears it", () => {
    assert.equal(parsed(ticketInput, { title: "Fix", dueDate: null }).dueDate, null);
    for (const bad of ["2027-3-1", "01.03.2027", "2027-03-01T00:00:00Z"]) assert.deepEqual(issues(ticketInput, { title: "Fix", dueDate: bad }), ["dueDate:invalid_format"], bad);
  });

  test("the estimate is a whole number of minutes from 0 to 100 000", () => {
    for (const estimateMinutes of [0, 90, 100000]) assert.equal(parsed(ticketInput, { title: "Fix", estimateMinutes }).estimateMinutes, estimateMinutes);
    assert.deepEqual(issues(ticketInput, { title: "Fix", estimateMinutes: -1 }), ["estimateMinutes:too_small"]);
    assert.deepEqual(issues(ticketInput, { title: "Fix", estimateMinutes: 100001 }), ["estimateMinutes:too_big"]);
    assert.deepEqual(issues(ticketInput, { title: "Fix", estimateMinutes: 1.5 }), ["estimateMinutes:invalid_type"]);
  });

  test("a ticket links at most 50 people, assets and contacts, each id 1 to 64 characters", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => `id${i}`);
    assert.deepEqual(issues(ticketInput, { title: "Fix", assigneeIds: fifty, assetIds: fifty, contactIds: fifty }), []);
    const tooMany = [...fifty, "one-more"];
    assert.deepEqual(issues(ticketInput, { title: "Fix", assigneeIds: tooMany, assetIds: tooMany, contactIds: tooMany }), ["assigneeIds:too_big", "assetIds:too_big", "contactIds:too_big"]);
    assert.deepEqual(issues(ticketInput, { title: "Fix", assigneeIds: ["u1", ""], assetIds: [chars(64)], contactIds: [chars(65)] }), ["assigneeIds.1:too_small", "contactIds.0:too_big"]);
  });

  test("a ticket has at most 10 labels, each trimmed and 1 to 30 characters", () => {
    assert.deepEqual(parsed(ticketInput, { title: "Fix", labels: [" gate ", chars(30)] }).labels, ["gate", chars(30)]);
    assert.deepEqual(issues(ticketInput, { title: "Fix", labels: Array.from({ length: 10 }, (_, i) => `l${i}`) }), []);
    assert.deepEqual(issues(ticketInput, { title: "Fix", labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }), ["labels:too_big"]);
    assert.deepEqual(issues(ticketInput, { title: "Fix", labels: ["ok", " ", chars(31)] }), ["labels.1:too_small", "labels.2:too_big"]);
  });

  test("a new ticket may carry a checklist of up to 50 trimmed items of 1 to 300 characters", () => {
    assert.deepEqual(parsed(ticketCreateInput, { title: "Fix" }), { title: "Fix", ...defaults, checklist: [] });
    assert.deepEqual(parsed(ticketCreateInput, { title: "Fix", checklist: [" buy hinge ", chars(300)] }).checklist, ["buy hinge", chars(300)]);
    assert.deepEqual(issues(ticketCreateInput, { title: "Fix", checklist: Array.from({ length: 51 }, () => "item") }), ["checklist:too_big"]);
    assert.deepEqual(issues(ticketCreateInput, { title: "Fix", checklist: ["", chars(301)] }), ["checklist.0:too_small", "checklist.1:too_big"]);
  });

  test("a comment is 1 to 10 000 characters after trimming", () => {
    assert.deepEqual(parsed(commentInput, { body: " Done. " }), { body: "Done." });
    assert.deepEqual(issues(commentInput, { body: chars(10000) }), []);
    assert.deepEqual(issues(commentInput, { body: chars(10001) }), ["body:too_big"]);
    assert.deepEqual(issues(commentInput, { body: " \n " }), ["body:too_small"]);
  });

  test("a checklist item is 1 to 300 characters; an update also needs the done flag", () => {
    assert.deepEqual(parsed(checklistItemInput, { text: " Grease " }), { text: "Grease" });
    assert.deepEqual(issues(checklistItemInput, { text: "" }), ["text:too_small"]);
    assert.deepEqual(issues(checklistItemInput, { text: chars(301) }), ["text:too_big"]);
    assert.deepEqual(parsed(checklistItemUpdate, { text: "Grease", done: true }), { text: "Grease", done: true });
    assert.deepEqual(issues(checklistItemUpdate, { text: "Grease" }), ["done:invalid_type"]);
  });

  test("logged time is 1 to 1440 whole minutes on a YYYY-MM-DD day", () => {
    assert.deepEqual(parsed(timeLogInput, { minutes: 1, date: "2027-01-05" }), { minutes: 1, date: "2027-01-05", note: null });
    assert.deepEqual(parsed(timeLogInput, { minutes: 1440, date: "2027-01-05", note: " welding " }), { minutes: 1440, date: "2027-01-05", note: "welding" });
    assert.deepEqual(issues(timeLogInput, { minutes: 0, date: "2027-01-05" }), ["minutes:too_small"]);
    assert.deepEqual(issues(timeLogInput, { minutes: 1441, date: "2027-01-05" }), ["minutes:too_big"]);
    assert.deepEqual(issues(timeLogInput, { minutes: 7.5, date: "2027-01-05" }), ["minutes:invalid_type"]);
    assert.deepEqual(issues(timeLogInput, { minutes: 60, date: "5.01.2027" }), ["date:invalid_format"]);
    assert.deepEqual(issues(timeLogInput, { minutes: 60 }), ["date:invalid_type"]);
    assert.deepEqual(issues(timeLogInput, { minutes: 60, date: "2027-01-05", note: chars(301) }), ["note:too_big"]);
  });
});

describe("categoryInput", () => {
  test("accepts a name up to 60 characters and a #RRGGBB colour", () => {
    assert.deepEqual(parsed(categoryInput, { name: " Repairs ", color: "#12abEF" }), { name: "Repairs", color: "#12abEF" });
    assert.deepEqual(issues(categoryInput, { name: chars(60), color: "#000000" }), []);
    assert.deepEqual(issues(categoryInput, { name: chars(61), color: "#000000" }), ["name:too_big"]);
  });

  test("rejects colours that are not six hex digits with a leading #", () => {
    for (const color of ["", "#fff", "12abef", "#12abeg", "#12abef0", "red", " #12abef"]) assert.deepEqual(issues(categoryInput, { name: "Repairs", color }), ["color:invalid_format"], color);
  });
});
