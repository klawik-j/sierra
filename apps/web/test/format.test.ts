import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";
import { dayStr, dueState, minutesToHours, parseHours, todayStr } from "../src/core/format";
import { localeOf } from "./helpers";

/** Freezes "now" at a wall-clock time in whatever time zone the tests run in. */
const freeze = (year: number, month: number, day: number, hour = 12, minute = 0, second = 0, ms = 0) => mock.timers.enable({ apis: ["Date"], now: new Date(year, month - 1, day, hour, minute, second, ms) });
/** Tuesday 15 June 2027, noon. */
const freezeMidJune = () => freeze(2027, 6, 15);
const isoAgo = (ms: number) => new Date(Date.now() - ms).toISOString();

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

afterEach(() => mock.timers.reset());

describe("parseHours", () => {
  const accepted: [text: string, minutes: number][] = [
    ["8", 480],
    ["7,5", 450],
    ["7.5", 450],
    ["7:30", 450],
    ["8h", 480],
    [" 8 H ", 480],
    ["8 h", 480],
    ["7,5h", 450],
    ["7:30 h", 450],
    ["  7.5  ", 450],
    ["0", 0],
    ["0:00", 0],
    ["0:05", 5],
    ["0,25", 15],
    [".5", 30],
    ["1,33", 80],
    ["0.01", 1],
    ["12:59", 779],
    ["24", 1440],
  ];
  for (const [text, minutes] of accepted) {
    test(`reads ${JSON.stringify(text)} as ${minutes} minutes`, () => {
      assert.equal(parseHours(text), minutes);
    });
  }

  const rejected = ["", "   ", "h", "abc", "-1", "-0,5", "7:60", "7:5", "7:300", "100:00", ":30", "7:", "7;30", "1,5,5", "7.5.1", "8hh", "8 hours", "1e400", "Infinity", "NaN", "osiem"];
  for (const text of rejected) {
    test(`does not read ${JSON.stringify(text)} as a duration`, () => {
      assert.equal(parseHours(text), null);
    });
  }
});

describe("minutesToHours", () => {
  const cases: [minutes: number | null, text: string][] = [
    [null, ""],
    [0, "0"],
    [480, "8"],
    [450, "7.5"],
    [90, "1.5"],
    [15, "0.25"],
    [50, "0.83"],
    [20, "0.33"],
    [5, "0.08"],
    [1440, "24"],
  ];
  for (const [minutes, text] of cases) {
    test(`shows ${minutes === null ? "no value" : `${minutes} minutes`} as ${JSON.stringify(text)}`, () => {
      assert.equal(minutesToHours(minutes), text);
    });
  }

  test("what it shows is read back by parseHours as the same minutes, for every estimate a ticket can have", () => {
    const changed: number[] = [];
    for (let minutes = 0; minutes <= 100000; minutes++) if (parseHours(minutesToHours(minutes)) !== minutes) changed.push(minutes);
    assert.deepEqual(changed, []);
  });
});

describe("dueState", () => {
  const cases: [day: string, state: string, days: number][] = [
    ["2026-06-15", "overdue", -365],
    ["2027-06-01", "overdue", -14],
    ["2027-06-14", "overdue", -1],
    ["2027-06-15", "today", 0],
    ["2027-06-16", "soon", 1],
    ["2027-06-17", "soon", 2],
    ["2027-06-18", "later", 3],
    ["2027-07-15", "later", 30],
    ["2028-06-15", "later", 366],
  ];
  for (const [day, state, days] of cases) {
    test(`on 15 June, ${day} is ${state} (${days} days)`, () => {
      freezeMidJune();
      assert.deepEqual(dueState(day), { state, days });
    });
  }

  test("counts calendar days, whatever the time of day", () => {
    for (const [hour, minute, second, ms] of [
      [0, 0, 0, 0],
      [23, 59, 59, 999],
    ] as const) {
      freeze(2027, 6, 15, hour, minute, second, ms);
      assert.deepEqual(dueState("2027-06-14"), { state: "overdue", days: -1 });
      assert.deepEqual(dueState("2027-06-15"), { state: "today", days: 0 });
      assert.deepEqual(dueState("2027-06-16"), { state: "soon", days: 1 });
      mock.timers.reset();
    }
  });

  test("counts calendar days across a daylight-saving change", () => {
    freeze(2027, 3, 27, 23, 30);
    assert.deepEqual(dueState("2027-03-28"), { state: "soon", days: 1 });
    assert.deepEqual(dueState("2027-03-29"), { state: "soon", days: 2 });
    mock.timers.reset();
    freeze(2027, 10, 31, 0, 30);
    assert.deepEqual(dueState("2027-11-01"), { state: "soon", days: 1 });
    assert.deepEqual(dueState("2027-10-30"), { state: "overdue", days: -1 });
  });

  test("soonDays widens or narrows what counts as soon", () => {
    freezeMidJune();
    assert.deepEqual(dueState("2027-06-29", 14), { state: "soon", days: 14 });
    assert.deepEqual(dueState("2027-06-30", 14), { state: "later", days: 15 });
    assert.deepEqual(dueState("2027-06-16", 0), { state: "later", days: 1 });
    assert.deepEqual(dueState("2027-06-15", 0), { state: "today", days: 0 });
    assert.deepEqual(dueState("2027-06-14", 14), { state: "overdue", days: -1 });
  });
});

describe("todayStr", () => {
  test("is the local calendar day, also just after and just before midnight", () => {
    freezeMidJune();
    assert.equal(todayStr(), "2027-06-15");
    mock.timers.reset();
    freeze(2027, 1, 1, 0, 0, 0, 0);
    assert.equal(todayStr(), "2027-01-01");
    mock.timers.reset();
    freeze(2027, 12, 31, 23, 59, 59, 999);
    assert.equal(todayStr(), "2027-12-31");
  });

  test("offsets by whole days, across month and year ends", () => {
    freezeMidJune();
    assert.equal(todayStr(0), "2027-06-15");
    assert.equal(todayStr(1), "2027-06-16");
    assert.equal(todayStr(7), "2027-06-22");
    assert.equal(todayStr(-1), "2027-06-14");
    assert.equal(todayStr(-15), "2027-05-31");
    assert.equal(todayStr(16), "2027-07-01");
    mock.timers.reset();
    freeze(2027, 12, 31);
    assert.equal(todayStr(1), "2028-01-01");
    mock.timers.reset();
    freeze(2028, 2, 28);
    assert.equal(todayStr(1), "2028-02-29");
    assert.equal(todayStr(2), "2028-03-01");
  });

  /** Runs `check` in `timeZone` with the clock stopped at that local date and time, whatever zone the tests run in. */
  function at(timeZone: string, [year, month, day, hour, minute]: [number, number, number, number, number], check: () => void) {
    const zoneBefore = process.env.TZ;
    process.env.TZ = timeZone;
    try {
      freeze(year, month, day, hour, minute);
      check();
    } finally {
      mock.timers.reset();
      if (zoneBefore === undefined) delete process.env.TZ;
      else process.env.TZ = zoneBefore;
    }
  }

  test("offsets by calendar days when the clocks go forward: the day in between has 23 hours", () => {
    // Europe/Warsaw: Sunday 28 March 2027 is one hour short.
    at("Europe/Warsaw", [2027, 3, 27, 23, 30], () => {
      assert.deepEqual([todayStr(), todayStr(1), todayStr(2), todayStr(7)], ["2027-03-27", "2027-03-28", "2027-03-29", "2027-04-03"]);
    });
    at("Europe/Warsaw", [2027, 3, 29, 0, 30], () => {
      assert.deepEqual([todayStr(-1), todayStr(-2), todayStr(-7)], ["2027-03-28", "2027-03-27", "2027-03-22"]);
    });
    // New York changes two weeks earlier, on Sunday 14 March 2027.
    at("America/New_York", [2027, 3, 13, 23, 30], () => {
      assert.deepEqual([todayStr(1), todayStr(7)], ["2027-03-14", "2027-03-20"]);
    });
  });

  test("offsets by calendar days when the clocks go back: the day in between has 25 hours", () => {
    // Europe/Warsaw: Sunday 31 October 2027 is one hour long.
    at("Europe/Warsaw", [2027, 10, 31, 0, 30], () => {
      assert.deepEqual([todayStr(), todayStr(1), todayStr(2), todayStr(7)], ["2027-10-31", "2027-11-01", "2027-11-02", "2027-11-07"]);
    });
    at("Europe/Warsaw", [2027, 10, 31, 23, 30], () => {
      assert.deepEqual([todayStr(-1), todayStr(-7)], ["2027-10-30", "2027-10-24"]);
    });
  });
});

describe("dayStr", () => {
  test("writes a date's local calendar day as YYYY-MM-DD", () => {
    assert.equal(dayStr(new Date(2027, 0, 5)), "2027-01-05");
    assert.equal(dayStr(new Date(2027, 11, 31, 23, 59, 59)), "2027-12-31");
    assert.equal(dayStr(new Date(2028, 1, 29, 0, 0, 0)), "2028-02-29");
    assert.equal(dayStr(new Date(987, 9, 3)), "0987-10-03");
  });
});

describe("useFmt", () => {
  const pl = () => localeOf("pl").fmt;
  const en = () => localeOf("en").fmt;

  test("day leaves the year out for days of the current year", () => {
    freezeMidJune();
    assert.equal(pl().day("2027-06-15"), "15 cze");
    assert.equal(en().day("2027-06-15"), "15 Jun");
    assert.equal(pl().day("2027-01-01"), "1 sty");
    assert.equal(en().day("2027-12-31"), "31 Dec");
  });

  test("day shows the year for days of another year", () => {
    freezeMidJune();
    assert.equal(pl().day("2026-12-31"), "31 gru 2026");
    assert.equal(en().day("2026-12-31"), "31 Dec 2026");
    assert.equal(pl().day("2028-01-01"), "1 sty 2028");
    assert.equal(en().day("2028-01-01"), "1 Jan 2028");
  });

  test("day also accepts a timestamp and shows its local day", () => {
    freezeMidJune();
    const evening = new Date(2027, 2, 3, 23, 30).toISOString();
    assert.equal(pl().day(evening), "3 mar");
    assert.equal(en().day(evening), "3 Mar");
  });

  test("dateTime shows local 24-hour time, with the year only for another year", () => {
    freezeMidJune();
    const thisYear = new Date(2027, 5, 15, 10, 30).toISOString();
    const lastYear = new Date(2026, 0, 5, 8, 5).toISOString();
    const lateEvening = new Date(2027, 10, 2, 23, 59).toISOString();
    assert.equal(pl().dateTime(thisYear), "15 cze, 10:30");
    assert.equal(en().dateTime(thisYear), "15 Jun, 10:30");
    assert.equal(pl().dateTime(lastYear), "5 sty 2026, 08:05");
    assert.equal(en().dateTime(lastYear), "5 Jan 2026, 08:05");
    assert.equal(pl().dateTime(lateEvening), "2 lis, 23:59");
    assert.equal(en().dateTime(lateEvening), "2 Nov, 23:59");
  });

  test("ago says just now for the first minute, then how long ago", () => {
    freezeMidJune();
    const cases: [ms: number, pl: string, en: string][] = [
      [0, "przed chwilą", "just now"],
      [59 * SECOND + 999, "przed chwilą", "just now"],
      [5 * MINUTE, "5 minut temu", "5 minutes ago"],
      [2 * HOUR, "2 godziny temu", "2 hours ago"],
      [3 * DAY, "3 dni temu", "3 days ago"],
    ];
    for (const [ms, inPolish, inEnglish] of cases) {
      assert.equal(pl().ago(isoAgo(ms)), inPolish);
      assert.equal(en().ago(isoAgo(ms)), inEnglish);
    }
    assert.equal(en().ago(isoAgo(MINUTE)), "1 minute ago");
  });

  test("ago treats a timestamp slightly in the future (clock skew) as just now", () => {
    freezeMidJune();
    assert.equal(pl().ago(isoAgo(-30 * SECOND)), "przed chwilą");
    assert.equal(en().ago(isoAgo(-30 * SECOND)), "just now");
  });

  test("minutes shows hours and minutes, leaving out the part that is zero", () => {
    const cases: [minutes: number, text: string][] = [
      [0, "0 min"],
      [1, "1 min"],
      [45, "45 min"],
      [59, "59 min"],
      [60, "1 h"],
      [61, "1 h 1 min"],
      [90, "1 h 30 min"],
      [480, "8 h"],
      [1439, "23 h 59 min"],
      [6000, "100 h"],
    ];
    for (const [minutes, text] of cases) {
      assert.equal(pl().minutes(minutes), text);
      assert.equal(en().minutes(minutes), text);
    }
  });

  test("due counts the days after the deadline", () => {
    freezeMidJune();
    assert.equal(pl().due("2027-06-14"), "1 dzień po terminie");
    assert.equal(pl().due("2027-06-12"), "3 dni po terminie");
    assert.equal(pl().due("2027-06-10"), "5 dni po terminie");
    assert.equal(en().due("2027-06-14"), "1 day overdue");
    assert.equal(en().due("2027-06-12"), "3 days overdue");
  });

  test("due names today and tomorrow, and shows the date from the day after", () => {
    freezeMidJune();
    assert.equal(pl().due("2027-06-15"), "Dziś");
    assert.equal(en().due("2027-06-15"), "Today");
    assert.equal(pl().due("2027-06-16"), "Jutro");
    assert.equal(en().due("2027-06-16"), "Tomorrow");
    assert.equal(pl().due("2027-06-17"), "17 cze");
    assert.equal(en().due("2027-06-17"), "17 Jun");
    assert.equal(pl().due("2028-01-02"), "2 sty 2028");
    assert.equal(en().due("2028-01-02"), "2 Jan 2028");
  });

  test("due follows the calendar at the turn of the year", () => {
    freeze(2027, 12, 31, 23, 59);
    assert.equal(pl().due("2028-01-01"), "Jutro");
    assert.equal(pl().due("2027-12-30"), "1 dzień po terminie");
    assert.equal(en().due("2028-01-02"), "2 Jan 2028");
  });

  test("range of a single day is that day", () => {
    freezeMidJune();
    assert.equal(pl().range("2027-11-25", "2027-11-25"), "25 lis");
    assert.equal(en().range("2026-11-25", "2026-11-25"), "25 Nov 2026");
  });

  test("range within one month names the month once", () => {
    freezeMidJune();
    assert.equal(pl().range("2027-12-21", "2027-12-31"), "21–31 gru");
    assert.equal(en().range("2027-12-21", "2027-12-31"), "21–31 Dec");
    assert.equal(pl().range("2026-12-21", "2026-12-31"), "21–31 gru 2026");
    assert.equal(en().range("2026-12-01", "2026-12-02"), "1–2 Dec 2026");
  });

  test("range across months names both", () => {
    freezeMidJune();
    assert.equal(pl().range("2027-05-30", "2027-06-02"), "30 maj – 2 cze");
    assert.equal(en().range("2027-05-30", "2027-06-02"), "30 May – 2 Jun");
  });

  test("range across years shows the year of the days outside the current one", () => {
    freezeMidJune();
    assert.equal(pl().range("2027-12-21", "2028-01-02"), "21 gru – 2 sty 2028");
    assert.equal(en().range("2027-12-21", "2028-01-02"), "21 Dec – 2 Jan 2028");
    assert.equal(pl().range("2026-12-21", "2027-01-02"), "21 gru 2026 – 2 sty");
    assert.equal(en().range("2025-12-21", "2026-01-02"), "21 Dec 2025 – 2 Jan 2026");
  });

  test("range keeps the same month of two different years apart", () => {
    freezeMidJune();
    assert.equal(pl().range("2026-06-10", "2027-06-12"), "10 cze 2026 – 12 cze");
    assert.equal(en().range("2026-06-10", "2027-06-12"), "10 Jun 2026 – 12 Jun");
  });

  test("number groups thousands the way each language does", () => {
    const cases: [n: number, pl: string, en: string][] = [
      [0, "0", "0"],
      [999, "999", "999"],
      [1234, "1234", "1,234"],
      [12345, "12\u00a0345", "12,345"],
      [1234567.5, "1\u00a0234\u00a0567,5", "1,234,567.5"],
      [-2.25, "-2,25", "-2.25"],
    ];
    for (const [n, inPolish, inEnglish] of cases) {
      assert.equal(pl().number(n), inPolish);
      assert.equal(en().number(n), inEnglish);
    }
  });

  test("hours shows minutes as decimal hours with at most two decimals and no grouping", () => {
    const cases: [minutes: number, pl: string, en: string][] = [
      [0, "0", "0"],
      [480, "8", "8"],
      [450, "7,5", "7.5"],
      [15, "0,25", "0.25"],
      [50, "0,83", "0.83"],
      [5, "0,08", "0.08"],
      [600000, "10000", "10000"],
    ];
    for (const [minutes, inPolish, inEnglish] of cases) {
      assert.equal(pl().hours(minutes), inPolish);
      assert.equal(en().hours(minutes), inEnglish);
    }
  });

  test("hours shown in either language are read back by parseHours as the same minutes, for every minute of a day", () => {
    for (const fmt of [pl(), en()]) {
      const changed: number[] = [];
      for (let minutes = 0; minutes <= 24 * 60; minutes++) if (parseHours(fmt.hours(minutes)) !== minutes) changed.push(minutes);
      assert.deepEqual(changed, []);
    }
  });

  test("pattern formats a date in the user's language", () => {
    const date = new Date(2027, 5, 15);
    assert.equal(pl().pattern(date, "EEEE, d MMMM"), "wtorek, 15 czerwca");
    assert.equal(en().pattern(date, "EEEE, d MMMM"), "Tuesday, 15 June");
    assert.equal(pl().pattern(date, "LLLL yyyy"), "czerwiec 2027");
    assert.equal(en().pattern(date, "LLLL yyyy"), "June 2027");
  });
});
