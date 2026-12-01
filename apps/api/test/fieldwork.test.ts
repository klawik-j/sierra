import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ActivityDto, CropDto, TreatmentDto, YieldDto } from "@sierra/shared";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;
let ids: { owner: string; worker: string };

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  ({ ids } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const asset = async (kind: string, name: string, type: string, base = a, c = owner) => (await c.ok("POST", `${base}/assets`, { kind, name, type })).id as string;
const product = async (name: string, kind = "plant_protection", unit = "l") => (await owner.ok("POST", `${a}/products`, { name, kind, unit })).id as string;
const crops = (query = "") => owner.ok<CropDto[]>("GET", `${a}/crops${query}`);
const treatments = (query = "", c = owner) => c.ok<TreatmentDto[]>("GET", `${a}/treatments${query}`);
const yields = (query = "") => owner.ok<YieldDto[]>("GET", `${a}/yields${query}`);

describe("seasons and crops", () => {
  test("a field carries a crop per season, or several: a catch crop after the main one, or a split field", async () => {
    const f = await asset("field", "Za lasem", "arable");
    const wheat = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "winter_wheat", variety: "RGT Kilimanjaro" })).id;
    await admin.ok("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "catch_crop", role: "catch" });
    await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "other", name: "Facelia", areaHa: 1.5 });
    const all = await crops(`?fieldId=${f}`);
    assert.deepEqual(
      all.map((c) => [c.season, c.crop, c.role]),
      [
        [2026, "other", "main"],
        [2027, "winter_wheat", "main"],
        [2027, "catch_crop", "catch"],
      ],
    );
    assert.equal(all[0]!.fieldName, "Za lasem");
    assert.equal((await crops("?season=2027")).filter((c) => c.fieldId === f).length, 2);
    await owner.ok("PUT", `${a}/crops/${wheat}`, { season: 2027, crop: "winter_triticale", variety: null });
    assert.equal((await crops(`?fieldId=${f}`)).find((c) => c.id === wheat)!.crop, "winter_triticale");
    assert.equal((await owner.call("GET", `${a}/crops?season=abc`)).status, 400);
  });

  test("planning crops is for managers; everyone can see them", async () => {
    const f = await asset("field", "Plan", "arable");
    assert.equal((await worker.call("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "oats" })).status, 403);
    const id = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "oats" })).id;
    assert.equal((await worker.call("PUT", `${a}/crops/${id}`, { season: 2027, crop: "peas" })).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/crops/${id}`)).status, 403);
    assert.ok((await worker.ok<CropDto[]>("GET", `${a}/crops`)).some((c) => c.id === id));
  });

  test("a crop goes on a field of the farm, not on a machine or another farm's field", async () => {
    const machine = await asset("machine", "Ursus", "tractor");
    assert.equal((await owner.call("POST", `${a}/crops`, { fieldId: machine, season: 2027, crop: "oats" })).status, 404);
    const theirs = await asset("field", "Obce", "arable", b, stranger);
    assert.equal((await owner.call("POST", `${a}/crops`, { fieldId: theirs, season: 2027, crop: "oats" })).status, 404);
  });

  test("a crop with records cannot be deleted; a corrected season carries its records along", async () => {
    const f = await asset("field", "Sezon", "arable");
    const empty = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2030, crop: "oats" })).id;
    await owner.ok("DELETE", `${a}/crops/${empty}`);
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "winter_rapeseed" })).id;
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, cropId: crop, season: 2026, kind: "sowing", date: "2026-08-25", areaHa: 3 });
    await owner.ok("POST", `${a}/yields`, { fieldId: f, cropId: crop, season: 2026, areaHa: 3, quantity: 10, unit: "t" });
    const refused = await owner.call("DELETE", `${a}/crops/${crop}`);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "crop_in_use");
    assert.equal((await crops(`?fieldId=${f}`))[0]!.recordCount, 2);
    // Sown in August 2026, so it is the 2027 harvest.
    await owner.ok("PUT", `${a}/crops/${crop}`, { season: 2027, crop: "winter_rapeseed" });
    assert.equal((await treatments(`?fieldId=${f}`))[0]!.season, 2027);
    assert.equal((await yields(`?fieldId=${f}`))[0]!.season, 2027);
  });

  test("work recorded before the crop was set joins it when it is the season's only crop", async () => {
    const f = await asset("field", "Najpierw zabieg", "arable");
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "tillage", date: "2026-08-12", areaHa: 3 });
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2026, kind: "harvest", date: "2026-08-02", areaHa: 3 });
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "winter_barley" })).id;
    const got = await treatments(`?fieldId=${f}`);
    assert.equal(got.find((t) => t.season === 2027)!.cropId, crop);
    assert.equal(got.find((t) => t.season === 2026)!.cropId, null, "another season is left alone");
    const second = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "oats" })).id;
    await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "peas" });
    assert.equal((await treatments(`?fieldId=${f}`)).find((t) => t.season === 2026)!.cropId, second);
  });
});

describe("treatments", () => {
  test("a spraying with several products: doses, totals, machines, who did it and the ticket it came from", async () => {
    const f = await asset("field", "Oprysk", "arable");
    const tractor = await asset("machine", "Zetor", "tractor");
    const sprayer = await asset("machine", "Pilmet", "sprayer");
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2027, crop: "winter_wheat" })).id;
    const herbicide = await product("Komplet 560 SC");
    const adjuvant = await product("Atpolan", "other", "ml");
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Oprysk pszenicy", assetIds: [f], assigneeIds: [ids.worker] })).id;
    await worker.ok("PATCH", `${a}/tickets/${ticket}`, { status: "done" });
    const id = (
      await worker.ok("POST", `${a}/treatments`, {
        fieldId: f,
        cropId: crop,
        season: 2000,
        kind: "spraying",
        date: day(-1),
        startTime: "07:15",
        areaHa: 4,
        ticketId: ticket,
        machineIds: [tractor, sprayer],
        reason: "Chwasty jednoliścienne",
        bbch: 12,
        waterLPerHa: 200,
        notes: "Wiatr słaby",
        products: [
          { productId: herbicide, dose: 0.5 },
          { productId: adjuvant, quantity: 300 },
        ],
      })
    ).id;
    const [got] = await treatments(`?ticketId=${ticket}`, worker);
    assert.equal(got!.id, id);
    assert.equal(got!.season, 2027, "the crop's season wins");
    assert.equal(got!.performedBy, ids.worker);
    assert.equal(got!.createdBy, ids.worker);
    assert.equal(got!.fieldName, "Oprysk");
    assert.deepEqual(got!.machineIds.sort(), [tractor, sprayer].sort());
    assert.deepEqual(
      got!.products.map((p) => [p.productName, p.unit, p.dose, p.quantity]),
      [
        ["Komplet 560 SC", "l", 0.5, 2],
        ["Atpolan", "ml", 75, 300],
      ],
    );
    const activity = await owner.ok<{ entityId: string; action: string }[]>("GET", `${a}/activity?limit=10`);
    assert.ok(activity.some((x) => x.entityId === f && x.action === "treatmentAdded"));
    const detail = await owner.ok<{ activity: ActivityDto[] }>("GET", `${a}/tickets/${ticket}`);
    assert.ok(detail.activity.some((x) => x.action === "treatmentAdded"), "the ticket's history says the treatment was recorded");
  });

  test("an employee changes and removes their own records only; managers any", async () => {
    const f = await asset("field", "Własne", "arable");
    const mine = (await worker.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "tillage", date: day(), areaHa: 2 })).id;
    const theirs = (await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "tillage", date: day(), areaHa: 2 })).id;
    const edit = { fieldId: f, season: 2027, kind: "tillage", date: day(), areaHa: 1.5, notes: "Talerzówka" };
    await worker.ok("PUT", `${a}/treatments/${mine}`, edit);
    assert.equal((await worker.call("PUT", `${a}/treatments/${theirs}`, edit)).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/treatments/${theirs}`)).status, 403);
    await admin.ok("PUT", `${a}/treatments/${mine}`, { ...edit, areaHa: 1.75 });
    assert.equal((await treatments(`?fieldId=${f}`)).find((t) => t.id === mine)!.areaHa, 1.75);
    await worker.ok("DELETE", `${a}/treatments/${mine}`);
    await owner.ok("DELETE", `${a}/treatments/${theirs}`);
    assert.deepEqual(await treatments(`?fieldId=${f}`), []);
  });

  test("an edit replaces the products and machines", async () => {
    const f = await asset("field", "Zmiana", "arable");
    const seed = await product("Rzepak hybrydowy", "seed", "su");
    const npk = await product("Polifoska 6", "fertilizer", "kg");
    const seeder = await asset("machine", "Siewnik", "seeder");
    const id = (await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "sowing", date: day(), areaHa: 5, machineIds: [seeder], products: [{ productId: seed, dose: 1 }] })).id;
    await owner.ok("PUT", `${a}/treatments/${id}`, { fieldId: f, season: 2027, kind: "fertilizing", date: day(), areaHa: 5, products: [{ productId: npk, dose: 200, quantity: 980 }] });
    const [got] = await treatments(`?fieldId=${f}`);
    assert.equal(got!.kind, "fertilizing");
    assert.deepEqual(got!.machineIds, []);
    assert.deepEqual(got!.products.map((p) => [p.productName, p.dose, p.quantity]), [["Polifoska 6", 200, 980]]);
  });

  test("everything a treatment points at must belong to the farm and fit", async () => {
    const f = await asset("field", "Odwołania", "arable");
    const other = await asset("field", "Inne pole", "arable");
    const otherCrop = (await owner.ok("POST", `${a}/crops`, { fieldId: other, season: 2027, crop: "oats" })).id;
    const building = await asset("building", "Stodoła", "barn");
    const theirProduct = (await stranger.ok("POST", `${b}/products`, { name: "Obcy", kind: "other", unit: "kg" })).id;
    const theirTicket = (await stranger.ok("POST", `${b}/tickets`, { title: "Obce" })).id;
    const base = { fieldId: f, season: 2027, kind: "other", date: day(), areaHa: 1 };
    const status = async (extra: object) => (await owner.call("POST", `${a}/treatments`, { ...base, ...extra })).status;
    assert.equal(await status({ cropId: otherCrop }), 400, "a crop of another field");
    assert.equal(await status({ machineIds: [building] }), 400, "a building is not a machine");
    assert.equal(await status({ products: [{ productId: theirProduct, dose: 1 }] }), 400);
    assert.equal(await status({ ticketId: theirTicket }), 404);
    assert.equal(await status({ performedBy: "nobody" }), 400);
    assert.equal(await status({ fieldId: building }), 404);
    const mine = (await owner.ok("POST", `${a}/treatments`, base)).id;
    assert.equal((await stranger.call("PUT", `${b}/treatments/${mine}`, base)).status, 404);
    assert.equal((await stranger.call("DELETE", `${b}/treatments/${mine}`)).status, 404);
    assert.equal((await stranger.ok<TreatmentDto[]>("GET", `${b}/treatments`)).length, 0);
    assert.equal((await stranger.call("GET", `${a}/treatments`)).status, 404);
  });

  test("a deleted field keeps its history readable", async () => {
    const f = await asset("field", "Sprzedane", "arable");
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "potatoes" })).id;
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, cropId: crop, season: 2026, kind: "harvest", date: "2026-09-20", areaHa: 2 });
    await owner.ok("POST", `${a}/yields`, { fieldId: f, cropId: crop, season: 2026, areaHa: 2, quantity: 70, unit: "t" });
    await owner.ok("DELETE", `${a}/assets/${f}`);
    assert.equal((await treatments(`?fieldId=${f}`))[0]!.fieldName, "Sprzedane");
    assert.equal((await yields(`?fieldId=${f}`))[0]!.fieldName, "Sprzedane");
    assert.equal((await crops(`?fieldId=${f}`))[0]!.fieldName, "Sprzedane");
    assert.equal((await owner.call("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "other", date: day(), areaHa: 1 })).status, 404, "no new work on it");
  });
});

describe("yields", () => {
  test("recorded per crop, by everyone; employees change their own", async () => {
    const f = await asset("field", "Plon", "arable");
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season: 2026, crop: "grain_maize" })).id;
    const id = (await worker.ok("POST", `${a}/yields`, { fieldId: f, cropId: crop, season: 1999, date: "2026-10-28", areaHa: 6, quantity: 612, unit: "dt", moisturePct: 28.5 })).id;
    await owner.ok("POST", `${a}/yields`, { fieldId: f, cropId: crop, season: 2026, areaHa: 6, quantity: 80, unit: "pcs", output: "straw" });
    const got = await yields(`?fieldId=${f}`);
    const grain = got.find((y) => y.id === id)!;
    assert.equal(grain.season, 2026);
    assert.equal(grain.quantity, 612);
    assert.equal(grain.unit, "dt");
    assert.equal(grain.moisturePct, 28.5);
    assert.equal(grain.createdBy, ids.worker);
    const straw = got.find((y) => y.id !== id)!;
    assert.equal(straw.output, "straw");
    assert.equal((await worker.call("PUT", `${a}/yields/${straw.id}`, { fieldId: f, season: 2026, areaHa: 6, quantity: 1, unit: "t" })).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/yields/${straw.id}`)).status, 403);
    await worker.ok("PUT", `${a}/yields/${id}`, { fieldId: f, cropId: crop, season: 2026, areaHa: 6, quantity: 60, unit: "t" });
    assert.equal((await yields(`?season=2026`)).find((y) => y.id === id)!.unit, "t");
    await worker.ok("DELETE", `${a}/yields/${id}`);
    assert.equal((await stranger.call("DELETE", `${b}/yields/${straw.id}`)).status, 404);
    assert.equal((await stranger.ok<YieldDto[]>("GET", `${b}/yields`)).length, 0);
    const activity = await owner.ok<{ entityId: string; action: string }[]>("GET", `${a}/activity?limit=20`);
    assert.ok(activity.some((x) => x.entityId === f && x.action === "yieldAdded"));
  });
});
