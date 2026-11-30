import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { day, signIn, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, adminA: Client, workerA: Client, ownerB: Client;
let orgA: string, orgB: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  ({ ownerA, adminA, workerA, ownerB, orgA, orgB, ids } = await twoFarms());
});

after(stopApp);

describe("vacation and sick leave", () => {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  /** The Monday `weeks` weeks from now, so ranges have a known shape. */
  const monday = (weeks: number) => {
    const d = new Date();
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + (weeks - 1) * 7);
    return d;
  };
  const plus = (d: Date, n: number) => {
    const c = new Date(d);
    c.setDate(c.getDate() + n);
    return iso(c);
  };

  test("a vacation is booked ahead as a range, skips weekends and is visible to the whole team without its note", async () => {
    const a = `/api/o/${orgA}`;
    const start = monday(3);
    const from = iso(start);
    const to = plus(start, 8); // Monday .. Tuesday of the following week
    await ownerA.ok("POST", `${a}/notifications/read`, {});
    const res = await workerA.ok("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from, to, note: "Family trip" });
    assert.equal(res.saved.length, 7, "9 calendar days minus one weekend");
    assert.deepEqual(res.skipped, []);
    assert.ok(!res.saved.includes(plus(start, 5)) && !res.saved.includes(plus(start, 6)));

    // the person: full entries, no hours
    const own = await workerA.ok("GET", `${a}/worktime?from=${from}&to=${to}`);
    assert.equal(own.days.length, 7);
    assert.ok(own.days.every((d: { kind: string; minutes: number; note: string }) => d.kind === "vacation" && d.minutes === 0 && d.note === "Family trip"));

    // a colleague (employee): sees the dates, nothing else about them
    const { userId: mateId } = await ownerA.ok("POST", `${a}/members`, { email: "mate@example.com", name: "Mate", password: "password1", role: "employee" });
    const mate = await signIn("mate@example.com");
    const seen = await mate.ok("GET", `${a}/worktime?from=${from}&to=${to}`);
    assert.equal(seen.days.length, 0, "other people's entries stay private");
    assert.equal(seen.absences.length, 7);
    assert.deepEqual(Object.keys(seen.absences[0]).sort(), ["date", "kind", "userId"], "no note for colleagues");
    assert.ok(seen.absences.every((x: { userId: string; kind: string }) => x.userId === ids.worker && x.kind === "vacation"));
    assert.equal((await mate.call("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from, to })).status, 404, "cannot book leave for someone else");
    assert.equal((await mate.call("DELETE", `${a}/absences?userId=${ids.worker}&from=${from}&to=${to}`)).status, 404);
    void mateId;

    // owner and admin are told
    const note = (await ownerA.ok("GET", `${a}/notifications`)).find((n: { type: string }) => n.type === "absence");
    assert.deepEqual({ kind: note.data.kind, userId: note.data.userId, from: note.data.from, days: note.data.days, actor: note.actorId }, { kind: "vacation", userId: ids.worker, from, days: 7, actor: ids.worker });
    assert.ok((await adminA.ok("GET", `${a}/notifications`)).some((n: { type: string }) => n.type === "absence"));

    // shorten it: cancel the second week
    const cut = await workerA.ok("DELETE", `${a}/absences?userId=${ids.worker}&from=${plus(start, 7)}&to=${to}`);
    assert.equal(cut.removed, 2);
    assert.equal((await mate.ok("GET", `${a}/worktime?from=${from}&to=${to}`)).absences.length, 5);
  });

  test("sick leave is private to the person and the managers, and may also run into the future", async () => {
    const a = `/api/o/${orgA}`;
    const from = day(0);
    const to = day(2);
    const res = await workerA.ok("POST", `${a}/absences`, { userId: ids.worker, kind: "sick", from, to, weekdaysOnly: false });
    assert.equal(res.saved.length + res.skipped.length, 3);

    const mate = await signIn("mate@example.com");
    const seen = await mate.ok("GET", `${a}/worktime?from=${day(-1)}&to=${day(3)}`);
    assert.ok(!seen.absences.some((x: { kind: string }) => x.kind === "sick"), "colleagues never see sick leave");
    const own = await workerA.ok("GET", `${a}/worktime?from=${day(-1)}&to=${day(3)}`);
    assert.ok(own.absences.some((x: { kind: string; userId: string }) => x.kind === "sick" && x.userId === ids.worker));
    const boss = await ownerA.ok("GET", `${a}/worktime?from=${day(-1)}&to=${day(3)}`);
    assert.ok(boss.absences.some((x: { kind: string; userId: string }) => x.kind === "sick" && x.userId === ids.worker));
    assert.ok(boss.days.some((d: { kind: string; userId: string }) => d.kind === "sick" && d.userId === ids.worker));
    await workerA.ok("DELETE", `${a}/absences?userId=${ids.worker}&from=${from}&to=${to}`);
  });

  test("a range never overwrites recorded hours; a single day can be switched explicitly", async () => {
    const a = `/api/o/${orgA}`;
    const yesterday = day(-1);
    await adminA.ok("PUT", `${a}/worktime/${ids.admin}/${yesterday}`, { minutes: 480 });
    const res = await adminA.ok("POST", `${a}/absences`, { userId: ids.admin, kind: "sick", from: yesterday, to: day(1), weekdaysOnly: false });
    assert.deepEqual(res.skipped, [yesterday]);
    assert.equal(res.saved.length, 2);
    let days = (await adminA.ok("GET", `${a}/worktime?from=${yesterday}&to=${day(1)}&userId=${ids.admin}`)).days;
    assert.deepEqual(days.map((d: { kind: string; minutes: number }) => [d.kind, d.minutes]), [["work", 480], ["sick", 0], ["sick", 0]]);

    // explicit single-day change: worked day becomes sick, hours are dropped
    await adminA.ok("PUT", `${a}/worktime/${ids.admin}/${yesterday}`, { kind: "sick", minutes: 480 });
    // cancelling leave leaves working days alone
    await adminA.ok("PUT", `${a}/worktime/${ids.admin}/${day(0)}`, { kind: "work", minutes: 300 });
    assert.equal((await adminA.ok("DELETE", `${a}/absences?userId=${ids.admin}&from=${yesterday}&to=${day(1)}`)).removed, 2);
    days = (await adminA.ok("GET", `${a}/worktime?from=${yesterday}&to=${day(1)}&userId=${ids.admin}`)).days;
    assert.deepEqual(days.map((d: { kind: string; minutes: number; date: string }) => [d.date, d.kind, d.minutes]), [[day(0), "work", 300]]);
  });

  test("rules: hours not in the future, leave at most a year ahead, old months closed for employees, managers act for others", async () => {
    const a = `/api/o/${orgA}`;
    const mine = `${a}/worktime/${ids.worker}`;
    assert.equal((await workerA.call("PUT", `${mine}/${day(5)}`, { kind: "work", minutes: 480 })).body.error, "future_date");
    assert.equal((await workerA.call("PUT", `${mine}/${day(5)}`, { kind: "vacation" })).status, 200);
    assert.equal((await workerA.call("PUT", `${mine}/${day(5)}`, { minutes: 0 })).status, 400, "a working day needs hours");
    assert.equal((await workerA.call("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from: day(400), to: day(401), weekdaysOnly: false })).body.error, "too_far_ahead");
    assert.equal((await workerA.call("POST", `${a}/absences`, { userId: ids.worker, kind: "sick", from: day(-100), to: day(-99), weekdaysOnly: false })).body.error, "worktime_locked");
    assert.equal((await adminA.call("POST", `${a}/absences`, { userId: ids.worker, kind: "sick", from: day(-100), to: day(-99), weekdaysOnly: false })).status, 200);
    const saturday = plus(monday(2), 5);
    assert.equal((await workerA.call("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from: saturday, to: plus(monday(2), 6) })).body.error, "no_days");

    // a manager books leave for someone: that person is notified
    await workerA.ok("POST", `${a}/notifications/read`, {});
    await ownerA.ok("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from: iso(monday(6)), to: iso(monday(6)) });
    const told = (await workerA.ok("GET", `${a}/notifications`)).find((n: { type: string; readAt: string | null }) => n.type === "absence" && !n.readAt);
    assert.equal(told.actorId, ids.owner);

    // other farms: nothing leaks, nothing is reachable
    assert.equal((await ownerB.call("POST", `/api/o/${orgB}/absences`, { userId: ids.worker, kind: "vacation", from: day(1), to: day(1), weekdaysOnly: false })).status, 404);
    assert.equal((await ownerB.ok("GET", `/api/o/${orgB}/worktime?from=${day(-120)}&to=${day(200)}`)).absences.length, 0);
    await workerA.ok("DELETE", `${a}/absences?userId=${ids.worker}&from=${day(0)}&to=${day(60)}`);
  });
});
