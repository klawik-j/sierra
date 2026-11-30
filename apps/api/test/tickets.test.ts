import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { png, startApp, stopApp, twoFarms, upload, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, adminA: Client, workerA: Client;
let orgA: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  ({ ownerA, adminA, workerA, orgA, ids } = await twoFarms());
});

after(stopApp);

describe("roles", () => {
  test("employee ticket permissions", async () => {
    const a = `/api/o/${orgA}`;
    const theirs = (await ownerA.ok("POST", `${a}/tickets`, { title: "Owner's ticket" })).id;
    // may report, but only assign to self
    assert.equal((await workerA.call("POST", `${a}/tickets`, { title: "x", assigneeIds: [ids.admin] })).status, 403);
    const own = (await workerA.ok("POST", `${a}/tickets`, { title: "Broken gate", assigneeIds: [ids.worker] })).id;
    await workerA.ok("PATCH", `${a}/tickets/${own}`, { title: "Broken gate at the barn", status: "in_progress" });
    // someone else's ticket: can comment, cannot edit, work on it, reassign or delete
    await workerA.ok("POST", `${a}/tickets/${theirs}/comments`, { body: "I can look at it" });
    assert.equal((await workerA.call("PATCH", `${a}/tickets/${theirs}`, { title: "x" })).status, 403);
    assert.equal((await workerA.call("PATCH", `${a}/tickets/${theirs}`, { status: "done" })).status, 403);
    assert.equal((await workerA.call("POST", `${a}/tickets/${theirs}/time`, { minutes: 10, date: "2026-01-01" })).status, 403);
    assert.equal((await workerA.call("PATCH", `${a}/tickets/${theirs}`, { assigneeIds: [ids.admin] })).status, 403);
    assert.equal((await workerA.call("DELETE", `${a}/tickets/${theirs}`)).status, 403);
    // takes it -> may now work on it, still not redefine it
    await workerA.ok("PATCH", `${a}/tickets/${theirs}`, { assigneeIds: [ids.worker] });
    await workerA.ok("PATCH", `${a}/tickets/${theirs}`, { status: "done" });
    await workerA.ok("POST", `${a}/tickets/${theirs}/time`, { minutes: 30, date: "2026-01-01" });
    assert.equal((await workerA.call("PATCH", `${a}/tickets/${theirs}`, { priority: "urgent" })).status, 403);
  });
});

describe("restricted ticket visibility", () => {
  test("employees only see tickets they reported or are assigned to", async () => {
    const a = `/api/o/${orgA}`;
    const hidden = (await ownerA.ok("POST", `${a}/tickets`, { title: "Payroll problem" })).id;
    const assigned = (await ownerA.ok("POST", `${a}/tickets`, { title: "Feed the cows", assigneeIds: [ids.worker] })).id;
    const up = await upload(ownerA, orgA, { ownerType: "ticket", ownerId: hidden }, { name: "p.png", type: "image/png", data: await png() });
    await ownerA.ok("PATCH", a, { settings: { employeesSeeAllTickets: false, employeesCreateTickets: true } });
    try {
      const list = await workerA.ok("GET", `${a}/tickets`);
      const titles = list.map((t: { title: string }) => t.title);
      assert.ok(titles.includes("Feed the cows"));
      assert.ok(!titles.includes("Payroll problem"));
      assert.ok(list.every((t: { reporterId: string; assigneeIds: string[] }) => t.reporterId === ids.worker || t.assigneeIds.includes(ids.worker)));
      assert.equal((await workerA.call("GET", `${a}/tickets/${hidden}`)).status, 404);
      assert.equal((await workerA.call("POST", `${a}/tickets/${hidden}/comments`, { body: "x" })).status, 404);
      assert.equal((await workerA.call("PATCH", `${a}/tickets/${hidden}`, { assigneeIds: [ids.worker] })).status, 404);
      assert.equal((await workerA.call("GET", `${a}/files/${up.body.id}/preview`)).status, 404);
      assert.equal((await workerA.call("GET", `${a}/tickets/${assigned}`)).status, 200);
      const feed = await workerA.ok("GET", `${a}/activity?limit=100`);
      assert.ok(feed.every((e: { entityLabel: string }) => !e.entityLabel.includes("Payroll")));
      assert.ok((await ownerA.ok("GET", `${a}/activity?limit=100`)).some((e: { entityLabel: string }) => e.entityLabel.includes("Payroll")));
    } finally {
      await ownerA.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });
    }
  });
});

describe("tickets", () => {
  test("full lifecycle: links, checklist, comments, time, history, notifications", async () => {
    const a = `/api/o/${orgA}`;
    const machine = (await ownerA.ok("POST", `${a}/assets`, { kind: "machine", name: "Combine", type: "combine", details: { make: "Claas", year: 2016 } })).id;
    const contact = (await ownerA.ok("POST", `${a}/contacts`, { name: "Service", phone: "123" })).id;
    await workerA.ok("POST", `${a}/notifications/read`, {});
    const { id, key } = await ownerA.ok("POST", `${a}/tickets`, {
      title: "Replace belt",
      description: "Main drive belt",
      priority: "high",
      assigneeIds: [ids.worker],
      assetIds: [machine],
      contactIds: [contact],
      dueDate: "2030-05-01",
      estimateMinutes: 120,
      labels: ["belt"],
      checklist: ["Order part", "Fit part"],
    });
    assert.match(key, /^ALP-\d+$/);

    let t = await workerA.ok("GET", `${a}/tickets/${id}`);
    assert.equal(t.status, "todo");
    assert.deepEqual(t.assigneeIds, [ids.worker]);
    assert.deepEqual(t.assetIds, [machine]);
    assert.deepEqual(t.contactIds, [contact]);
    assert.equal(t.checklist.length, 2);
    assert.equal(t.completedAt, null);

    await workerA.ok("PATCH", `${a}/tickets/${id}/checklist/${t.checklist[0].id}`, { done: true });
    await workerA.ok("POST", `${a}/tickets/${id}/checklist`, { text: "Test run" });
    await workerA.ok("POST", `${a}/tickets/${id}/time`, { minutes: 45, date: "2030-04-30", note: "prep" });
    await workerA.ok("POST", `${a}/tickets/${id}/time`, { minutes: 30, date: "2030-05-01" });
    await workerA.ok("POST", `${a}/tickets/${id}/comments`, { body: "Done, @Adam Admin please check" });
    await workerA.ok("PATCH", `${a}/tickets/${id}`, { status: "done" });
    await ownerA.ok("PATCH", `${a}/tickets/${id}`, { priority: "low", dueDate: null, assigneeIds: [ids.worker, ids.admin] });

    t = await ownerA.ok("GET", `${a}/tickets/${id}`);
    assert.equal(t.status, "done");
    assert.ok(t.completedAt);
    assert.equal(t.spentMinutes, 75);
    assert.equal(t.checklistTotal, 3);
    assert.equal(t.checklistDone, 1);
    assert.equal(t.commentCount, 1);
    assert.equal(t.dueDate, null);
    assert.equal(t.description, "Main drive belt", "fields absent from a PATCH stay untouched");
    assert.deepEqual([...t.assigneeIds].sort(), [ids.worker, ids.admin].sort());
    const actions = t.activity.map((x: { action: string }) => x.action);
    for (const expected of ["created", "time", "commented", "status", "priority", "due", "assigned"]) assert.ok(actions.includes(expected), expected);

    const inList = (await ownerA.ok("GET", `${a}/tickets`)).find((x: { id: string }) => x.id === id);
    assert.equal(inList.spentMinutes, 75);

    const workerNotes = await workerA.ok("GET", `${a}/notifications`);
    assert.ok(workerNotes.some((n: { type: string; ticketId: string }) => n.type === "assigned" && n.ticketId === id));
    const adminNotes = await adminA.ok("GET", `${a}/notifications`);
    assert.ok(adminNotes.some((n: { type: string; ticketId: string }) => n.type === "mention" && n.ticketId === id));
    assert.ok(adminNotes.some((n: { type: string; ticketId: string }) => n.type === "assigned" && n.ticketId === id));
    const ownerNotes = await ownerA.ok("GET", `${a}/notifications`);
    assert.ok(ownerNotes.some((n: { type: string; ticketId: string; ticketKey: string }) => n.type === "status" && n.ticketId === id && n.ticketKey === key));
    assert.ok(ownerNotes.every((n: { actorId: string }) => n.actorId !== ids.owner), "no self-notifications");

    await ownerA.ok("PATCH", `${a}/tickets/${id}`, { status: "in_progress" });
    assert.equal((await ownerA.ok("GET", `${a}/tickets/${id}`)).completedAt, null);

    await ownerA.ok("DELETE", `${a}/tickets/${id}`);
    assert.equal((await ownerA.call("GET", `${a}/tickets/${id}`)).status, 404);
    assert.ok(!(await ownerA.ok("GET", `${a}/tickets`)).some((x: { id: string }) => x.id === id));
  });

  test("validation errors name the rejected fields", async () => {
    const a = `/api/o/${orgA}`;
    const bad = await ownerA.call("POST", `${a}/assets`, { kind: "machine", name: "", type: "tractor", details: { year: 15, plate: "x".repeat(21) } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "validation");
    const byPath = Object.fromEntries(bad.body.issues.map((i: { path: string }) => [i.path, i]));
    assert.deepEqual(Object.keys(byPath).sort(), ["details.plate", "details.year", "name"]);
    assert.deepEqual({ code: byPath["details.year"].code, origin: byPath["details.year"].origin, minimum: byPath["details.year"].minimum }, { code: "too_small", origin: "number", minimum: 1900 });
    assert.deepEqual({ code: byPath["details.plate"].code, maximum: byPath["details.plate"].maximum }, { code: "too_big", maximum: 20 });
    assert.deepEqual({ code: byPath.name.code, origin: byPath.name.origin, minimum: byPath.name.minimum }, { code: "too_small", origin: "string", minimum: 1 });
    const mail = await ownerA.call("POST", `${a}/contacts`, { name: "x", email: "not-an-email" });
    assert.equal(mail.body.issues[0].path, "email");
  });

  test("validation errors are 400", async () => {
    const a = `/api/o/${orgA}`;
    assert.equal((await ownerA.call("POST", `${a}/tickets`, { title: "" })).status, 400);
    assert.equal((await ownerA.call("POST", `${a}/tickets`, { title: "x", priority: "extreme" })).status, 400);
    assert.equal((await ownerA.call("POST", `${a}/tickets`, { title: "x", dueDate: "tomorrow" })).status, 400);
    assert.equal((await ownerA.call("POST", `${a}/assets`, { kind: "machine", name: "x", type: "barn" })).status, 400);
  });
});
