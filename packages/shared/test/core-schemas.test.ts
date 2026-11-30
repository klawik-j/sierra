import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { z } from "zod";
import { isCalendarDay } from "../src/core/schemas";
import { assetContactInput, assetDetailsInput, assetInput, meterReadingInput } from "../src/features/assets/schemas";
import { passwordInput, profileInput, registerInput } from "../src/features/auth/schemas";
import { contactInput } from "../src/features/contacts/schemas";
import { orgCreateInput, orgInput } from "../src/features/farms/schemas";
import { fileUpdateInput } from "../src/features/files/schemas";
import { noteInput } from "../src/features/notes/schemas";
import { acceptInviteInput, memberCreateInput } from "../src/features/team/schemas";
import { categoryInput, checklistItemInput, checklistItemUpdate, commentInput, ticketCreateInput, ticketInput, timeLogInput } from "../src/features/tickets/schemas";
import { absenceInput, workDayInput } from "../src/features/worktime/schemas";
import { emptyDetails, issues, parsed } from "./helpers";

describe("calendar days", () => {
  const impossible = ["2026-02-29", "2026-02-30", "2026-02-31", "2026-04-31", "1900-02-29", "2026-13-01", "2026-00-10", "2026-01-00", "2026-01-32", "2026-99-99"];
  const real = ["2026-01-31", "2026-02-28", "2026-04-30", "2028-02-29", "2000-02-29", "2026-12-31"];

  test("isCalendarDay accepts a day that exists, written as YYYY-MM-DD, and nothing else", () => {
    for (const day of real) assert.equal(isCalendarDay(day), true, day);
    for (const day of impossible) assert.equal(isCalendarDay(day), false, day);
    for (const other of ["2026-1-5", "05.01.2026", "2026-01-05T00:00:00Z", " 2026-01-05", "2026-01-05\n", "", "today", null, undefined, 20260105, new Date()]) assert.equal(isCalendarDay(other), false, String(other));
  });

  test("every date field refuses a day that does not exist, such as 31 February or month 13", () => {
    for (const day of impossible) {
      assert.deepEqual(issues(ticketInput, { title: "Fix", dueDate: day }), ["dueDate:invalid_format"], day);
      assert.deepEqual(issues(assetDetailsInput, { inspectionDue: day, insuranceDue: day, serviceDue: day }), ["inspectionDue:invalid_format", "insuranceDue:invalid_format", "serviceDue:invalid_format"], day);
      assert.deepEqual(issues(assetInput, { kind: "machine", name: "Tractor", type: "tractor", details: { serviceDue: day } }), ["details.serviceDue:invalid_format"], day);
      assert.deepEqual(issues(meterReadingInput, { kind: "hours", value: 1, recordedAt: day }), ["recordedAt:invalid_format"], day);
      assert.deepEqual(issues(timeLogInput, { minutes: 60, date: day }), ["date:invalid_format"], day);
      assert.deepEqual(issues(absenceInput, { userId: "u1", kind: "vacation", from: day, to: day }), ["from:invalid_format", "to:invalid_format"], day);
    }
  });

  test("every date field keeps a day that exists, 29 February of a leap year included", () => {
    for (const day of real) {
      assert.equal(parsed(ticketInput, { title: "Fix", dueDate: day }).dueDate, day);
      assert.deepEqual(parsed(assetDetailsInput, { inspectionDue: day, insuranceDue: day, serviceDue: day }), { ...emptyDetails, inspectionDue: day, insuranceDue: day, serviceDue: day });
      assert.equal(parsed(meterReadingInput, { kind: "hours", value: 1, recordedAt: day }).recordedAt, day);
      assert.equal(parsed(timeLogInput, { minutes: 60, date: day }).date, day);
      assert.deepEqual([parsed(absenceInput, { userId: "u1", kind: "vacation", from: day, to: day }).from, parsed(absenceInput, { userId: "u1", kind: "vacation", from: day, to: day }).to], [day, day]);
    }
  });
});

describe("the NUL character", () => {
  // PostgreSQL cannot store NUL in text, so it is invalid input wherever a string ends up in the database.
  const nul = "a\u0000b";
  const asset = { kind: "machine", name: "Tractor", type: "tractor" };
  const org = { name: "Farm", ticketPrefix: "FRM", settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } };

  test("is refused in every text field, naming the field", () => {
    const cases: [z.ZodType, object, string[]][] = [
      [registerInput, { email: "a@b.example", password: "password1", name: nul, orgName: nul }, ["name", "orgName"]],
      [profileInput, { name: nul, phone: nul, locale: "pl" }, ["name", "phone"]],
      [orgInput, { ...org, name: nul, address: nul, phone: nul }, ["name", "address", "phone"]],
      [orgCreateInput, { name: nul }, ["name"]],
      [memberCreateInput, { email: "a@b.example", name: nul, password: "password1", role: "employee", phone: nul }, ["name", "phone"]],
      [acceptInviteInput, { email: "a@b.example", name: nul, password: "password1" }, ["name"]],
      [categoryInput, { name: nul, color: "#112233" }, ["name"]],
      [assetInput, { ...asset, name: nul, type: nul, notes: nul, details: { make: nul, model: nul, plate: nul, vin: nul, address: nul } }, ["name", "type", "notes", "details.make", "details.model", "details.plate", "details.vin", "details.address"]],
      [meterReadingInput, { kind: "hours", value: 1, recordedAt: "2027-01-05", note: nul }, ["note"]],
      [assetContactInput, { contactId: "c1", role: nul }, ["role"]],
      [ticketCreateInput, { title: nul, description: nul, labels: ["ok", nul], checklist: [nul] }, ["title", "description", "labels.1", "checklist.0"]],
      [commentInput, { body: nul }, ["body"]],
      [checklistItemInput, { text: nul }, ["text"]],
      [checklistItemUpdate, { text: nul, done: true }, ["text"]],
      [timeLogInput, { minutes: 60, date: "2027-01-05", note: nul }, ["note"]],
      [workDayInput, { minutes: 60, note: nul }, ["note"]],
      [absenceInput, { userId: "u1", kind: "vacation", from: "2027-01-04", to: "2027-01-08", note: nul }, ["note"]],
      [noteInput, { title: nul, body: nul }, ["title", "body"]],
      [contactInput, { name: nul, company: nul, phone: nul, phone2: nul, address: nul, website: nul, notes: nul }, ["name", "company", "phone", "phone2", "address", "website", "notes"]],
      [fileUpdateInput, { tag: "other", caption: nul }, ["caption"]],
    ];
    for (const [schema, input, paths] of cases) assert.deepEqual(issues(schema, input), paths.map((path) => `${path}:invalid_format`), JSON.stringify(input));
  });

  test("is refused in every id, which would otherwise reach a database query", () => {
    assert.deepEqual(issues(ticketInput, { title: "Fix", categoryId: nul, assigneeIds: [nul], assetIds: ["a1", nul], contactIds: [nul] }), ["categoryId:invalid_format", "assigneeIds.0:invalid_format", "assetIds.1:invalid_format", "contactIds.0:invalid_format"]);
    assert.deepEqual(issues(assetInput, { ...asset, parentId: nul }), ["parentId:invalid_format"]);
    assert.deepEqual(issues(assetContactInput, { contactId: nul }), ["contactId:invalid_format"]);
    assert.deepEqual(issues(absenceInput, { userId: nul, kind: "vacation", from: "2027-01-04", to: "2027-01-08" }), ["userId:invalid_format"]);
    assert.deepEqual(issues(noteInput, { ticketId: nul, assetId: nul, contactId: nul }), ["ticketId:invalid_format", "assetId:invalid_format", "contactId:invalid_format"]);
  });

  test("is the only character refused: tabs, line breaks and emoji stay as typed", () => {
    const body = "Row 1\tok\r\nRow 2 \u{1F69C} zażółć";
    assert.equal(parsed(noteInput, { body }).body, body);
    assert.equal(parsed(commentInput, { body }).body, body);
    assert.equal(parsed(contactInput, { name: "Zoë\u00a0Müller", notes: body }).notes, body);
  });

  test("is allowed in a password, which is hashed and never stored as text", () => {
    assert.deepEqual(issues(registerInput, { email: "a@b.example", password: "pass\u0000word", name: "Ann", orgName: "Farm" }), []);
    assert.deepEqual(issues(passwordInput, { current: "old\u0000pass", next: "new\u0000password" }), []);
  });
});
