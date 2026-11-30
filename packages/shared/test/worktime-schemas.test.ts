import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { absenceInput, workDayInput } from "../src/features/worktime/schemas";
import { chars, issues, parsed } from "./helpers";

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
