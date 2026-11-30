import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, adminA: Client, workerA: Client, ownerB: Client;
let orgA: string, orgB: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  ({ ownerA, adminA, workerA, ownerB, orgA, orgB, ids } = await twoFarms());
});

after(stopApp);

describe("work time", () => {
  const today = day(0);

  test("a person records one total per day; ticket time is reported next to it", async () => {
    const a = `/api/o/${orgA}`;
    const mine = `${a}/worktime/${ids.worker}`;
    await workerA.ok("PUT", `${mine}/${today}`, { minutes: 480, note: "Barn and field" });
    await workerA.ok("PUT", `${mine}/${today}`, { minutes: 450 });
    const ticket = (await ownerA.ok("POST", `${a}/tickets`, { title: "Timed job", assigneeIds: [ids.worker] })).id;
    await workerA.ok("POST", `${a}/tickets/${ticket}/time`, { minutes: 60, date: today });
    await workerA.ok("POST", `${a}/tickets/${ticket}/time`, { minutes: 30, date: today });

    const got = await workerA.ok("GET", `${a}/worktime?from=${today}&to=${today}`);
    assert.equal(got.days.length, 1, "saving the same day again replaces it");
    assert.deepEqual({ minutes: got.days[0].minutes, note: got.days[0].note, userId: got.days[0].userId, updatedBy: got.days[0].updatedBy }, { minutes: 450, note: null, userId: ids.worker, updatedBy: ids.worker });
    const onTicket = got.ticketTime.filter((t: { ticketId: string }) => t.ticketId === ticket);
    assert.equal(onTicket.length, 1, "ticket time is summed per ticket and day");
    assert.equal(onTicket[0].minutes, 90);
    assert.match(onTicket[0].ticketKey, /^ALP-\d+$/);

    await workerA.ok("DELETE", `${mine}/${today}`);
    assert.equal((await workerA.ok("GET", `${a}/worktime?from=${today}&to=${today}`)).days.length, 0);
  });

  test("employees only see and edit their own hours; managers see and correct everyone's", async () => {
    const a = `/api/o/${orgA}`;
    await workerA.ok("PUT", `${a}/worktime/${ids.worker}/${today}`, { minutes: 480 });
    await adminA.ok("PUT", `${a}/worktime/${ids.admin}/${today}`, { minutes: 300 });

    // employee: the userId filter is ignored, other people's records are unreachable
    const seen = await workerA.ok("GET", `${a}/worktime?from=${today}&to=${today}&userId=${ids.admin}`);
    assert.deepEqual(seen.days.map((d: { userId: string }) => d.userId), [ids.worker]);
    assert.ok(seen.ticketTime.every((t: { userId: string }) => t.userId === ids.worker));
    assert.equal((await workerA.call("PUT", `${a}/worktime/${ids.admin}/${today}`, { minutes: 60 })).status, 404);
    assert.equal((await workerA.call("DELETE", `${a}/worktime/${ids.admin}/${today}`)).status, 404);

    // manager: everyone, or one person
    const all = await adminA.ok("GET", `${a}/worktime?from=${today}&to=${today}`);
    assert.deepEqual(all.days.map((d: { userId: string }) => d.userId).sort(), [ids.worker, ids.admin].sort());
    const one = await ownerA.ok("GET", `${a}/worktime?from=${today}&to=${today}&userId=${ids.worker}`);
    assert.deepEqual(one.days.map((d: { userId: string }) => d.userId), [ids.worker]);

    await adminA.ok("PUT", `${a}/worktime/${ids.worker}/${today}`, { minutes: 420, note: "left early" });
    const corrected = (await workerA.ok("GET", `${a}/worktime?from=${today}&to=${today}`)).days[0];
    assert.deepEqual({ minutes: corrected.minutes, updatedBy: corrected.updatedBy }, { minutes: 420, updatedBy: ids.admin }, "the employee can see who corrected it");
  });

  test("employees can change the current and previous month only; nobody records the future", async () => {
    const a = `/api/o/${orgA}`;
    // Read the date again: if the run crossed midnight into a new month, the day noted above is last month's.
    const today = day(0);
    const firstOfThisMonth = `${today.slice(0, 8)}01`;
    const prev = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15);
    const inPreviousMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-15`;
    const old = day(-100);

    assert.equal((await workerA.call("PUT", `${a}/worktime/${ids.worker}/${firstOfThisMonth}`, { minutes: 480 })).status, 200);
    assert.equal((await workerA.call("PUT", `${a}/worktime/${ids.worker}/${inPreviousMonth}`, { minutes: 480 })).status, 200);
    const locked = await workerA.call("PUT", `${a}/worktime/${ids.worker}/${old}`, { minutes: 480 });
    assert.equal(locked.status, 403);
    assert.equal(locked.body.error, "worktime_locked");
    assert.equal((await adminA.call("PUT", `${a}/worktime/${ids.worker}/${old}`, { minutes: 480 })).status, 200, "managers can correct any past day");
    assert.equal((await workerA.call("DELETE", `${a}/worktime/${ids.worker}/${old}`)).body.error, "worktime_locked");

    for (const c of [workerA, ownerA]) assert.equal((await c.call("PUT", `${a}/worktime/${ids.worker}/${day(3)}`, { minutes: 60 })).body.error, "future_date");
  });

  test("input is validated and farms are isolated", async () => {
    const a = `/api/o/${orgA}`;
    const mine = `${a}/worktime/${ids.worker}`;
    assert.equal((await workerA.call("PUT", `${mine}/${today}`, { minutes: 0 })).status, 400);
    assert.equal((await workerA.call("PUT", `${mine}/${today}`, { minutes: 24 * 60 + 1 })).body.issues[0].path, "minutes");
    assert.equal((await workerA.call("PUT", `${mine}/2026-02-31`, { minutes: 60 })).status, 400);
    assert.equal((await workerA.call("GET", `${a}/worktime?from=${today}`)).status, 400);
    assert.equal((await ownerA.call("GET", `${a}/worktime?from=2020-01-01&to=${today}`)).status, 400, "range is capped");

    // another farm's owner: no access through farm A, and farm A's people are not addressable through farm B
    assert.equal((await ownerB.call("GET", `${a}/worktime?from=${today}&to=${today}`)).status, 404);
    const viaB = await ownerB.call("PUT", `/api/o/${orgB}/worktime/${ids.worker}/${today}`, { minutes: 60 });
    assert.equal(viaB.status, 404);
    const inB = await ownerB.ok("GET", `/api/o/${orgB}/worktime?from=${day(-120)}&to=${today}`);
    assert.equal(inB.days.length, 0);
    assert.equal(inB.ticketTime.length, 0);
  });

  test("a day that does not exist is refused as invalid input, wherever it is sent", async () => {
    const a = `/api/o/${orgA}`;
    const mine = `${a}/worktime/${ids.worker}`;
    for (const impossible of ["2026-02-31", "2027-02-29", "2026-04-31", "2026-13-01", "2026-01-00", "2026-99-99"]) {
      const attempts = [
        await workerA.call("PUT", `${mine}/${impossible}`, { minutes: 60 }),
        await workerA.call("PUT", `${mine}/${impossible}`, { kind: "vacation" }),
        await workerA.call("DELETE", `${mine}/${impossible}`),
        await workerA.call("GET", `${a}/worktime?from=${impossible}&to=${impossible}`),
        await workerA.call("GET", `${a}/worktime?from=2026-01-01&to=${impossible}`),
        await workerA.call("POST", `${a}/absences`, { userId: ids.worker, kind: "vacation", from: impossible, to: impossible, weekdaysOnly: false }),
        await workerA.call("DELETE", `${a}/absences?userId=${ids.worker}&from=${impossible}&to=${impossible}`),
      ];
      assert.deepEqual(attempts.map((res) => [res.status, res.body.error]), attempts.map(() => [400, "validation"]), impossible);
      assert.deepEqual(attempts[5].body.issues.map((i: { path: string }) => i.path), ["from", "to"], "leave names both days");
    }
  });
});
