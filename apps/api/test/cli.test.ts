import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { workSeason } from "@sierra/shared";
import { app, cleanUp, day, launchApp, prepareEnv, signIn, type Client } from "./helpers.js";

/**
 * The command-line entry points run as real child processes against this file's database.
 * The embedded database can only be open in one process, so every command has finished before the app
 * starts here to look at the result (the last describe block); nothing may open the database earlier.
 */
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SEED_PASSWORD = "seed-password-1";
let dataDir: string;

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), "sierra-cli-"));
  await prepareEnv({ PGLITE_DIR: dataDir, SEED_PASSWORD });
});

after(async () => {
  await app?.close();
  await cleanUp();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Runs a command. With `clock`, the command runs in that time zone with its clock set to that local time (test/clock.ts). */
function run(script: string, args: string[] = [], clock?: { timeZone: string; now: string }) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const preload = clock ? ["--import", "./test/clock.ts"] : [];
    const env = clock ? { ...process.env, TZ: clock.timeZone, CLOCK_STARTS_AT: clock.now } : process.env;
    const child = spawn(process.execPath, ["--import", "tsx", ...preload, script, ...args], { cwd: apiDir, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout: withoutNotices(stdout), stderr }));
  });
}

/** On PostgreSQL the driver also prints the server's notices ("already exists, skipping") as objects; drop them. */
const withoutNotices = (output: string) => output.replace(/^\{\n(?: {2}.*\n)*\}\n/gm, "");

const seed = (...args: string[]) => run("src/db/seed.ts", args);
const database = () => (process.env.TEST_DATABASE_URL?.trim() ? "postgres" : `pglite (${dataDir})`);

describe("command line", () => {
  test("the migration command prepares an empty database, says so, and can be repeated", async () => {
    for (const attempt of ["first", "second"]) {
      const res = await run("src/db/migrate-cli.ts");
      assert.equal(res.code, 0, `${attempt} run: ${res.stderr}`);
      assert.equal(res.stdout.trim(), `Migrations applied (${database()})`, attempt);
    }
  });

  test("the seed command creates the demo farm and prints how to sign in", async () => {
    const res = await seed();
    assert.equal(res.code, 0, res.stderr);
    assert.deepEqual(res.stdout.trim().split("\n"), [
      `Seeded demo farm (${database()}). Sign in: demo@example.com / ${SEED_PASSWORD}`,
      "Other accounts (same password): anna@example.com [admin], piotr@example.com [employee], marek@example.com [employee]",
    ]);
  });

  test("seeding again leaves the existing demo data alone", async () => {
    const res = await seed();
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout.trim(), 'Demo data already present (demo@example.com). Use "npm run db:reset" to recreate it.');
  });

  // Employees may only record hours in the current and the previous month, and the seed records four weeks of them.
  // On 1 March, four weeks back is 1 February only on the calendar the API itself uses: the server's local one.
  // This runs before the last reset on purpose, so the farm inspected below is seeded with today's dates.
  test("the seed works on 1 March in a time zone ahead of UTC, when UTC is still in February", async () => {
    for (const clock of [
      { timeZone: "Europe/Warsaw", now: "2027-03-01T00:30:00" },
      { timeZone: "Pacific/Kiritimati", now: "2027-03-01T13:00:00" },
    ]) {
      const res = await run("src/db/seed.ts", ["--reset"], clock);
      assert.equal(res.code, 0, `${clock.timeZone} at ${clock.now}: ${res.stderr}`);
      assert.match(res.stdout, /^Seeded demo farm \(.+\)\. Sign in: demo@example\.com \/ seed-password-1\n/, clock.timeZone);
    }
  });

  test("seeding with --reset replaces the demo farm instead of adding a second one", async () => {
    const res = await seed("--reset");
    assert.equal(res.code, 0, res.stderr);
    assert.match(res.stdout, /^Seeded demo farm \(.+\)\. Sign in: demo@example\.com \/ seed-password-1\n/);
    assert.doesNotMatch(res.stdout, /already present/);
  });
});

describe("the seeded demo farm", () => {
  let jan: Client, piotr: Client;
  let o: string;
  let people: Record<string, string>;
  type Named = { id: string; name: string };
  type Ticket = { id: string; key: string; title: string; status: string; priority: string; assigneeIds: string[]; assetIds: string[]; contactIds: string[]; completedAt: string | null; dueDate: string | null };
  const byName = <T extends { name: string }>(items: T[], name: string) => items.find((i) => i.name === name)!;

  before(async () => {
    await launchApp();
    jan = await signIn("demo@example.com", SEED_PASSWORD);
    piotr = await signIn("piotr@example.com", SEED_PASSWORD);
    const me = await jan.ok("GET", "/api/me");
    assert.deepEqual(me.memberships.map((m: { orgName: string; role: string }) => [m.orgName, m.role]), [["Gospodarstwo Zielona Dolina", "owner"]], "exactly one demo farm");
    o = `/api/o/${me.memberships[0].orgId}`;
  });

  test("has its four people with their roles, sharing one password", async () => {
    const boot = await jan.ok("GET", `${o}/bootstrap`);
    assert.deepEqual({ name: boot.org.name, prefix: boot.org.ticketPrefix, address: boot.org.address, phone: boot.org.phone }, { name: "Gospodarstwo Zielona Dolina", prefix: "GZD", address: "Zielona Dolina 12, 62-200 Gniezno", phone: "+48 600 100 200" });
    const members = boot.members.map((m: { email: string; name: string; role: string; active: boolean }) => [m.email, m.name, m.role, m.active]).sort();
    assert.deepEqual(members, [
      ["anna@example.com", "Anna Kowalska", "admin", true],
      ["demo@example.com", "Jan Kowalski", "owner", true],
      ["marek@example.com", "Marek Wiśniewski", "employee", true],
      ["piotr@example.com", "Piotr Nowak", "employee", true],
    ]);
    people = Object.fromEntries(boot.members.map((m: { email: string; userId: string }) => [m.email.split("@")[0], m.userId]));
    assert.deepEqual(boot.categories.map((c: Named) => c.name), ["Naprawa", "Konserwacja", "Przegląd", "Prace polowe", "Zakup", "Inne"]);
    for (const email of ["anna@example.com", "marek@example.com"]) await signIn(email, SEED_PASSWORD);
    assert.equal((await piotr.ok("GET", `${o}/bootstrap`)).role, "employee");
  });

  test("has six machines and five buildings with meter readings and service contacts", async () => {
    const assets: (Named & { kind: string; type: string; status: string; hours: number | null; km: number | null; details: { plate: string | null; year: number | null } })[] = await jan.ok("GET", `${o}/assets`);
    assert.deepEqual(assets.filter((x) => x.kind === "machine").map((x) => x.name).sort(), ["Claas Lexion 760", "John Deere 6155R", "Opryskiwacz Amazone UF 1201", "Przyczepa Pronar T672", "Toyota Hilux", "Ursus C-360"]);
    assert.deepEqual(assets.filter((x) => x.kind === "building").map((x) => x.name).sort(), ["Garaż maszyn", "Magazyn zbożowy", "Obora A", "Stodoła", "Warsztat"].sort());
    const deere = byName(assets, "John Deere 6155R");
    assert.deepEqual({ type: deere.type, status: deere.status, hours: deere.hours, km: deere.km, plate: deere.details.plate, year: deere.details.year }, { type: "tractor", status: "operational", hours: 4388, km: null, plate: "PGN 4T21", year: 2019 });
    assert.deepEqual([byName(assets, "Toyota Hilux").km, byName(assets, "Ursus C-360").status, byName(assets, "Opryskiwacz Amazone UF 1201").status], [68400, "attention", "out_of_service"]);

    const contacts: (Named & { category: string; assets: { assetId: string; role: string }[] })[] = await jan.ok("GET", `${o}/contacts`);
    assert.equal(contacts.length, 6);
    assert.deepEqual(contacts.map((c) => c.category).sort(), ["contractor", "dealer", "insurer", "mechanic", "supplier", "vet"]);
    assert.deepEqual(byName(contacts, "Katarzyna Lis").assets, [{ assetId: deere.id, role: "Dealer i serwis gwarancyjny" }]);
    const detail = await jan.ok("GET", `${o}/assets/${deere.id}`);
    assert.deepEqual(detail.readings.map((r: { kind: string; value: number }) => [r.kind, r.value]), [["hours", 4388], ["hours", 4210]]);
    assert.deepEqual(detail.contacts, [{ contactId: byName(contacts, "Katarzyna Lis").id, role: "Dealer i serwis gwarancyjny" }]);
    assert.equal((await jan.ok("GET", `${o}/assets/${byName(assets, "Obora A").id}`)).contacts.length, 2);
  });

  test("has three fields on real parcels, with registered areas, soil classes and a ticket", async () => {
    const assets: (Named & { kind: string; type: string })[] = await jan.ok("GET", `${o}/assets`);
    const fields = assets.filter((x) => x.kind === "field");
    assert.deepEqual(fields.map((x) => [x.name, x.type]).sort(), [["Pole pod Strzyżewem", "arable"], ["Pole za lasem", "arable"], ["Łąka przy strudze", "meadow"]]);
    // Saved with the seed, so seeding needs no network: Goślinowo 64 + 69 (4.87 + 1.31 ha), Strzyżewo Smykowe 96/10 and 93.
    const land: { assetId: string; parcelCount: number; parcelsAreaHa: number; parcelsAreaOfficial: boolean; areaHa: number; areaBasis: string; boundary: { type: string } }[] = await jan.ok("GET", `${o}/fields`);
    const of = (name: string) => land.find((f) => f.assetId === byName(fields, name).id)!;
    assert.deepEqual([of("Pole za lasem").parcelCount, of("Pole za lasem").parcelsAreaHa, of("Pole za lasem").areaBasis, of("Pole za lasem").boundary.type], [2, 6.18, "parcels", "Polygon"]);
    assert.deepEqual([of("Pole pod Strzyżewem").areaHa, of("Pole pod Strzyżewem").areaBasis, of("Pole pod Strzyżewem").parcelsAreaHa], [9.6, "usable", 9.9535]);
    assert.ok(land.every((f) => f.parcelsAreaOfficial));
    const ploughing = (await jan.ok("GET", `${o}/tickets`)).find((t: Ticket) => t.title === "Orka pola za lasem");
    assert.ok(ploughing.assetIds.includes(byName(fields, "Pole za lasem").id));
  });

  test("has twelve tickets in every state, with checklist, comments and logged time", async () => {
    const tickets: Ticket[] = await jan.ok("GET", `${o}/tickets`);
    assert.deepEqual(tickets.map((t) => t.key).sort(), Array.from({ length: 12 }, (_, i) => `GZD-${i + 1}`).sort());
    const count = (status: string) => tickets.filter((t) => t.status === status).length;
    assert.deepEqual({ todo: count("todo"), in_progress: count("in_progress"), blocked: count("blocked"), done: count("done"), cancelled: count("cancelled") }, { todo: 7, in_progress: 2, blocked: 1, done: 1, cancelled: 1 });
    const done = tickets.find((t) => t.status === "done")!;
    assert.deepEqual([done.title, done.assigneeIds, typeof done.completedAt], ["Wymiana opon w przyczepie Pronar", [people.marek], "string"]);
    assert.ok(tickets.filter((t) => t.status !== "done").every((t) => t.completedAt === null));

    const fans = await jan.ok("GET", `${o}/tickets/${tickets.find((t) => t.key === "GZD-1")!.id}`);
    assert.deepEqual(
      { title: fans.title, status: fans.status, priority: fans.priority, assigneeIds: fans.assigneeIds, reporterId: fans.reporterId, labels: fans.labels, estimate: fans.estimateMinutes, spent: fans.spentMinutes, assets: fans.assetIds.length, contacts: fans.contactIds.length },
      { title: "Wentylatory w oborze A – dwa nie działają", status: "in_progress", priority: "urgent", assigneeIds: [people.piotr], reporterId: people.demo, labels: ["wentylacja"], estimate: 180, spent: 75, assets: 1, contacts: 1 },
    );
    assert.deepEqual(fans.checklist.map((c: { done: boolean }) => c.done), [true, true, false, false]);
    assert.deepEqual(fans.comments.map((c: { authorId: string }) => c.authorId), [people.piotr, people.demo]);
    assert.ok((await piotr.ok("GET", `${o}/notifications`)).some((n: { type: string; ticketId: string; actorId: string }) => n.type === "mention" && n.ticketId === fans.id && n.actorId === people.demo));
    assert.ok((await jan.ok("GET", `${o}/activity?limit=100`)).length >= 30);
  });

  test("has private and shared notes", async () => {
    const mine: { title: string | null; shared: boolean; authorId: string; assetId: string | null }[] = await jan.ok("GET", `${o}/notes`);
    assert.deepEqual(mine.map((n) => [n.title, n.shared, n.authorId === people.demo]).sort(), [["Do omówienia z Anną", false, true], ["Kody do bramy i alarmu", true, true], [null, true, false]].sort());
    const piotrs: typeof mine = await piotr.ok("GET", `${o}/notes`);
    assert.deepEqual(piotrs.map((n) => n.title).sort(), ["Kody do bramy i alarmu", null].sort(), "the owner's private note stays private");
    assert.equal(typeof piotrs.find((n) => n.title === null)!.assetId, "string");
  });

  test("has purchases, costs and revenues, so the economics report has figures and shows its gaps", async () => {
    const season = workSeason(day(0));
    const last = await jan.ok("GET", `${o}/economics/report?season=${season - 1}`);
    assert.equal(last.basisChosen, false);
    assert.equal(last.totals.sales, 3210000, "the rapeseed sold, gross with the flat-rate refund");
    assert.equal(last.totals.subsidies, 450000);
    assert.ok(last.totals.estimate > 0, "the unsold rapeseed is valued");
    assert.deepEqual(last.gaps.map((g: { kind: string }) => g.kind).sort(), ["estimated"]);
    const now = await jan.ok("GET", `${o}/economics/report?season=${season}`);
    assert.deepEqual(now.gaps.filter((g: { kind: string }) => g.kind === "no_price").map((g: { productName: string }) => g.productName), ["Pszenica ozima RGT Kilimanjaro, kwalifikat"]);
    assert.ok(now.totals.direct.fertilizer > 0 && now.totals.direct.plant_protection > 0 && now.totals.direct.insurance === 96000);
    assert.equal((await piotr.call("GET", `${o}/economics/report?season=${season}`)).status, 403);
  });

  test("has four weeks of recorded hours, a booked vacation and a sick leave", async () => {
    const past = await jan.ok("GET", `${o}/worktime?from=${day(-32)}&to=${day(2)}`);
    for (const [who, least, most] of [["piotr", 20, 23], ["marek", 16, 20], ["anna", 20, 20]] as const) {
      const worked = past.days.filter((d: { userId: string; kind: string }) => d.userId === people[who] && d.kind === "work");
      assert.ok(worked.length >= least && worked.length <= most, `${who}: ${worked.length} working days`);
      assert.ok(worked.every((d: { minutes: number; updatedBy: string }) => d.minutes >= 300 && d.minutes <= 600 && d.updatedBy === people[who]), `${who} recorded their own hours`);
    }
    const sick = past.absences.filter((x: { kind: string }) => x.kind === "sick");
    assert.ok(sick.length >= 2 && sick.length <= 4, `${sick.length} sick days`);
    assert.ok(sick.every((x: { userId: string }) => x.userId === people.marek));
    assert.deepEqual(past.ticketTime.map((t: { ticketKey: string; minutes: number; userId: string }) => [t.ticketKey, t.minutes, t.userId]).sort(), [["GZD-1", 75, people.piotr], ["GZD-10", 110, people.marek], ["GZD-9", 120, people.piotr]].sort());

    const ahead = await piotr.ok("GET", `${o}/worktime?from=${day(20)}&to=${day(45)}`);
    assert.ok(ahead.absences.length >= 8 && ahead.absences.length <= 10, `${ahead.absences.length} vacation days`);
    assert.ok(ahead.absences.every((x: { userId: string; kind: string }) => x.userId === people.piotr && x.kind === "vacation"));
    const seenByPiotr = await piotr.ok("GET", `${o}/worktime?from=${day(-32)}&to=${day(2)}`);
    assert.deepEqual(seenByPiotr.absences, [], "a colleague's sick leave is not shown to employees");
  });

  test("its people can carry on working with the seeded data, each within their role", async () => {
    const [tomorrowPlus, today] = [day(2), day(0)];
    const fans = (await piotr.ok("GET", `${o}/tickets`)).find((t: Ticket) => t.key === "GZD-1");
    const item = (await piotr.ok("GET", `${o}/tickets/${fans.id}`)).checklist[2];
    await piotr.ok("PATCH", `${o}/tickets/${fans.id}/checklist/${item.id}`, { done: true });
    assert.equal((await jan.ok("GET", `${o}/tickets/${fans.id}`)).checklistDone, 3);

    await piotr.ok("PUT", `${o}/worktime/${people.piotr}/${today}`, { minutes: 450, note: "Obora" });
    const recorded = (await jan.ok("GET", `${o}/worktime?from=${today}&to=${today}&userId=${people.piotr}`)).days;
    assert.deepEqual(recorded.map((d: { minutes: number; note: string; updatedBy: string }) => [d.minutes, d.note, d.updatedBy]), [[450, "Obora", people.piotr]]);
    const future = await piotr.call("PUT", `${o}/worktime/${people.piotr}/${tomorrowPlus}`, { minutes: 450 });
    assert.deepEqual([future.status, future.body.error], [400, "future_date"]);

    const asEmployee = await piotr.call("POST", `${o}/assets`, { kind: "machine", name: "Not mine to add", type: "tractor" });
    assert.deepEqual([asEmployee.status, asEmployee.body.error], [403, "forbidden"]);
    const anna = await signIn("anna@example.com", SEED_PASSWORD);
    assert.equal((await anna.call("POST", `${o}/assets`, { kind: "machine", name: "Kosiarka", type: "mower" })).status, 200);
    // Six machines, five buildings, three fields and the mower.
    assert.equal((await jan.ok("GET", `${o}/assets`)).length, 15);
  });
});
