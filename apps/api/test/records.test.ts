import assert from "node:assert/strict";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import { workSeason, type FieldCardDto, type ProtectionRecordDto, type RegisterProductDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69 } from "./fields-geoportal-fake.js";
import { startRegisterFake } from "./products-register-fake.js";
import { addMember, day, png, startApp, stopApp, twoFarms, upload, type Client } from "./helpers.js";

let owner: Client, worker: Client, stranger: Client;
let a: string, b: string, orgA: string;
let ids: { owner: string; worker: string };

let register: Awaited<ReturnType<typeof startRegisterFake>>;

before(async () => {
  register = await startRegisterFake();
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000", SOR_API_URL: register.url });
  const farms = await twoFarms();
  ({ ownerA: owner, workerA: worker, ownerB: stranger, ids, orgA } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

beforeEach(() => {
  mock.restoreAll();
  resetGeoportal();
  fakeGeoportal();
});

after(async () => {
  mock.restoreAll();
  await stopApp();
});

const field = async (name: string, base = a, c = owner) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable" })).id as string;
const product = async (name: string, registrationNo: string | null, kind = "plant_protection", base = a, c = owner) => (await c.ok("POST", `${base}/products`, { name, kind, unit: "l", registrationNo })).id as string;
const record = (query: string, c = owner, base = a) => c.ok<ProtectionRecordDto>("GET", `${base}/records/protection${query}`);
const card = (id: string, season: number, c = owner, base = a) => c.ok<FieldCardDto>("GET", `${base}/records/fields/${id}?season=${season}`);
const spraying = (fieldId: string, cropId: string | null, over: Record<string, unknown> = {}, c = owner) =>
  c.ok("POST", `${a}/treatments`, { fieldId, cropId, season: 2027, kind: "spraying", date: "2027-04-20", startTime: "06:30", areaHa: 4, bbch: 25, reason: "Chwasty dwuliścienne", waterLPerHa: 200, products: [], ...over }) as Promise<{ id: string }>;

describe("the plant protection record", () => {
  let wheatField: string, wheat: string, herbicide: string, fungicide: string, fertilizer: string;

  before(async () => {
    wheatField = await field("Za lasem");
    await owner.ok("POST", `${a}/fields/${wheatField}/parcels`, { teryt: GOSLINOWO_64 });
    await owner.ok("POST", `${a}/fields/${wheatField}/parcels`, { teryt: GOSLINOWO_69 });
    wheat = (await owner.ok("POST", `${a}/crops`, { fieldId: wheatField, season: 2027, crop: "winter_wheat" })).id;
    herbicide = await product("Mustang Forte 195 SE", "R-47/2011");
    fungicide = await product("Fungicyd bez numeru", null);
    fertilizer = await product("RSM 32", null, "fertilizer");
    await spraying(wheatField, wheat, { products: [{ productId: herbicide, dose: 0.8 }, { productId: fertilizer, dose: 100 }] });
    await spraying(wheatField, wheat, { date: "2027-05-10", startTime: null, bbch: null, reason: null, products: [{ productId: fungicide, dose: 1 }] }, worker);
    await spraying(wheatField, wheat, { status: "planned", date: "2027-06-01", products: [{ productId: herbicide, dose: 0.8 }] });
  });

  test("a line per plant protection product of each done treatment, with every item of the record; plans are left out", async () => {
    const got = await record("?from=2027-01-01&to=2027-12-31");
    assert.deepEqual([got.from, got.to, got.season], ["2027-01-01", "2027-12-31", null]);
    assert.equal(got.rows.length, 2, "the planned spraying and the fertilizer are not in it");
    const [first, second] = got.rows;
    assert.deepEqual(
      [first!.date, first!.startTime, first!.fieldName, first!.crop, first!.eppoCode, first!.bbch, first!.productName, first!.registrationNo, first!.dose, first!.unit, first!.quantity, first!.areaHa, first!.reason, first!.performedByName, first!.waterLPerHa, first!.gaps],
      ["2027-04-20", "06:30", "Za lasem", "winter_wheat", "TRZAW", 25, "Mustang Forte 195 SE", "R-47/2011", 0.8, "l", 3.2, 4, "Chwasty dwuliścienne", "Olga Owner", 200, []],
    );
    assert.deepEqual(
      first!.parcels.map((p) => [p.teryt, p.number, p.precinct]),
      [
        [GOSLINOWO_64, "64", "Goślinowo"],
        [GOSLINOWO_69, "69", "Goślinowo"],
      ],
    );
    assert.deepEqual([second!.date, second!.performedByName, second!.createdBy, second!.gaps], ["2027-05-10", "Wanda Worker", ids.worker, ["registrationNo", "startTime", "bbch", "reason"]]);
  });

  test("a period of days, a season, or this calendar year by default", async () => {
    assert.deepEqual(
      (await record("?from=2027-05-01&to=2027-05-31")).rows.map((r) => r.date),
      ["2027-05-10"],
    );
    assert.deepEqual(
      (await record("?from=2027-04-20&to=2027-04-20")).rows.map((r) => r.date),
      ["2027-04-20"],
      "both ends count",
    );
    const bySeason = await record("?season=2027");
    assert.deepEqual([bySeason.season, bySeason.from, bySeason.rows.length], [2027, null, 2]);
    const year = new Date().getFullYear();
    const byDefault = await record("");
    assert.deepEqual([byDefault.from, byDefault.to], [`${year}-01-01`, `${year}-12-31`]);
  });

  test("a wrong period is refused", async () => {
    for (const query of ["?from=2027-02-30&to=2027-03-01", "?from=2027-05-01&to=2027-04-01", "?from=abc", "?season=12"]) {
      const res = await owner.call("GET", `${a}/records/protection${query}`);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error, "validation", query);
    }
  });

  test("everyone in the farm reads it, employees too", async () => {
    assert.equal((await record("?season=2027", worker)).rows.length, 2);
  });

  test("a done spraying without a plant protection product is a line asking for one", async () => {
    const f = await field("Dolina");
    await spraying(f, null, { date: "2026-03-03", products: [{ productId: fertilizer, dose: 50 }] });
    const got = await record("?from=2026-03-01&to=2026-03-31");
    assert.deepEqual(
      got.rows.map((r) => [r.fieldName, r.productId, r.gaps]),
      [["Dolina", null, ["product", "crop", "location"]]],
    );
  });

  test("a product linked to the register without a number of its own takes the register's", async () => {
    mock.restoreAll();
    const { syncRegister } = await import("../src/features/products/index.js");
    await syncRegister();
    const [entry] = await owner.ok<RegisterProductDto[]>("GET", `${a}/register/products?q=tebu`);
    const linked = (await owner.ok("POST", `${a}/products`, { name: "Mój Tebu", kind: "plant_protection", unit: "l", registerId: entry!.id })).id;
    const f = await field("Rejestr");
    await spraying(f, null, { date: "2026-04-04", products: [{ productId: linked, dose: 1 }] });
    const [row] = (await record("?from=2026-04-04&to=2026-04-04")).rows;
    assert.deepEqual([row!.productName, row!.registrationNo], ["Mój Tebu", entry!.registrationNo]);
  });

  test("a deleted field's lines stay, with the parcels it lay on", async () => {
    const sold = await field("Sprzedane");
    await owner.ok("POST", `${a}/fields/${sold}/parcels`, { teryt: GOSLINOWO_64 });
    await spraying(sold, null, { date: "2025-06-02", products: [{ productId: herbicide, dose: 1 }] });
    await owner.ok("DELETE", `${a}/assets/${sold}`);
    const [row] = (await record("?from=2025-06-01&to=2025-06-30")).rows;
    assert.deepEqual([row!.fieldName, row!.fieldDeleted, row!.parcels.map((p) => p.teryt), row!.gaps], ["Sprzedane", true, [GOSLINOWO_64], ["crop"]]);
  });

  test("who did it stays named after they leave the farm", async () => {
    const leaver = await addMember(owner, orgA, "leaver@example.com", "Lena Leaver", "employee");
    const f = await field("Łąka");
    await spraying(f, null, { date: "2024-07-07", products: [{ productId: herbicide, dose: 1 }] }, leaver.c);
    await owner.ok("PATCH", `${a}/members/${leaver.userId}`, { active: false });
    assert.equal((await record("?from=2024-07-01&to=2024-07-31")).rows[0]!.performedByName, "Lena Leaver");
  });

  test("another farm sees none of it", async () => {
    const theirs = await record("?from=2020-01-01&to=2030-12-31", stranger, b);
    assert.deepEqual(theirs.rows, []);
    assert.equal((await stranger.call("GET", `${a}/records/protection`)).status, 404);
  });
});

describe("the field card", () => {
  const season = workSeason(day());

  test("the land, the season's crops, done treatments oldest first, yields and photos, no prices", async () => {
    const f = await field("Karta");
    await owner.ok("PATCH", `${a}/assets/${f}`, { details: { usableAreaHa: 4.5 } });
    await owner.ok("POST", `${a}/fields/${f}/parcels`, { teryt: GOSLINOWO_64 });
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: f, season, crop: "spring_barley", variety: "Planet" })).id;
    const herbicide = await product("Chwastox", "R-1/2020");
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, cropId: crop, season, kind: "sowing", date: `${season}-04-02`, areaHa: 4.5 });
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, cropId: crop, season, kind: "spraying", date: `${season}-05-01`, areaHa: 4.5, products: [{ productId: herbicide, dose: 1 }] });
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, cropId: crop, season, kind: "spraying", status: "planned", date: `${season}-06-01`, areaHa: 4.5 });
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: season - 1, kind: "tillage", date: `${season - 1}-03-01`, areaHa: 4.5 });
    await owner.ok("POST", `${a}/yields`, { fieldId: f, cropId: crop, season, date: `${season}-07-30`, areaHa: 4.5, quantity: 25, unit: "t" });
    const photo = await upload(owner, orgA, { ownerType: "asset", ownerId: f, tag: "other" }, { name: "pole.png", type: "image/png", data: await png() });
    assert.equal(photo.status, 200);

    const got = await card(f, season);
    assert.equal(got.season, season);
    assert.deepEqual([got.field.name, got.field.type, got.field.deleted, got.field.areaHa, got.field.areaBasis, got.field.usableAreaHa, got.field.parcelsAreaHa], ["Karta", "arable", false, 4.5, "usable", 4.5, 4.87]);
    assert.equal("boundary" in got.field, false, "no outline: the card is a document");
    assert.deepEqual(
      got.parcels.map((p) => [p.teryt, p.areaHa, p.areaSource]),
      [[GOSLINOWO_64, 4.87, "registry"]],
    );
    assert.ok(got.parcels[0]!.soilClasses.length > 0);
    assert.deepEqual(
      got.crops.map((c) => [c.crop, c.variety, c.eppoCode]),
      [["spring_barley", "Planet", "HORVS"]],
    );
    assert.deepEqual(
      got.treatments.map((t) => [t.kind, t.date]),
      [
        ["sowing", `${season}-04-02`],
        ["spraying", `${season}-05-01`],
      ],
      "the plan and the other season's tillage are not on it",
    );
    assert.deepEqual(got.treatments[1]!.products.map((l) => [l.productName, l.dose, l.quantity]), [["Chwastox", 1, 4.5]]);
    assert.deepEqual(
      got.yields.map((y) => [y.quantity, y.unit]),
      [[25, "t"]],
    );
    assert.deepEqual(
      got.photos.map((p) => p.id),
      [photo.body.id],
    );
    assert.doesNotMatch(JSON.stringify(got), /"\w*(price|amount|gross|net|cost)\w*":/i, "no money in it");

    const other = await card(f, 2001);
    assert.deepEqual([other.crops, other.treatments, other.yields, other.photos], [[], [], [], []], "another season's card is empty");
    assert.equal((await card(f, season, worker)).treatments.length, 2, "employees read it too");
  });

  test("a deleted field still has its card, with the area and parcels it had", async () => {
    const f = await field("Dawne");
    await owner.ok("POST", `${a}/fields/${f}/parcels`, { teryt: GOSLINOWO_69 });
    await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2026, kind: "tillage", date: "2026-03-01", areaHa: 2 });
    await owner.ok("DELETE", `${a}/assets/${f}`);
    const got = await card(f, 2026);
    assert.deepEqual([got.field.deleted, got.parcels.map((p) => p.teryt), got.treatments.length, got.photos], [true, [GOSLINOWO_69], 1, []]);
    assert.ok(got.field.areaHa! > 0);
  });

  test("only a field of this farm has a card, for a season given", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Ursus", type: "tractor" })).id;
    assert.equal((await owner.call("GET", `${a}/records/fields/${machine}?season=2027`)).status, 404);
    const theirs = await field("Obce", b, stranger);
    assert.equal((await owner.call("GET", `${a}/records/fields/${theirs}?season=2027`)).status, 404);
    assert.equal((await stranger.call("GET", `${b}/records/fields/${theirs}?season=2027`)).status, 200);
    assert.equal((await stranger.call("GET", `${a}/records/fields/${theirs}?season=2027`)).status, 404);
    const mine = await field("Bez sezonu");
    assert.equal((await owner.call("GET", `${a}/records/fields/${mine}`)).status, 400);
    assert.equal((await owner.call("GET", `${a}/records/fields/nope?season=2027`)).status, 404);
  });
});
