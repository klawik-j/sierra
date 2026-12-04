import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { CropDto, RotationCopyDto, RotationFillDto, TreatmentDto } from "@sierra/shared";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const field = async (name: string, base = a, c = owner) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable" })).id as string;
const crop = async (body: object, base = a, c = owner) => (await c.ok("POST", `${base}/crops`, body)).id as string;
const cropsOf = async (season: number, base = a, c = owner) => c.ok<CropDto[]>("GET", `${base}/crops?season=${season}`);
const fill = (body: object, c = owner, base = a) => c.ok<RotationFillDto>("POST", `${base}/rotation/fill`, body);
const copy = (body: object, c = owner, base = a) => c.ok<RotationCopyDto>("POST", `${base}/rotation/copy`, body);

describe("planned yield on a crop", () => {
  test("is stored per hectare with its unit, changed and cleared through the crop", async () => {
    const f = await field("Plan");
    const id = await crop({ fieldId: f, season: 2040, crop: "winter_wheat", plannedYield: 8.5 });
    let [c] = (await cropsOf(2040)).filter((x) => x.id === id);
    assert.deepEqual([c!.plannedYield, c!.plannedUnit], [8.5, "t"]);
    await owner.ok("PUT", `${a}/crops/${id}`, { season: 2040, crop: "winter_wheat", plannedYield: 85, plannedUnit: "dt" });
    [c] = (await cropsOf(2040)).filter((x) => x.id === id);
    assert.deepEqual([c!.plannedYield, c!.plannedUnit], [85, "dt"]);
    await owner.ok("PUT", `${a}/crops/${id}`, { season: 2040, crop: "winter_wheat" });
    [c] = (await cropsOf(2040)).filter((x) => x.id === id);
    assert.deepEqual([c!.plannedYield, c!.plannedUnit], [null, "t"]);
    assert.equal((await owner.call("POST", `${a}/crops`, { fieldId: f, season: 2041, crop: "oats", plannedYield: 0 })).status, 400);
  });

  test("one plan for every field of a crop in a season, the farm's own crops by name, nothing in other seasons or farms", async () => {
    const [x, y, z] = [await field("Plan X"), await field("Plan Y"), await field("Plan Z")];
    const wx = await crop({ fieldId: x, season: 2042, crop: "winter_wheat" });
    const wy = await crop({ fieldId: y, season: 2042, crop: "winter_wheat", plannedYield: 6 });
    const oz = await crop({ fieldId: z, season: 2042, crop: "oats" });
    const later = await crop({ fieldId: x, season: 2043, crop: "winter_wheat" });
    const phacelia = await crop({ fieldId: z, season: 2042, crop: "other", name: "Facelia", role: "catch" });
    const theirs = await crop({ fieldId: await field("Their plan", b, stranger), season: 2042, crop: "winter_wheat" }, b, stranger);

    const res = await owner.ok<{ updated: number }>("PUT", `${a}/rotation/planned-yield`, { season: 2042, crop: "winter_wheat", plannedYield: 8, plannedUnit: "t" });
    assert.equal(res.updated, 2);
    const plan = async (id: string, base = a, c = owner) => (await c.ok<CropDto[]>("GET", `${base}/crops`)).find((x) => x.id === id)!.plannedYield;
    assert.deepEqual([await plan(wx), await plan(wy), await plan(oz), await plan(later)], [8, 8, null, null]);
    assert.equal(await plan(theirs, b, stranger), null, "another farm's crop is untouched");

    assert.equal((await owner.ok<{ updated: number }>("PUT", `${a}/rotation/planned-yield`, { season: 2042, crop: "other", name: "facelia", plannedYield: 20 })).updated, 1);
    assert.equal(await plan(phacelia), 20);
    await admin.ok("PUT", `${a}/rotation/planned-yield`, { season: 2042, crop: "winter_wheat", plannedYield: null });
    assert.equal(await plan(wy), null, "an empty plan clears it");
  });
});

describe("one crop on several fields", () => {
  test("creates crops where a field has none and changes the crop of the same role where it has one", async () => {
    const [n, s, e] = [await field("Fill N"), await field("Fill S"), await field("Fill E")];
    const old = await crop({ fieldId: s, season: 2045, crop: "spring_barley", variety: "Ella", plannedYield: 5 });
    const catchCrop = await crop({ fieldId: e, season: 2045, crop: "catch_crop", role: "catch" });
    // Work recorded on a field before its crop was set joins the new crop, as when one crop is added.
    await owner.ok("POST", `${a}/treatments`, { fieldId: n, season: 2045, kind: "tillage", date: day(), areaHa: 3 });

    assert.deepEqual(await fill({ season: 2045, fieldIds: [n, s, e], crop: "winter_wheat", variety: "Patras", plannedYield: 8 }), { created: 2, updated: 1 });
    const crops = await cropsOf(2045);
    const of = (fieldId: string) => crops.filter((c) => c.fieldId === fieldId);
    assert.deepEqual(
      of(s).map((c) => [c.id, c.crop, c.variety, c.plannedYield]),
      [[old, "winter_wheat", "Patras", 8]],
    );
    assert.deepEqual(of(e).map((c) => [c.role, c.crop]).sort(), [
      ["catch", "catch_crop"],
      ["main", "winter_wheat"],
    ]);
    assert.ok(of(e).some((c) => c.id === catchCrop), "a crop of the other role stays");
    const [tillage] = await owner.ok<TreatmentDto[]>("GET", `${a}/treatments?fieldId=${n}`);
    assert.equal(tillage!.cropId, of(n)[0]!.id);

    await fill({ season: 2045, fieldIds: [s], crop: "winter_wheat" });
    assert.equal((await cropsOf(2045)).find((c) => c.id === old)!.plannedYield, 8, "the same crop without a plan keeps its plan");
    await fill({ season: 2045, fieldIds: [s], crop: "oats" });
    assert.equal((await cropsOf(2045)).find((c) => c.id === old)!.plannedYield, null, "another crop does not keep the old plan");
  });

  test("only managers; fields must be the farm's live fields", async () => {
    const f = await field("Fill guard");
    const body = { season: 2046, fieldIds: [f], crop: "oats" };
    assert.equal((await worker.call("POST", `${a}/rotation/fill`, body)).status, 403);
    assert.equal((await worker.call("POST", `${a}/rotation/copy`, { from: 2046, to: 2047 })).status, 403);
    assert.equal((await worker.call("PUT", `${a}/rotation/planned-yield`, { season: 2046, crop: "oats", plannedYield: 4 })).status, 403);
    const theirs = await field("Their field", b, stranger);
    assert.equal((await owner.call("POST", `${a}/rotation/fill`, { ...body, fieldIds: [f, theirs] })).status, 404);
    assert.equal((await stranger.call("POST", `${b}/rotation/fill`, body)).status, 404, "another farm cannot set crops on this farm's field");
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Ciągnik", type: "tractor" })).id as string;
    assert.equal((await owner.call("POST", `${a}/rotation/fill`, { ...body, fieldIds: [machine] })).status, 404);
    const gone = await field("Gone");
    await owner.ok("DELETE", `${a}/assets/${gone}`);
    assert.equal((await owner.call("POST", `${a}/rotation/fill`, { ...body, fieldIds: [gone] })).status, 404);
    assert.equal((await cropsOf(2046)).length, 0, "nothing was saved");
  });
});

describe("copying a season", () => {
  test("copies every crop of the fields that have none in the target season, never overwriting", async () => {
    const [p, q, r] = [await field("Copy P"), await field("Copy Q"), await field("Copy R")];
    await crop({ fieldId: p, season: 2050, crop: "winter_rapeseed", variety: "Architect", plannedYield: 4, areaHa: 3 });
    await crop({ fieldId: p, season: 2050, crop: "catch_crop", role: "catch" });
    await crop({ fieldId: q, season: 2050, crop: "winter_wheat" });
    const kept = await crop({ fieldId: q, season: 2051, crop: "sugar_beet" });
    await crop({ fieldId: r, season: 2050, crop: "oats" });
    const gone = await field("Copy gone");
    await crop({ fieldId: gone, season: 2050, crop: "oats" });
    await owner.ok("DELETE", `${a}/assets/${gone}`);
    const theirs = await field("Their copy", b, stranger);
    await crop({ fieldId: theirs, season: 2050, crop: "peas" }, b, stranger);

    assert.deepEqual(await copy({ from: 2050, to: 2051, fieldIds: [p, q] }), { created: 2, fields: 1, skipped: 1 });
    const next = await cropsOf(2051);
    assert.deepEqual(next.filter((c) => c.fieldId === q).map((c) => c.id), [kept]);
    const rape = next.find((c) => c.fieldId === p && c.role === "main")!;
    assert.deepEqual([rape.crop, rape.variety, rape.plannedYield, rape.areaHa], ["winter_rapeseed", "Architect", 4, 3]);
    assert.ok(next.some((c) => c.fieldId === p && c.crop === "catch_crop"));
    assert.ok(!next.some((c) => c.fieldId === r), "a field not listed is not copied");

    assert.deepEqual(await copy({ from: 2050, to: 2051 }, admin), { created: 1, fields: 1, skipped: 2 }, "all fields: only R is left; deleted fields are not copied");
    assert.equal((await stranger.ok<CropDto[]>("GET", `${b}/crops?season=2051`)).length, 0, "another farm's crops are not copied");
    assert.deepEqual(await copy({ from: 2050, to: 2049 }), { created: 4, fields: 3, skipped: 0 }, "backwards too");
    assert.equal((await owner.call("POST", `${a}/rotation/copy`, { from: 2050, to: 2050 })).status, 400);
    assert.equal((await owner.call("POST", `${a}/rotation/copy`, { from: 2050, to: 2052, fieldIds: [theirs] })).status, 404);
  });
});
