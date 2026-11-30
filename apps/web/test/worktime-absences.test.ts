import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { countDays, shiftDay, toPeriods } from "../src/features/worktime/absences";

// June 2027: Mon 14, Tue 15, Wed 16, Thu 17, Fri 18, Sat 19, Sun 20, Mon 21, Tue 22.
const row = (date: string, kind = "vacation", userId = "ann") => ({ userId, date, kind });

describe("toPeriods", () => {
  test("returns nothing for no rows", () => {
    assert.deepEqual(toPeriods([]), []);
  });

  test("a single day of leave is a one-day period", () => {
    assert.deepEqual(toPeriods([row("2027-06-15")]), [{ userId: "ann", kind: "vacation", from: "2027-06-15", to: "2027-06-15", days: 1 }]);
  });

  test("consecutive days merge into one period, whatever order the rows come in", () => {
    assert.deepEqual(toPeriods([row("2027-06-16"), row("2027-06-14"), row("2027-06-17"), row("2027-06-15")]), [{ userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-17", days: 4 }]);
  });

  test("a weekend in between does not split a period and is not counted", () => {
    assert.deepEqual(toPeriods([row("2027-06-17"), row("2027-06-18"), row("2027-06-21"), row("2027-06-22")]), [{ userId: "ann", kind: "vacation", from: "2027-06-17", to: "2027-06-22", days: 4 }]);
  });

  test("weekend days marked as leave are counted", () => {
    assert.deepEqual(toPeriods([row("2027-06-18"), row("2027-06-19"), row("2027-06-20"), row("2027-06-21")]), [{ userId: "ann", kind: "vacation", from: "2027-06-18", to: "2027-06-21", days: 4 }]);
  });

  test("only one weekend day in between still does not split", () => {
    assert.deepEqual(toPeriods([row("2027-06-18"), row("2027-06-20")]), [{ userId: "ann", kind: "vacation", from: "2027-06-18", to: "2027-06-20", days: 2 }]);
  });

  test("a missing weekday splits the period", () => {
    assert.deepEqual(toPeriods([row("2027-06-14"), row("2027-06-15"), row("2027-06-17")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-15", days: 2 },
      { userId: "ann", kind: "vacation", from: "2027-06-17", to: "2027-06-17", days: 1 },
    ]);
  });

  test("a missing weekday next to a weekend splits the period", () => {
    assert.deepEqual(toPeriods([row("2027-06-18"), row("2027-06-22")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-18", to: "2027-06-18", days: 1 },
      { userId: "ann", kind: "vacation", from: "2027-06-22", to: "2027-06-22", days: 1 },
    ]);
    assert.deepEqual(toPeriods([row("2027-06-17"), row("2027-06-21")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-17", to: "2027-06-17", days: 1 },
      { userId: "ann", kind: "vacation", from: "2027-06-21", to: "2027-06-21", days: 1 },
    ]);
  });

  test("periods run across month and year ends", () => {
    // Thu 30 Dec 2027, Fri 31 Dec, (weekend), Mon 3 Jan 2028.
    assert.deepEqual(toPeriods([row("2027-12-30"), row("2027-12-31"), row("2028-01-03")]), [{ userId: "ann", kind: "vacation", from: "2027-12-30", to: "2028-01-03", days: 3 }]);
  });

  test("different people on the same days get separate periods", () => {
    assert.deepEqual(toPeriods([row("2027-06-14", "vacation", "ann"), row("2027-06-14", "vacation", "bob"), row("2027-06-15", "vacation", "ann"), row("2027-06-15", "vacation", "bob")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-15", days: 2 },
      { userId: "bob", kind: "vacation", from: "2027-06-14", to: "2027-06-15", days: 2 },
    ]);
  });

  test("vacation followed directly by sick leave gives two periods", () => {
    assert.deepEqual(toPeriods([row("2027-06-14", "vacation"), row("2027-06-15", "vacation"), row("2027-06-16", "sick"), row("2027-06-17", "sick")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-15", days: 2 },
      { userId: "ann", kind: "sick", from: "2027-06-16", to: "2027-06-17", days: 2 },
    ]);
  });

  test("a sick day in the middle of a vacation splits the vacation", () => {
    assert.deepEqual(toPeriods([row("2027-06-14", "vacation"), row("2027-06-15", "sick"), row("2027-06-16", "vacation")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-14", days: 1 },
      { userId: "ann", kind: "sick", from: "2027-06-15", to: "2027-06-15", days: 1 },
      { userId: "ann", kind: "vacation", from: "2027-06-16", to: "2027-06-16", days: 1 },
    ]);
  });

  test("working days are ignored and split the leave around them", () => {
    assert.deepEqual(toPeriods([row("2027-06-14", "work"), row("2027-06-15", "work")]), []);
    assert.deepEqual(toPeriods([row("2027-06-14"), row("2027-06-15", "work"), row("2027-06-16")]), [
      { userId: "ann", kind: "vacation", from: "2027-06-14", to: "2027-06-14", days: 1 },
      { userId: "ann", kind: "vacation", from: "2027-06-16", to: "2027-06-16", days: 1 },
    ]);
  });

  test("periods are sorted by their first day, across people and kinds", () => {
    const periods = toPeriods([row("2027-06-21", "vacation", "ann"), row("2027-06-16", "sick", "ann"), row("2027-06-14", "vacation", "zoe"), row("2027-06-15", "vacation", "zoe"), row("2027-06-18", "sick", "bob")]);
    assert.deepEqual(
      periods.map((p) => `${p.from} ${p.userId} ${p.kind} ${p.days}`),
      ["2027-06-14 zoe vacation 2", "2027-06-16 ann sick 1", "2027-06-18 bob sick 1", "2027-06-21 ann vacation 1"],
    );
  });

  test("does not reorder or change the rows it is given", () => {
    const rows = [row("2027-06-16"), row("2027-06-14", "work"), row("2027-06-15")];
    const before = structuredClone(rows);
    toPeriods(rows);
    assert.deepEqual(rows, before);
  });
});

describe("countDays", () => {
  const cases: [what: string, from: string, to: string, weekdays: number, all: number][] = [
    ["a single weekday", "2027-06-15", "2027-06-15", 1, 1],
    ["a single Saturday", "2027-06-19", "2027-06-19", 0, 1],
    ["a single Sunday", "2027-06-20", "2027-06-20", 0, 1],
    ["a weekend", "2027-06-19", "2027-06-20", 0, 2],
    ["Monday to Friday", "2027-06-14", "2027-06-18", 5, 5],
    ["Monday to Sunday", "2027-06-14", "2027-06-20", 5, 7],
    ["Friday to Monday", "2027-06-18", "2027-06-21", 2, 4],
    ["Saturday to the next Friday", "2027-06-19", "2027-06-25", 5, 7],
    ["Sunday to the next Sunday", "2027-06-20", "2027-06-27", 5, 8],
    ["two full weeks", "2027-06-14", "2027-06-27", 10, 14],
    ["across the turn of the year", "2027-12-27", "2028-01-09", 10, 14],
    ["February of a leap year", "2028-02-01", "2028-02-29", 21, 29],
    ["the week the clocks go forward in Poland", "2027-03-22", "2027-03-29", 6, 8],
    ["the week the clocks go back in Poland", "2027-10-25", "2027-11-01", 6, 8],
    ["a range that ends before it starts", "2027-06-16", "2027-06-15", 0, 0],
  ];
  for (const [what, from, to, weekdays, all] of cases) {
    test(`${what} (${from} to ${to}) marks ${weekdays} weekdays, or ${all} days with weekends`, () => {
      assert.equal(countDays(from, to, true), weekdays);
      assert.equal(countDays(from, to, false), all);
    });
  }
});

describe("shiftDay", () => {
  const cases: [day: string, by: number, result: string][] = [
    ["2027-06-15", 0, "2027-06-15"],
    ["2027-06-15", 1, "2027-06-16"],
    ["2027-06-15", -1, "2027-06-14"],
    ["2027-06-15", 7, "2027-06-22"],
    ["2027-06-30", 1, "2027-07-01"],
    ["2027-07-01", -1, "2027-06-30"],
    ["2027-12-31", 1, "2028-01-01"],
    ["2028-01-01", -1, "2027-12-31"],
    ["2027-02-28", 1, "2027-03-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2028-03-01", -1, "2028-02-29"],
    ["2027-01-01", 365, "2028-01-01"],
    ["2028-01-01", 366, "2029-01-01"],
    ["2027-01-31", -31, "2026-12-31"],
    // Clocks go forward in Europe/Warsaw on 28 March 2027 and back on 31 October 2027.
    ["2027-03-27", 1, "2027-03-28"],
    ["2027-03-28", 1, "2027-03-29"],
    ["2027-03-29", -1, "2027-03-28"],
    ["2027-03-28", -1, "2027-03-27"],
    ["2027-03-27", 2, "2027-03-29"],
    ["2027-10-30", 1, "2027-10-31"],
    ["2027-10-31", 1, "2027-11-01"],
    ["2027-11-01", -1, "2027-10-31"],
    ["2027-10-31", -1, "2027-10-30"],
    ["2027-10-30", 2, "2027-11-01"],
    // And in America/Los_Angeles on 14 March and 7 November 2027.
    ["2027-03-13", 1, "2027-03-14"],
    ["2027-03-14", 1, "2027-03-15"],
    ["2027-11-07", 1, "2027-11-08"],
    ["2027-11-08", -1, "2027-11-07"],
  ];
  for (const [day, by, result] of cases) {
    test(`${day} shifted by ${by} is ${result}`, () => {
      assert.equal(shiftDay(day, by), result);
    });
  }
});
