import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** Farm A: owner, admin and two employees (`worker`, `helper`). Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, helper: Client, ownerB: Client;
let a: string, b: string;
let ids: { owner: string; admin: string; worker: string; helper: string };

before(async () => {
  await startApp();
  const farm = await signUp("na-owner@example.com", "Olga Owner", "Notice Farm");
  owner = farm.c;
  a = `/api/o/${farm.orgId}`;
  const ad = await addMember(owner, farm.orgId, "na-admin@example.com", "Adam Admin", "admin");
  const wo = await addMember(owner, farm.orgId, "na-worker@example.com", "Wanda Worker", "employee");
  const he = await addMember(owner, farm.orgId, "na-helper@example.com", "Henry Helper", "employee");
  [admin, worker, helper] = [ad.c, wo.c, he.c];
  ids = { owner: farm.userId, admin: ad.userId, worker: wo.userId, helper: he.userId };
  const other = await signUp("na-owner-b@example.com", "Bob Other", "Beta Farm");
  ownerB = other.c;
  b = `/api/o/${other.orgId}`;
});

after(stopApp);

type Activity = { entityType: string; entityId: string; entityLabel: string; actorId: string; action: string; data: Record<string, unknown>; createdAt: string };
type Notification = { id: string; type: string; ticketId: string | null; ticketKey: string | null; ticketTitle: string | null; actorId: string; readAt: string | null; createdAt: string };
const newTicket = async (body: object, c: Client = owner) => (await c.ok("POST", `${a}/tickets`, body)).id as string;
const notices = async (c: Client, ticketId: string): Promise<Notification[]> => (await c.ok("GET", `${a}/notifications`)).filter((n: Notification) => n.ticketId === ticketId);
const newestFirst = (items: { createdAt: string }[]) => assert.deepEqual(items.map((i) => i.createdAt), items.map((i) => i.createdAt).sort().reverse());

describe("notifications", () => {
  test("a comment notifies the reporter and the assignees but not its author; a mention replaces the plain notice", async () => {
    const { id, key } = await owner.ok("POST", `${a}/tickets`, { title: "Leaking trough", assigneeIds: [ids.worker, ids.helper] });
    const of = async (c: Client, type: string) => (await notices(c, id)).filter((n) => n.type === type);

    await admin.ok("POST", `${a}/tickets/${id}/comments`, { body: "I had a look" });
    for (const c of [owner, worker, helper]) {
      const got = await of(c, "comment");
      assert.deepEqual(got.map((n) => [n.actorId, n.ticketKey, n.ticketTitle, n.readAt]), [[ids.admin, key, "Leaking trough", null]]);
    }
    assert.deepEqual(await notices(admin, id), [], "someone who only commented is told nothing");

    await worker.ok("POST", `${a}/tickets/${id}/comments`, { body: "@Olga Owner and @Adam Admin: needs a new valve" });
    assert.equal((await of(worker, "comment")).length, 1, "the author gets no notice about their own comment");
    assert.deepEqual((await of(helper, "comment")).map((n) => n.actorId).sort(), [ids.admin, ids.worker].sort());
    assert.equal((await of(owner, "comment")).length, 1, "a mentioned reporter is not told twice");
    assert.deepEqual((await of(owner, "mention")).map((n) => n.actorId), [ids.worker]);
    assert.deepEqual((await of(admin, "mention")).map((n) => n.actorId), [ids.worker]);
    assert.deepEqual((await of(worker, "mention")).length + (await of(helper, "mention")).length, 0);
  });

  test("notifications come newest first and unread; reading marks one or all of them, only one's own", async () => {
    await worker.ok("POST", `${a}/notifications/read`, {});
    const { id } = await owner.ok("POST", `${a}/tickets`, { title: "Three notices", assigneeIds: [ids.worker, ids.helper] });
    await owner.ok("POST", `${a}/tickets/${id}/comments`, { body: "Please start today" });
    await owner.ok("PATCH", `${a}/tickets/${id}`, { status: "in_progress" });

    const all: Notification[] = await worker.ok("GET", `${a}/notifications`);
    newestFirst(all);
    const fresh = all.filter((n) => n.ticketId === id);
    assert.deepEqual(fresh.map((n) => n.type).sort(), ["assigned", "comment", "status"]);
    assert.ok(fresh.every((n) => n.readAt === null && n.actorId === ids.owner));
    assert.ok(all.filter((n) => n.ticketId !== id).every((n) => n.readAt !== null), "older ones were read before");

    const one = fresh.find((n) => n.type === "comment")!;
    await helper.ok("POST", `${a}/notifications/read`, { id: one.id });
    assert.ok((await notices(worker, id)).every((n) => n.readAt === null), "nobody can mark another person's notification");
    assert.ok((await notices(helper, id)).every((n) => n.readAt === null), "and an unknown id marks nothing");

    await worker.ok("POST", `${a}/notifications/read`, { id: one.id });
    let mine = await notices(worker, id);
    assert.deepEqual(mine.filter((n) => n.readAt !== null).map((n) => n.id), [one.id]);
    const readAt = mine.find((n) => n.id === one.id)!.readAt;

    await worker.ok("POST", `${a}/notifications/read`);
    mine = await notices(worker, id);
    assert.ok(mine.every((n) => n.readAt !== null));
    assert.equal(mine.find((n) => n.id === one.id)!.readAt, readAt, "what was read earlier keeps its time");
    assert.equal((await notices(helper, id)).filter((n) => n.readAt === null).length, 3, "other people's stay unread");

    await owner.ok("PATCH", `${a}/tickets/${id}`, { status: "done" });
    assert.deepEqual((await notices(worker, id)).filter((n) => n.readAt === null).map((n) => n.type), ["status"]);
  });

  test("the list holds the 50 most recent notifications", async () => {
    const { id } = await owner.ok("POST", `${a}/tickets`, { title: "Chatty ticket", assigneeIds: [ids.helper] });
    for (let i = 1; i <= 51; i++) await owner.ok("POST", `${a}/tickets/${id}/comments`, { body: `Reminder ${i}` });
    const list: Notification[] = await helper.ok("GET", `${a}/notifications`);
    assert.equal(list.length, 50);
    newestFirst(list);
    assert.ok(list.every((n) => n.ticketId === id && n.type === "comment"), "the older ones, including the assignment itself, dropped off");
  });
});

describe("activity feed", () => {
  test("the feed is newest first and limited to 30 entries unless asked otherwise, 100 at most", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Feed mixer", type: "other" })).id;
    for (let i = 1; i <= 104; i++) await owner.ok("PATCH", `${a}/assets/${machine}`, { notes: `Greased ${i} times` });
    const feed = async (query = ""): Promise<Activity[]> => owner.ok("GET", `${a}/activity${query}`);

    const standard = await feed();
    assert.equal(standard.length, 30);
    newestFirst(standard);
    for (const [query, expected] of [["?limit=5", 5], ["?limit=100", 100], ["?limit=1000", 100], ["?limit=0", 30], ["?limit=many", 30], ["?limit=-5", 1], ["?limit=", 30]] as const) {
      assert.equal((await feed(query)).length, expected, query);
    }
    assert.deepEqual((await feed("?limit=5")).map((e) => e.createdAt), standard.slice(0, 5).map((e) => e.createdAt));
    assert.equal((await worker.ok("GET", `${a}/activity?limit=7`)).length, 7, "employees get the same feed");
  });

  test("the feed can be narrowed to one machine or building", async () => {
    const barn = (await admin.ok("POST", `${a}/assets`, { kind: "building", name: "Hay barn", type: "barn" })).id;
    await admin.ok("PATCH", `${a}/assets/${barn}`, { status: "attention" });
    await owner.ok("PATCH", `${a}/assets/${barn}`, { name: "Old hay barn", status: "attention" });
    await newTicket({ title: "Barn roof", assetIds: [barn] });

    const entries: Activity[] = await worker.ok("GET", `${a}/activity?assetId=${barn}&limit=100`);
    newestFirst(entries);
    assert.ok(entries.every((e) => e.entityType === "asset" && e.entityId === barn));
    assert.deepEqual(
      entries.map((e) => [e.action, e.actorId, e.entityLabel, e.data]).sort(),
      [["created", ids.admin, "Hay barn", {}], ["status", ids.admin, "Hay barn", { from: "operational", to: "attention" }], ["edited", ids.owner, "Old hay barn", {}]].sort(),
    );
    assert.deepEqual(await owner.ok("GET", `${a}/activity?assetId=no-such-asset`), []);
    assert.deepEqual(await ownerB.ok("GET", `${b}/activity?assetId=${barn}`), [], "another farm sees nothing of it");
    assert.ok((await owner.ok("GET", `${a}/activity?limit=5`)).some((e: Activity) => e.entityType === "ticket" && e.entityLabel.endsWith("Barn roof")));
  });
});
