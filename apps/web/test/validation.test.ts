import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ValidationIssue } from "@sierra/shared";
import { ApiError } from "../src/core/api";
import { describeIssues, issuesOf, issueText, toFieldErrors } from "../src/core/validation";
import { fakeT } from "./helpers";

describe("issueText", () => {
  const cases: [rule: string, issue: ValidationIssue, text: string][] = [
    ["a malformed e-mail", { path: "contact", code: "invalid_format", format: "email" }, "invalid.email"],
    ["anything wrong with a field called email", { path: "email", code: "too_small", origin: "string", minimum: 1 }, "invalid.email"],
    ["anything wrong with a nested field called email", { path: "contact.email", code: "invalid_type" }, "invalid.email"],
    ["an empty required text", { path: "name", code: "too_small", origin: "string", minimum: 1 }, "invalid.required"],
    ["a text that is too short", { path: "password", code: "too_small", origin: "string", minimum: 8 }, 'invalid.minLength{"n":8}'],
    ["a text that is too short without a known minimum", { path: "password", code: "too_small", origin: "string" }, 'invalid.minLength{"n":0}'],
    ["a text that is too long", { path: "name", code: "too_big", origin: "string", maximum: 120 }, 'invalid.maxLength{"n":120}'],
    ["a text that is too long without a known maximum", { path: "name", code: "too_big", origin: "string" }, 'invalid.maxLength{"n":0}'],
    ["a number that is too small", { path: "details.year", code: "too_small", origin: "number", minimum: 1900 }, 'invalid.min{"n":1900}'],
    ["a number below a minimum of zero", { path: "value", code: "too_small", origin: "number", minimum: 0 }, 'invalid.min{"n":0}'],
    ["a number that is too small without a known minimum", { path: "value", code: "too_small", origin: "number" }, "invalid.value"],
    ["a list with too many items", { path: "labels", code: "too_big", origin: "array", maximum: 10 }, 'invalid.maxItems{"n":10}'],
    ["a list with too many items without a known maximum", { path: "labels", code: "too_big", origin: "array" }, 'invalid.maxItems{"n":0}'],
    ["a number that is too big", { path: "minutes", code: "too_big", origin: "number", maximum: 1440 }, 'invalid.max{"n":1440}'],
    ["a number that is too big without a known maximum", { path: "minutes", code: "too_big", origin: "number" }, "invalid.value"],
    ["a wrong format", { path: "dueDate", code: "invalid_format", format: "regex" }, "invalid.format"],
    ["a wrong type", { path: "details.year", code: "invalid_type" }, "invalid.value"],
    ["a value outside the allowed set", { path: "status", code: "invalid_value" }, "invalid.value"],
    ["a field that merely ends with the letters email", { path: "webmail", code: "invalid_type" }, "invalid.value"],
  ];
  for (const [rule, issue, text] of cases) {
    test(`${rule} reads ${text}`, () => {
      assert.equal(issueText(fakeT, issue), text);
    });
  }
});

describe("issuesOf", () => {
  const issues: ValidationIssue[] = [{ path: "name", code: "too_small", origin: "string", minimum: 1 }];

  test("returns the issues of a validation error", () => {
    assert.deepEqual(issuesOf(new ApiError(400, "validation", "Invalid", issues)), issues);
  });

  test("returns nothing for a validation error without issues", () => {
    assert.deepEqual(issuesOf(new ApiError(400, "validation", "Invalid")), []);
  });

  test("ignores issues attached to any other API error", () => {
    assert.deepEqual(issuesOf(new ApiError(400, "invalid_reference", "Gone", issues)), []);
  });

  test("returns nothing for anything that is not an API error", () => {
    for (const err of [new Error("boom"), { code: "validation", issues }, "validation", null, undefined]) assert.deepEqual(issuesOf(err), []);
  });
});

describe("toFieldErrors", () => {
  test("maps every rejected field to its message", () => {
    assert.deepEqual(
      toFieldErrors(fakeT, [
        { path: "name", code: "too_small", origin: "string", minimum: 1 },
        { path: "details.year", code: "too_big", origin: "number", maximum: 2100 },
      ]),
      { name: "invalid.required", "details.year": 'invalid.max{"n":2100}' },
    );
  });

  test("shows an error on a list item on the list's field", () => {
    assert.deepEqual(toFieldErrors(fakeT, [{ path: "labels.3", code: "too_big", origin: "string", maximum: 30 }]), { labels: 'invalid.maxLength{"n":30}' });
    assert.deepEqual(toFieldErrors(fakeT, [{ path: "items.0.text", code: "too_small", origin: "string", minimum: 1 }]), { "items.text": "invalid.required" });
  });

  test("keeps the first issue of a field", () => {
    assert.deepEqual(
      toFieldErrors(fakeT, [
        { path: "password", code: "too_small", origin: "string", minimum: 8 },
        { path: "password", code: "invalid_format", format: "regex" },
        { path: "checklist.2", code: "too_big", origin: "string", maximum: 300 },
        { path: "checklist", code: "too_big", origin: "array", maximum: 50 },
        { path: "checklist.4", code: "too_small", origin: "string", minimum: 1 },
      ]),
      { password: 'invalid.minLength{"n":8}', checklist: 'invalid.maxLength{"n":300}' },
    );
  });

  test("returns no errors for no issues", () => {
    assert.deepEqual(toFieldErrors(fakeT, []), {});
  });
});

describe("describeIssues", () => {
  const required = (path: string): ValidationIssue => ({ path, code: "too_small", origin: "string", minimum: 1 });

  test("names each rejected field with the form's own label", () => {
    const issues: ValidationIssue[] = [
      { path: "details.year", code: "too_small", origin: "number", minimum: 1900 },
      { path: "details.vin", code: "too_big", origin: "string", maximum: 40 },
    ];
    assert.equal(describeIssues(fakeT, issues, { "details.year": "Year", "details.vin": "VIN" }), 'Year: invalid.min{"n":1900} VIN: invalid.maxLength{"n":40}');
  });

  test("looks up the label of a list item under the list's field", () => {
    assert.equal(describeIssues(fakeT, [required("labels.3")], { labels: "Labels" }), "Labels: invalid.required");
  });

  const fallbacks: [field: string, labelKey: string][] = [
    ["email", "auth.email"],
    ["password", "auth.password"],
    ["current", "settings.currentPassword"],
    ["next", "settings.newPassword"],
    ["name", "field.name"],
    ["orgName", "auth.farmName"],
    ["phone", "contacts.phone"],
    ["ticketPrefix", "settings.ticketPrefix"],
    ["address", "contacts.address"],
    ["title", "ticket.title"],
    ["body", "notes.body"],
    ["text", "ticket.checklist"],
    ["minutes", "ticket.hours"],
    ["date", "ticket.date"],
    ["value", "assets.readingValue"],
    ["recordedAt", "ticket.date"],
    ["color", "settings.color"],
    ["role", "team.role"],
  ];
  for (const [field, labelKey] of fallbacks) {
    test(`without form labels, "${field}" is named with ${labelKey}`, () => {
      const text = field === "email" ? "invalid.email" : "invalid.value";
      assert.equal(describeIssues(fakeT, [{ path: field, code: "invalid_value" }]), `${labelKey}: ${text}`);
    });
  }

  test("a nested field falls back on the label of its last path part", () => {
    assert.equal(describeIssues(fakeT, [required("details.address")]), "contacts.address: invalid.required");
    assert.equal(describeIssues(fakeT, [required("checklist.2.text")]), "ticket.checklist: invalid.required");
  });

  test("the form's label wins over the fallback", () => {
    assert.equal(describeIssues(fakeT, [required("name")], { name: "Machine name" }), "Machine name: invalid.required");
  });

  test("fields that cannot be named are left out", () => {
    assert.equal(describeIssues(fakeT, [required("mystery"), required("title")], { other: "Other" }), "ticket.title: invalid.required");
  });

  test("returns null when no field can be named", () => {
    assert.equal(describeIssues(fakeT, [required("mystery"), required("details.unknown")]), null);
    assert.equal(describeIssues(fakeT, [required("mystery")], { other: "Other" }), null);
    assert.equal(describeIssues(fakeT, []), null);
    assert.equal(describeIssues(fakeT, [], { name: "Name" }), null);
  });

  test("mentions a field once, with its first issue", () => {
    assert.equal(describeIssues(fakeT, [{ path: "password", code: "too_small", origin: "string", minimum: 8 }, { path: "password", code: "invalid_format" }, required("name")]), 'auth.password: invalid.minLength{"n":8} field.name: invalid.required');
  });
});
