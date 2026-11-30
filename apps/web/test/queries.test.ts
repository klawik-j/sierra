import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ValidationIssue } from "@sierra/shared";
import { en as enDict } from "../src/core/i18n/en";
import { pl as plDict } from "../src/core/i18n/pl";
import { ApiError } from "../src/core/api";
import type { TFn } from "../src/core/i18n";
import { errorText } from "../src/core/queries";
import { fakeT, localeOf } from "./helpers";

/** Like the real `t`: translates only what it knows (here every key but `unknown`) and returns other keys as they are. */
const tWithout =
  (...unknown: string[]): TFn =>
  (key, vars) =>
    unknown.includes(key) ? key : `<${fakeT(key, vars)}>`;
const t = tWithout();

const yearIssue: ValidationIssue = { path: "details.year", code: "too_small", origin: "number", minimum: 1900 };
const titleIssue: ValidationIssue = { path: "title", code: "too_small", origin: "string", minimum: 1 };

describe("errorText", () => {
  test("a validation error names the rejected fields with the form's labels", () => {
    const err = new ApiError(400, "validation", "Invalid input", [yearIssue]);
    assert.equal(errorText(t, err, { "details.year": "Year" }), 'Year: <invalid.min{"n":1900}>');
  });

  test("a validation error without form labels names well-known fields", () => {
    const err = new ApiError(400, "validation", "Invalid input", [titleIssue]);
    assert.equal(errorText(t, err), "<ticket.title>: <invalid.required>");
  });

  test("a validation error whose fields cannot be named gets the general validation message", () => {
    assert.equal(errorText(t, new ApiError(400, "validation", "Invalid input", [yearIssue])), "<err.validation>");
    assert.equal(errorText(t, new ApiError(400, "validation", "Invalid input")), "<err.validation>");
  });

  test("issues on a non-validation error are not shown", () => {
    assert.equal(errorText(t, new ApiError(403, "forbidden", "Not allowed", [titleIssue])), "<err.forbidden>");
  });

  test("a known error code is translated", () => {
    assert.equal(errorText(t, new ApiError(403, "forbidden", "Not allowed")), "<err.forbidden>");
    assert.equal(errorText(t, new ApiError(0, "offline", "No connection")), "<err.offline>");
  });

  test("an unknown error code shows the server's message", () => {
    assert.equal(errorText(tWithout("err.teapot"), new ApiError(418, "teapot", "I am a teapot")), "I am a teapot");
  });

  test("anything that is not an API error gets the generic message", () => {
    for (const err of [new Error("boom"), new TypeError("x is undefined"), "boom", { code: "forbidden" }, null, undefined]) assert.equal(errorText(t, err), "<err.server_error>");
  });

  test("with the real dictionaries: known codes are translated, unknown ones show the server's message", () => {
    const pl = localeOf("pl").t;
    const en = localeOf("en").t;
    assert.equal(errorText(pl, new ApiError(403, "forbidden", "Not allowed")), plDict["err.forbidden"]);
    assert.equal(errorText(en, new ApiError(403, "forbidden", "Not allowed")), enDict["err.forbidden"]);
    assert.equal(errorText(en, new ApiError(0, "offline", "No connection")), enDict["err.offline"]);
    assert.equal(errorText(pl, new ApiError(418, "teapot", "I am a teapot")), "I am a teapot");
    assert.equal(errorText(en, new Error("boom")), enDict["err.server_error"]);
    assert.equal(errorText(en, new ApiError(400, "validation", "Invalid input", [titleIssue])), `${enDict["ticket.title"]}: ${enDict["invalid.required"]}`);
  });
});
