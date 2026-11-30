import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { z } from "zod";
import { isCalendarDay } from "../src/core/schemas";
import { fileUpdateInput } from "../src/features/files/schemas";
import { contactInput } from "../src/features/contacts/schemas";
import { noteInput } from "../src/features/notes/schemas";
import { absenceInput, workDayInput } from "../src/features/worktime/schemas";
import { assetContactInput, assetDetailsInput, assetInput, meterReadingInput } from "../src/features/assets/schemas";
import { categoryInput, checklistItemInput, checklistItemUpdate, commentInput, ticketCreateInput, ticketInput, timeLogInput } from "../src/features/tickets/schemas";
import { acceptInviteInput, invitationInput, memberCreateInput, memberPasswordInput, memberUpdateInput } from "../src/features/team/schemas";
import { orgCreateInput, orgInput, orgSettingsInput } from "../src/features/farms/schemas";
import { loginInput, passwordInput, profileInput, registerInput } from "../src/features/auth/schemas";
import { locales, roles } from "../src/core/enums";
import { contactCategories } from "../src/features/contacts/enums";
import { fileTags } from "../src/features/files/enums";
import { assetKinds, assetStatuses, meterKinds } from "../src/features/assets/enums";
import { priorities, ticketStatuses } from "../src/features/tickets/enums";

/** Parses and returns the normalised value; fails the test when the input is rejected. */
function parsed<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  assert.ok(result.success, `expected to be accepted: ${JSON.stringify(input)}`);
  return result.data;
}

/** Rejected fields as "path:code", e.g. "details.year:too_small"; empty when the input is accepted. */
function issues(schema: z.ZodType, input: unknown): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}:${i.code}`);
}

const chars = (n: number) => "a".repeat(n);
const emptyDetails = { make: null, model: null, year: null, plate: null, vin: null, inspectionDue: null, insuranceDue: null, serviceDue: null, address: null, areaM2: null };

describe("account inputs", () => {
  const register = { email: "olga@example.com", password: "password1", name: "Olga", orgName: "Alpha Farm" };

  test("register trims text and lower-cases the e-mail", () => {
    assert.deepEqual(parsed(registerInput, { email: "  Olga@Example.COM ", password: "password1", name: "  Olga ", orgName: " Alpha Farm " }), register);
  });

  test("register requires every field", () => {
    assert.deepEqual(issues(registerInput, {}), ["email:invalid_type", "password:invalid_type", "name:invalid_type", "orgName:invalid_type"]);
  });

  test("register rejects a malformed e-mail, a short password and blank names", () => {
    assert.deepEqual(issues(registerInput, { email: "olga.example.com", password: "1234567", name: "   ", orgName: "" }), ["email:invalid_format", "password:too_small", "name:too_small", "orgName:too_small"]);
  });

  test("passwords are 8 to 200 characters and are not trimmed", () => {
    assert.equal(parsed(registerInput, { ...register, password: "  1234  " }).password, "  1234  ");
    assert.deepEqual(issues(registerInput, { ...register, password: chars(200) }), []);
    assert.deepEqual(issues(registerInput, { ...register, password: chars(201) }), ["password:too_big"]);
  });

  test("names are at most 120 characters after trimming", () => {
    assert.equal(parsed(registerInput, { ...register, name: ` ${chars(120)} ` }).name, chars(120));
    assert.deepEqual(issues(registerInput, { ...register, name: chars(121), orgName: chars(121) }), ["name:too_big", "orgName:too_big"]);
  });

  test("e-mails are at most 200 characters", () => {
    const domain = `@${chars(60)}.pl`;
    assert.deepEqual(issues(loginInput, { email: chars(200 - domain.length) + domain, password: "x" }), []);
    assert.deepEqual(issues(loginInput, { email: chars(201 - domain.length) + domain, password: "x" }), ["email:too_big"]);
  });

  test("login accepts any non-empty password, so old short passwords still work", () => {
    assert.deepEqual(parsed(loginInput, { email: " Olga@Example.com", password: "x" }), { email: "olga@example.com", password: "x" });
    assert.deepEqual(issues(loginInput, { email: "olga@example.com", password: "" }), ["password:too_small"]);
    assert.deepEqual(issues(loginInput, { email: "olga@example.com", password: chars(201) }), ["password:too_big"]);
  });

  test("profile normalises a missing or empty phone to null", () => {
    assert.deepEqual(parsed(profileInput, { name: " Olga ", phone: "", locale: "pl" }), { name: "Olga", phone: null, locale: "pl" });
    assert.deepEqual(parsed(profileInput, { name: "Olga", locale: "en" }), { name: "Olga", phone: null, locale: "en" });
    assert.deepEqual(parsed(profileInput, { name: "Olga", phone: " 601 234 567 ", locale: "en" }), { name: "Olga", phone: "601 234 567", locale: "en" });
  });

  test("profile accepts only supported locales and phones up to 40 characters", () => {
    for (const locale of locales) assert.deepEqual(issues(profileInput, { name: "Olga", locale }), []);
    assert.deepEqual(issues(profileInput, { name: "Olga", locale: "de" }), ["locale:invalid_value"]);
    assert.deepEqual(issues(profileInput, { name: "Olga", phone: chars(40), locale: "pl" }), []);
    assert.deepEqual(issues(profileInput, { name: "Olga", phone: chars(41), locale: "pl" }), ["phone:too_big"]);
  });

  test("password change needs the current password and a new one of at least 8 characters", () => {
    assert.deepEqual(parsed(passwordInput, { current: "x", next: "12345678" }), { current: "x", next: "12345678" });
    assert.deepEqual(issues(passwordInput, { current: "", next: "1234567" }), ["current:too_small", "next:too_small"]);
  });
});

describe("organisation inputs", () => {
  const settings = { employeesSeeAllTickets: true, employeesCreateTickets: false };

  test("org upper-cases the ticket prefix and normalises optional text to null", () => {
    assert.deepEqual(parsed(orgInput, { name: " Alpha ", ticketPrefix: " alp ", address: "", settings }), { name: "Alpha", ticketPrefix: "ALP", address: null, phone: null, settings });
  });

  test("ticket prefix is 2 to 5 letters", () => {
    const withPrefix = (ticketPrefix: string) => issues(orgInput, { name: "Alpha", ticketPrefix, settings });
    for (const ok of ["AB", "abcde", "Farm"]) assert.deepEqual(withPrefix(ok), [], ok);
    for (const bad of ["", "A", "ABCDEF", "AB1", "A-B", "A B", "ŁÓD"]) assert.deepEqual(withPrefix(bad), ["ticketPrefix:invalid_format"], bad);
  });

  test("org requires both settings flags as booleans", () => {
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP" }), ["settings:invalid_type"]);
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings: { employeesSeeAllTickets: true } }), ["settings.employeesCreateTickets:invalid_type"]);
    assert.deepEqual(issues(orgSettingsInput, { employeesSeeAllTickets: "yes", employeesCreateTickets: 1 }), ["employeesSeeAllTickets:invalid_type", "employeesCreateTickets:invalid_type"]);
  });

  test("org limits the address to 300 and the phone to 40 characters", () => {
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings, address: chars(300), phone: chars(40) }), []);
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings, address: chars(301), phone: chars(41) }), ["address:too_big", "phone:too_big"]);
  });

  test("a new farm only needs a name", () => {
    assert.deepEqual(parsed(orgCreateInput, { name: " Beta " }), { name: "Beta" });
    assert.deepEqual(issues(orgCreateInput, { name: " " }), ["name:too_small"]);
    assert.deepEqual(issues(orgCreateInput, {}), ["name:invalid_type"]);
  });
});

describe("member inputs", () => {
  const member = { email: "wanda@example.com", name: "Wanda", password: "password1", role: "employee" };

  test("member creation normalises the e-mail and defaults the phone to null", () => {
    assert.deepEqual(parsed(memberCreateInput, { ...member, email: "Wanda@Example.com " }), { ...member, phone: null });
  });

  test("member creation accepts every role and nothing else", () => {
    for (const role of roles) assert.deepEqual(issues(memberCreateInput, { ...member, role }), []);
    assert.deepEqual(issues(memberCreateInput, { ...member, role: "manager" }), ["role:invalid_value"]);
    assert.deepEqual(issues(memberCreateInput, { ...member, role: undefined }), ["role:invalid_value"]);
  });

  test("member passwords are at least 8 characters", () => {
    assert.deepEqual(issues(memberCreateInput, { ...member, password: "1234567" }), ["password:too_small"]);
    assert.deepEqual(issues(memberPasswordInput, { password: "1234567" }), ["password:too_small"]);
    assert.deepEqual(parsed(memberPasswordInput, { password: "12345678" }), { password: "12345678" });
  });

  test("member update requires both the role and the active flag", () => {
    assert.deepEqual(parsed(memberUpdateInput, { role: "admin", active: false }), { role: "admin", active: false });
    assert.deepEqual(issues(memberUpdateInput, { role: "owner" }), ["active:invalid_type"]);
    assert.deepEqual(issues(memberUpdateInput, { active: true, role: "boss" }), ["role:invalid_value"]);
  });

  test("an invitation may be open (no e-mail) or addressed to a normalised e-mail", () => {
    assert.deepEqual(parsed(invitationInput, { role: "employee" }), { role: "employee", email: null });
    assert.deepEqual(parsed(invitationInput, { role: "admin", email: null }), { role: "admin", email: null });
    assert.deepEqual(parsed(invitationInput, { role: "admin", email: " Adam@Example.COM" }), { role: "admin", email: "adam@example.com" });
    assert.deepEqual(issues(invitationInput, { role: "admin", email: "adam" }), ["email:invalid_format"]);
    assert.deepEqual(issues(invitationInput, { email: "adam@example.com" }), ["role:invalid_value"]);
  });

  test("accepting an invitation needs an e-mail, a name and a password of at least 8 characters", () => {
    assert.deepEqual(parsed(acceptInviteInput, { email: "NEW@example.com", name: " New ", password: "password1" }), { email: "new@example.com", name: "New", password: "password1" });
    assert.deepEqual(issues(acceptInviteInput, { email: "", name: "", password: "short" }), ["email:invalid_format", "name:too_small", "password:too_small"]);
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

describe("asset inputs", () => {
  const asset = { kind: "machine", name: "Ursus", type: "tractor" };

  test("details default to null for everything that is not given", () => {
    assert.deepEqual(parsed(assetDetailsInput, {}), emptyDetails);
    assert.deepEqual(parsed(assetDetailsInput, { make: "", plate: null, year: null, inspectionDue: null, areaM2: undefined }), emptyDetails);
  });

  test("details keep given values and trim text", () => {
    const given = { make: " Ursus ", model: "C-360", year: 1978, plate: " WX 12345 ", vin: "VIN123", inspectionDue: "2027-05-01", insuranceDue: "2027-06-30", serviceDue: "2027-12-31", address: " Field 3 ", areaM2: 120.5 };
    assert.deepEqual(parsed(assetDetailsInput, given), { ...given, make: "Ursus", plate: "WX 12345", address: "Field 3" });
  });

  test("production year is a whole number from 1900 to 2100", () => {
    for (const year of [1900, 2015, 2100]) assert.equal(parsed(assetDetailsInput, { year }).year, year);
    assert.deepEqual(issues(assetDetailsInput, { year: 1899 }), ["year:too_small"]);
    assert.deepEqual(issues(assetDetailsInput, { year: 2101 }), ["year:too_big"]);
    assert.deepEqual(issues(assetDetailsInput, { year: 2015.5 }), ["year:invalid_type"]);
    assert.deepEqual(issues(assetDetailsInput, { year: "2015" }), ["year:invalid_type"]);
  });

  test("text details have length limits: make and model 80, plate 20, VIN 40, address 300", () => {
    assert.deepEqual(issues(assetDetailsInput, { make: chars(80), model: chars(80), plate: chars(20), vin: chars(40), address: chars(300) }), []);
    assert.deepEqual(issues(assetDetailsInput, { make: chars(81), model: chars(81), plate: chars(21), vin: chars(41), address: chars(301) }), ["make:too_big", "model:too_big", "plate:too_big", "vin:too_big", "address:too_big"]);
  });

  test("deadlines must be written as YYYY-MM-DD", () => {
    for (const bad of ["2027-5-1", "01.05.2027", "2027/05/01", "2027-05-01T10:00:00Z", "tomorrow"]) {
      assert.deepEqual(issues(assetDetailsInput, { inspectionDue: bad, insuranceDue: bad, serviceDue: bad }), ["inspectionDue:invalid_format", "insuranceDue:invalid_format", "serviceDue:invalid_format"], bad);
    }
  });

  test("area is between 0 and 10 000 000 m² and may be fractional", () => {
    for (const areaM2 of [0, 0.5, 1e7]) assert.equal(parsed(assetDetailsInput, { areaM2 }).areaM2, areaM2);
    assert.deepEqual(issues(assetDetailsInput, { areaM2: -0.1 }), ["areaM2:too_small"]);
    assert.deepEqual(issues(assetDetailsInput, { areaM2: 1e7 + 1 }), ["areaM2:too_big"]);
  });

  test("an asset defaults to operational, no parent, no notes and empty details", () => {
    assert.deepEqual(parsed(assetInput, asset), { ...asset, status: "operational", parentId: null, notes: null, details: emptyDetails });
  });

  test("an asset accepts every kind and status, and rejects unknown ones", () => {
    for (const kind of assetKinds) for (const status of assetStatuses) assert.deepEqual(issues(assetInput, { ...asset, kind, status }), []);
    assert.deepEqual(issues(assetInput, { ...asset, kind: "boat", status: "broken" }), ["kind:invalid_value", "status:invalid_value"]);
  });

  test("an asset requires kind, name and type", () => {
    assert.deepEqual(issues(assetInput, {}), ["kind:invalid_value", "name:invalid_type", "type:invalid_type"]);
    assert.deepEqual(issues(assetInput, { ...asset, name: " ", type: "" }), ["name:too_small", "type:too_small"]);
  });

  test("an asset limits name to 120, type to 40 and notes to 5000 characters", () => {
    assert.deepEqual(issues(assetInput, { ...asset, name: chars(120), type: chars(40), notes: chars(5000) }), []);
    assert.deepEqual(issues(assetInput, { ...asset, name: chars(121), type: chars(41), notes: chars(5001) }), ["name:too_big", "type:too_big", "notes:too_big"]);
  });

  test("an asset reports invalid details under the details path", () => {
    assert.deepEqual(issues(assetInput, { ...asset, details: { year: 1800, plate: chars(21) } }), ["details.year:too_small", "details.plate:too_big"]);
  });

  test("an asset keeps its parent and fills in missing details", () => {
    const result = parsed(assetInput, { ...asset, parentId: "a1", details: { year: 2015 } });
    assert.equal(result.parentId, "a1");
    assert.deepEqual(result.details, { ...emptyDetails, year: 2015 });
  });

  test("a meter reading is hours or km, between 0 and 100 000 000, on a YYYY-MM-DD day", () => {
    for (const kind of meterKinds) assert.deepEqual(parsed(meterReadingInput, { kind, value: 0, recordedAt: "2027-01-05" }), { kind, value: 0, recordedAt: "2027-01-05", note: null });
    assert.deepEqual(parsed(meterReadingInput, { kind: "hours", value: 1234.5, recordedAt: "2027-01-05", note: " after service " }).note, "after service");
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1e8, recordedAt: "2027-01-05" }), []);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1e8 + 1, recordedAt: "2027-01-05" }), ["value:too_big"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "miles", value: -1, recordedAt: "" }), ["kind:invalid_value", "value:too_small", "recordedAt:invalid_format"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: "12", recordedAt: null }), ["value:invalid_type", "recordedAt:invalid_type"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1, recordedAt: "2027-01-05", note: chars(301) }), ["note:too_big"]);
  });

  test("linking a contact to an asset needs the contact id; the role is optional, up to 80 characters", () => {
    assert.deepEqual(parsed(assetContactInput, { contactId: "c1" }), { contactId: "c1", role: null });
    assert.deepEqual(parsed(assetContactInput, { contactId: "c1", role: " Mechanic " }), { contactId: "c1", role: "Mechanic" });
    assert.deepEqual(issues(assetContactInput, { contactId: "", role: chars(81) }), ["contactId:too_small", "role:too_big"]);
    assert.deepEqual(issues(assetContactInput, { contactId: chars(65) }), ["contactId:too_big"]);
  });
});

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

describe("workDayInput", () => {
  test("a day is a working day unless said otherwise", () => {
    assert.deepEqual(parsed(workDayInput, { minutes: 480 }), { kind: "work", minutes: 480, note: null });
  });

  test("a working day needs 1 to 1440 whole minutes", () => {
    assert.deepEqual(parsed(workDayInput, { kind: "work", minutes: 1 }), { kind: "work", minutes: 1, note: null });
    assert.deepEqual(parsed(workDayInput, { kind: "work", minutes: 1440, note: " harvest " }), { kind: "work", minutes: 1440, note: "harvest" });
    assert.deepEqual(issues(workDayInput, {}), ["minutes:too_small"]);
    assert.deepEqual(issues(workDayInput, { kind: "work", minutes: 0 }), ["minutes:too_small"]);
    assert.deepEqual([...new Set(issues(workDayInput, { kind: "work", minutes: -5 }))], ["minutes:too_small"]);
    assert.deepEqual(issues(workDayInput, { kind: "work", minutes: 1441 }), ["minutes:too_big"]);
    assert.deepEqual(issues(workDayInput, { kind: "work", minutes: 7.5 }), ["minutes:invalid_type"]);
  });

  test("the missing-hours issue says the minimum is 1, so the form can show a helpful message", () => {
    const result = workDayInput.safeParse({ kind: "work" });
    assert.equal(result.success, false);
    const [issue] = result.error!.issues;
    assert.deepEqual({ path: issue!.path, code: issue!.code, minimum: "minimum" in issue! ? issue.minimum : undefined }, { path: ["minutes"], code: "too_small", minimum: 1 });
  });

  test("a day of leave needs no hours and never keeps any", () => {
    assert.deepEqual(parsed(workDayInput, { kind: "vacation" }), { kind: "vacation", minutes: 0, note: null });
    assert.deepEqual(parsed(workDayInput, { kind: "sick", minutes: 480, note: " flu " }), { kind: "sick", minutes: 0, note: "flu" });
  });

  test("rejects unknown kinds and notes over 300 characters", () => {
    assert.deepEqual(issues(workDayInput, { kind: "holiday", minutes: 60 }), ["kind:invalid_value"]);
    assert.deepEqual(issues(workDayInput, { minutes: 60, note: chars(301) }), ["note:too_big"]);
  });
});

describe("absenceInput", () => {
  const absence = { userId: "u1", kind: "vacation", from: "2027-01-04", to: "2027-01-08" };

  test("skips weekends unless told otherwise", () => {
    assert.deepEqual(parsed(absenceInput, absence), { ...absence, weekdaysOnly: true, note: null });
    assert.deepEqual(parsed(absenceInput, { ...absence, kind: "sick", weekdaysOnly: false, note: " flu " }), { ...absence, kind: "sick", weekdaysOnly: false, note: "flu" });
  });

  test("leave is vacation or sick, never a working day", () => {
    assert.deepEqual(issues(absenceInput, { ...absence, kind: "work" }), ["kind:invalid_value"]);
  });

  test("requires the person and both days as YYYY-MM-DD", () => {
    assert.deepEqual(issues(absenceInput, {}), ["userId:invalid_type", "kind:invalid_value", "from:invalid_type", "to:invalid_type"]);
    assert.deepEqual(issues(absenceInput, { ...absence, userId: "", from: "4.01.2027", to: "" }), ["userId:too_small", "from:invalid_format", "to:invalid_format"]);
  });
});

describe("noteInput", () => {
  test("an empty note is private, unlinked and has an empty body", () => {
    assert.deepEqual(parsed(noteInput, {}), { title: null, body: "", shared: false, ticketId: null, assetId: null, contactId: null });
  });

  test("keeps links and trims text", () => {
    assert.deepEqual(parsed(noteInput, { title: " Seeds ", body: "  order by Friday \n", shared: true, ticketId: "t1", assetId: "a1", contactId: "c1" }), { title: "Seeds", body: "order by Friday", shared: true, ticketId: "t1", assetId: "a1", contactId: "c1" });
    assert.deepEqual(parsed(noteInput, { title: "", ticketId: null }), { title: null, body: "", shared: false, ticketId: null, assetId: null, contactId: null });
  });

  test("limits the title to 200 and the body to 20 000 characters", () => {
    assert.deepEqual(issues(noteInput, { title: chars(200), body: chars(20000) }), []);
    assert.deepEqual(issues(noteInput, { title: chars(201), body: chars(20001) }), ["title:too_big", "body:too_big"]);
  });
});

describe("contactInput", () => {
  const blank = { company: null, category: "other", phone: null, phone2: null, email: null, address: null, website: null, notes: null };

  test("a contact only needs a name; the category defaults to other", () => {
    assert.deepEqual(parsed(contactInput, { name: " Jan Kowalski " }), { name: "Jan Kowalski", ...blank });
  });

  test("an empty or missing e-mail becomes null; a given one is normalised", () => {
    assert.equal(parsed(contactInput, { name: "Jan", email: "" }).email, null);
    assert.equal(parsed(contactInput, { name: "Jan", email: null }).email, null);
    assert.equal(parsed(contactInput, { name: "Jan", email: " Jan@Example.PL " }).email, "jan@example.pl");
    assert.deepEqual(issues(contactInput, { name: "Jan", email: "jan(at)example.pl" }), ["email:invalid_format"]);
  });

  test("accepts every contact category and rejects unknown ones", () => {
    for (const category of contactCategories) assert.equal(parsed(contactInput, { name: "Jan", category }).category, category);
    assert.deepEqual(issues(contactInput, { name: "Jan", category: "boss" }), ["category:invalid_value"]);
  });

  test("limits name and company to 120, phones to 40, address and website to 300, notes to 5000 characters", () => {
    assert.deepEqual(issues(contactInput, { name: chars(120), company: chars(120), phone: chars(40), phone2: chars(40), address: chars(300), website: chars(300), notes: chars(5000) }), []);
    assert.deepEqual(issues(contactInput, { name: chars(121), company: chars(121), phone: chars(41), phone2: chars(41), address: chars(301), website: chars(301), notes: chars(5001) }), [
      "name:too_big",
      "company:too_big",
      "phone:too_big",
      "phone2:too_big",
      "address:too_big",
      "website:too_big",
      "notes:too_big",
    ]);
    assert.deepEqual(issues(contactInput, {}), ["name:invalid_type"]);
  });
});

describe("fileUpdateInput", () => {
  test("accepts every file tag with an optional caption up to 300 characters", () => {
    for (const tag of fileTags) assert.deepEqual(parsed(fileUpdateInput, { tag }), { tag, caption: null });
    assert.deepEqual(parsed(fileUpdateInput, { tag: "before", caption: " Left side " }), { tag: "before", caption: "Left side" });
    assert.deepEqual(issues(fileUpdateInput, { tag: "before", caption: chars(301) }), ["caption:too_big"]);
  });

  test("rejects a missing or unknown tag", () => {
    assert.deepEqual(issues(fileUpdateInput, { tag: "cover" }), ["tag:invalid_value"]);
    assert.deepEqual(issues(fileUpdateInput, { caption: "x" }), ["tag:invalid_value"]);
  });
});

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
