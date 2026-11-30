import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, day, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** A farm with an owner, an admin and two employees: `worker` is assigned to the ticket, `helper` is not. */
let owner: Client, admin: Client, worker: Client, helper: Client;
let a: string;
let ids: { owner: string; admin: string; worker: string; helper: string };

before(async () => {
  await startApp();
  const farm = await signUp("tm-owner@example.com", "Olga Owner", "Ticket Farm");
  owner = farm.c;
  a = `/api/o/${farm.orgId}`;
  const ad = await addMember(owner, farm.orgId, "tm-admin@example.com", "Adam Admin", "admin");
  const wo = await addMember(owner, farm.orgId, "tm-worker@example.com", "Wanda Worker", "employee");
  const he = await addMember(owner, farm.orgId, "tm-helper@example.com", "Henry Helper", "employee");
  [admin, worker, helper] = [ad.c, wo.c, he.c];
  ids = { owner: farm.userId, admin: ad.userId, worker: wo.userId, helper: he.userId };
});

after(stopApp);

const ticket = (id: string, c: Client = owner) => c.ok("GET", `${a}/tickets/${id}`);
const newTicket = async (body: object, c: Client = owner) => (await c.ok("POST", `${a}/tickets`, body)).id as string;

describe("comments, checklist and time", () => {
  let id: string;
  before(async () => {
    id = await newTicket({ title: "Fence along the road", assigneeIds: [ids.worker], checklist: ["Buy posts", "Set posts"] });
  });

  test("a comment is removed by its author or a manager, nobody else", async () => {
    const mine = (await worker.ok("POST", `${a}/tickets/${id}/comments`, { body: "  Posts ordered " })).id;
    const second = (await worker.ok("POST", `${a}/tickets/${id}/comments`, { body: "Wire too" })).id;
    const owners = (await owner.ok("POST", `${a}/tickets/${id}/comments`, { body: "Thanks" })).id;
    const elsewhere = await newTicket({ title: "Another ticket" });
    assert.deepEqual((await ticket(id)).comments.map((c: { id: string; authorId: string; body: string }) => [c.id, c.authorId, c.body]).sort(), [[mine, ids.worker, "Posts ordered"], [second, ids.worker, "Wire too"], [owners, ids.owner, "Thanks"]].sort());

    for (const [c, comment] of [[helper, mine], [worker, owners]] as [Client, string][]) {
      const res = await c.call("DELETE", `${a}/tickets/${id}/comments/${comment}`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/tickets/${id}/comments/no-such-comment`, `${a}/tickets/${elsewhere}/comments/${mine}`, `${a}/tickets/no-such-ticket/comments/${mine}`]) {
      const res = await owner.call("DELETE", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    assert.equal((await ticket(id)).commentCount, 3);

    await worker.ok("DELETE", `${a}/tickets/${id}/comments/${mine}`);
    await admin.ok("DELETE", `${a}/tickets/${id}/comments/${second}`);
    const left = await ticket(id);
    assert.deepEqual([left.comments.map((c: { id: string }) => c.id), left.commentCount], [[owners], 1]);
    const empty = await worker.call("POST", `${a}/tickets/${id}/comments`, { body: "   " });
    assert.deepEqual([empty.status, empty.body.error, empty.body.issues[0].path], [400, "validation", "body"]);
  });

  test("checklist items are added, changed and removed only by people who may work on the ticket", async () => {
    const [buy, set] = (await ticket(id)).checklist;
    assert.deepEqual([[buy.text, buy.position, buy.done], [set.text, set.position, set.done]], [["Buy posts", 0, false], ["Set posts", 1, false]]);
    for (const res of [await helper.call("POST", `${a}/tickets/${id}/checklist`, { text: "Paint" }), await helper.call("PATCH", `${a}/tickets/${id}/checklist/${buy.id}`, { done: true }), await helper.call("DELETE", `${a}/tickets/${id}/checklist/${buy.id}`)]) {
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }

    const wire = (await worker.ok("POST", `${a}/tickets/${id}/checklist`, { text: " Stretch wire " })).id;
    await worker.ok("PATCH", `${a}/tickets/${id}/checklist/${buy.id}`, { text: "Buy 40 posts", done: true });
    await worker.ok("PATCH", `${a}/tickets/${id}/checklist/${set.id}`, {});
    const missing = await worker.call("PATCH", `${a}/tickets/${id}/checklist/no-such-item`, { done: true });
    assert.deepEqual([missing.status, missing.body.error], [404, "not_found"]);
    const blank = await worker.call("POST", `${a}/tickets/${id}/checklist`, { text: "" });
    assert.deepEqual([blank.status, blank.body.error], [400, "validation"]);
    let t = await ticket(id);
    assert.deepEqual(t.checklist.map((c: { id: string; text: string; done: boolean; position: number }) => [c.id, c.text, c.done, c.position]), [[buy.id, "Buy 40 posts", true, 0], [set.id, "Set posts", false, 1], [wire, "Stretch wire", false, 2]]);
    assert.deepEqual([t.checklistTotal, t.checklistDone], [3, 1]);

    await worker.ok("DELETE", `${a}/tickets/${id}/checklist/${buy.id}`);
    await admin.ok("DELETE", `${a}/tickets/${id}/checklist/${set.id}`);
    t = await ticket(id);
    assert.deepEqual([t.checklist.map((c: { id: string }) => c.id), t.checklistTotal, t.checklistDone], [[wire], 1, 0]);
    const next = (await worker.ok("POST", `${a}/tickets/${id}/checklist`, { text: "Hang the gate" })).id;
    assert.deepEqual((await ticket(id)).checklist.map((c: { id: string }) => c.id), [wire, next], "a new item goes to the end");
  });

  test("a time entry is removed by the person who logged it or a manager", async () => {
    const [yesterday, today] = [day(-1), day(0)];
    const first = (await worker.ok("POST", `${a}/tickets/${id}/time`, { minutes: 30, date: yesterday, note: " digging " })).id;
    const second = (await worker.ok("POST", `${a}/tickets/${id}/time`, { minutes: 20, date: today })).id;
    const owners = (await owner.ok("POST", `${a}/tickets/${id}/time`, { minutes: 15, date: today })).id;
    const elsewhere = await newTicket({ title: "Yet another ticket" });
    let t = await ticket(id);
    assert.equal(t.spentMinutes, 65);
    assert.deepEqual(t.timeLogs.find((l: { id: string }) => l.id === first), { id: first, userId: ids.worker, minutes: 30, date: yesterday, note: "digging", createdAt: t.timeLogs.find((l: { id: string }) => l.id === first).createdAt });

    for (const [c, entry] of [[helper, first], [worker, owners]] as [Client, string][]) {
      const res = await c.call("DELETE", `${a}/tickets/${id}/time/${entry}`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/tickets/${id}/time/no-such-entry`, `${a}/tickets/${elsewhere}/time/${first}`]) {
      const res = await owner.call("DELETE", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    for (const body of [{ minutes: 0, date: today }, { minutes: 24 * 60 + 1, date: today }, { minutes: 1.5, date: today }, { minutes: 10, date: "yesterday" }, { minutes: 10 }]) {
      const res = await worker.call("POST", `${a}/tickets/${id}/time`, body);
      assert.deepEqual([res.status, res.body.error], [400, "validation"], JSON.stringify(body));
    }
    assert.equal((await ticket(id)).spentMinutes, 65);

    await worker.ok("DELETE", `${a}/tickets/${id}/time/${first}`);
    assert.equal((await ticket(id)).spentMinutes, 35);
    await admin.ok("DELETE", `${a}/tickets/${id}/time/${second}`);
    t = await ticket(id);
    assert.deepEqual([t.spentMinutes, t.timeLogs.map((l: { id: string }) => l.id)], [15, [owners]]);
    assert.equal((await owner.ok("GET", `${a}/tickets`)).find((x: { id: string }) => x.id === id).spentMinutes, 15);
    const mine = await worker.ok("GET", `${a}/worktime?from=${yesterday}&to=${today}`);
    assert.deepEqual(mine.ticketTime.filter((x: { ticketId: string }) => x.ticketId === id), [], "removed time is gone from the time sheet too");
  });
});
