import assert from "node:assert/strict";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import type { AssetDto, FieldDetailDto, FieldDto, ParcelLookupDto, ParcelRefDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69, MUNIAKOWICE_500, POINT_IN_64 } from "./fields-geoportal-fake.js";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, worker: Client, stranger: Client;
let a: string, b: string;
let geoportal: ReturnType<typeof fakeGeoportal>;

/** Farm A through its owner by default; pass `other()` to act as farm B, which starts every test without land. */
type Farm = { c: Client; base: string };
const mine = (): Farm => ({ c: owner, base: a });
const other = (): Farm => ({ c: stranger, base: b });
const newField = async (name: string, details: object = {}, farm = mine()) => (await farm.c.ok("POST", `${farm.base}/assets`, { kind: "field", name, type: "arable", details })).id as string;
const add = (fieldId: string, teryt: string, farm = mine()) => farm.c.ok<{ id: string }>("POST", `${farm.base}/fields/${fieldId}/parcels`, { teryt });
const detail = (fieldId: string, farm = mine()) => farm.c.ok<FieldDetailDto>("GET", `${farm.base}/fields/${fieldId}`);

before(async () => {
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000" });
  const farms = await twoFarms();
  ({ ownerA: owner, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

beforeEach(() => {
  mock.restoreAll();
  resetGeoportal();
  geoportal = fakeGeoportal();
});

after(async () => {
  mock.restoreAll();
  await stopApp();
});

describe("a field is an asset", () => {
  test("created, listed, typed and linked to tickets like a machine or a building", async () => {
    const id = await newField("Pole za lasem", { usableAreaHa: 5.5 });
    const asset = await owner.ok<AssetDto>("GET", `${a}/assets/${id}`);
    assert.equal(asset.kind, "field");
    assert.equal(asset.type, "arable");
    assert.equal(asset.details.usableAreaHa, 5.5);

    const bad = await owner.call("POST", `${a}/assets`, { kind: "field", name: "x", type: "tractor" });
    assert.equal(bad.status, 400, "a machine type is not a field type");
    assert.equal((await owner.call("POST", `${a}/assets`, { kind: "field", name: "x", type: "arable", details: { usableAreaHa: 0 } })).status, 400);

    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Orka", assetIds: [id] })).id;
    assert.deepEqual((await owner.ok("GET", `${a}/tickets/${ticket}`)).assetIds, [id]);
    await owner.ok("POST", `${a}/notes`, { body: "Mokro w dolinie", assetId: id });
    assert.equal((await owner.ok("GET", `${a}/activity?limit=5`)).some((x: { entityId: string; action: string }) => x.entityId === id && x.action === "created"), true);
  });

  test("machines and buildings are untouched by the new kind", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Deere", type: "tractor", details: { plate: "PO 1" } })).id;
    const got = await owner.ok<AssetDto>("GET", `${a}/assets/${machine}`);
    assert.equal(got.details.plate, "PO 1");
    assert.equal(got.details.usableAreaHa, null);
    assert.equal((await owner.call("GET", `${a}/fields/${machine}`)).status, 404, "a machine has no land");
    assert.equal((await owner.call("POST", `${a}/fields/${machine}/parcels`, { teryt: GOSLINOWO_64 })).status, 404);
    assert.equal((await owner.ok<FieldDto[]>("GET", `${a}/fields`)).some((f) => f.assetId === machine), false);
  });

  test("a new field has no land yet", async () => {
    const id = await newField("Puste");
    const field = await detail(id);
    assert.deepEqual(field, { assetId: id, boundary: null, boundarySource: "parcels", boundaryAreaHa: null, parcelCount: 0, parcelsAreaHa: null, parcelsAreaOfficial: false, areaHa: null, areaBasis: null, soilClasses: [], parcelTeryts: [], pastAreas: [], excludedAreaHa: 0, treatableAreaHa: null, exclusionCount: 0, parcels: [], exclusions: [] });
  });
});

describe("Geoportal import", () => {
  test("search by precinct and number, preview, add: boundary, official area and classes are saved", async () => {
    const id = await newField("Goślinowo");
    const found = await owner.ok<ParcelRefDto[]>("GET", `${a}/geoportal/parcels?precinct=${encodeURIComponent("Goślinowo")}&number=64`);
    assert.deepEqual(found.map((p) => [p.teryt, p.commune]), [[GOSLINOWO_64, "Gniezno"]]);
    const preview = await owner.ok<ParcelLookupDto>("GET", `${a}/geoportal/parcel?teryt=${encodeURIComponent(GOSLINOWO_64)}`);
    assert.equal(preview.registry, "ok");
    const before = geoportal.calls.length;
    await add(id, GOSLINOWO_64);
    assert.equal(geoportal.calls.length, before, "adding what was just previewed does not ask Geoportal again");

    const field = await detail(id);
    assert.equal(field.parcels.length, 1);
    const parcel = field.parcels[0];
    assert.deepEqual(
      [parcel.teryt, parcel.number, parcel.precinct, parcel.commune, parcel.areaHa, parcel.areaSource, parcel.computedAreaHa, parcel.soilClasses],
      [GOSLINOWO_64, "64", "Goślinowo", "Gniezno", 4.87, "registry", 4.8752, ["RIIIa", "RIIIb"]],
    );
    assert.deepEqual(field.boundary, parcel.geometry, "one parcel: the field's outline is the parcel's");
    assert.deepEqual([field.boundarySource, field.boundaryAreaHa, field.parcelsAreaHa, field.parcelsAreaOfficial, field.areaHa, field.areaBasis], ["parcels", 4.8752, 4.87, true, 4.87, "parcels"]);
    assert.deepEqual(field.soilClasses, ["RIIIa", "RIIIb"]);
    const log = (await owner.ok("GET", `${a}/activity?limit=5`)).find((x: { action: string }) => x.action === "parcelAdded");
    assert.deepEqual([log.entityId, log.data.teryt, log.data.number], [id, GOSLINOWO_64, "64"]);
  });

  test("tap on the map: the parcel under the point", async () => {
    const id = await newField("Z mapy");
    const hit = await owner.ok<ParcelLookupDto>("GET", `${a}/geoportal/parcel-at?lon=${POINT_IN_64.lon}&lat=${POINT_IN_64.lat}`);
    assert.equal(hit.teryt, GOSLINOWO_64);
    await add(id, hit.teryt);
    assert.equal((await detail(id)).parcelCount, 1);
    assert.equal((await owner.call("GET", `${a}/geoportal/parcel-at?lon=18.5&lat=54.85`)).body.error, "parcel_not_found");
    assert.equal((await owner.call("GET", `${a}/geoportal/parcel-at?lon=2.35&lat=48.85`)).status, 400, "outside Poland");
  });

  test("several parcels: one merged outline, areas added up, adding twice changes nothing", async () => {
    const id = await newField("Dwie działki");
    await add(id, GOSLINOWO_64);
    await add(id, GOSLINOWO_69);
    await add(id, GOSLINOWO_64);
    const field = await detail(id);
    assert.deepEqual(field.parcels.map((p) => p.number), ["64", "69"]);
    assert.equal(field.boundary!.type, "Polygon", "neighbours are dissolved");
    assert.equal(field.parcelsAreaHa, 6.18, "4.87 + 1.31");
    assert.equal(field.parcelsAreaOfficial, true);
    assert.ok(Math.abs(field.boundaryAreaHa! - (4.8752 + 1.3232)) < 0.001);
    const listed = (await owner.ok<FieldDto[]>("GET", `${a}/fields`)).find((f) => f.assetId === id)!;
    const { parcels: _, exclusions: __, ...summary } = field;
    assert.deepEqual(listed, summary, "the list carries the same summary without the parcels");
  });

  test("usable area wins over the registered one for per-hectare figures", async () => {
    const id = await newField("Z miedzą");
    await add(id, GOSLINOWO_64);
    await owner.ok("PATCH", `${a}/assets/${id}`, { details: { usableAreaHa: 4.5 } });
    const field = await detail(id);
    assert.deepEqual([field.areaHa, field.areaBasis, field.parcelsAreaHa], [4.5, "usable", 4.87]);
  });

  test("no figures in the register: the boundary is kept and the area is marked as computed", async () => {
    const id = await newField("Bez ewidencji");
    await add(id, MUNIAKOWICE_500);
    await add(id, GOSLINOWO_69);
    const field = await detail(id);
    const computed = field.parcels.find((p) => p.teryt === MUNIAKOWICE_500)!;
    assert.deepEqual([computed.areaSource, computed.areaHa === computed.computedAreaHa, computed.soilClasses], ["computed", true, []]);
    assert.equal(field.parcelsAreaOfficial, false, "one computed parcel makes the sum unofficial");
    assert.equal(field.boundary!.type, "MultiPolygon", "parcels far apart stay separate pieces");
  });

  test("register down while adding: computed for now, refresh makes it official", async () => {
    const id = await newField("Awaria");
    geoportal.kiegDown = true;
    const parcelId = (await add(id, GOSLINOWO_64)).id;
    assert.deepEqual((await detail(id)).parcels.map((p) => [p.areaSource, p.areaHa]), [["computed", 4.8752]]);
    geoportal.kiegDown = false;
    const refreshed = await owner.ok("POST", `${a}/fields/${id}/parcels/${parcelId}/refresh`);
    assert.equal(refreshed.registry, "ok");
    const field = await detail(id);
    assert.deepEqual(field.parcels.map((p) => [p.id, p.areaSource, p.areaHa, p.soilClasses]), [[parcelId, "registry", 4.87, ["RIIIa", "RIIIb"]]]);
    assert.equal(field.parcelsAreaOfficial, true);
  });

  test("Geoportal down or parcel unknown: a clear error and nothing saved", async () => {
    const id = await newField("Nic");
    assert.deepEqual([(await owner.call("POST", `${a}/fields/${id}/parcels`, { teryt: "300303_2.0006.99999" })).body.error], ["parcel_not_found"]);
    geoportal.uldkDown = true;
    const down = await owner.call("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_64 });
    assert.deepEqual([down.status, down.body.error], [502, "geoportal_unavailable"]);
    assert.equal((await owner.call("GET", `${a}/geoportal/parcels?precinct=Go%C5%9Blinowo&number=64`)).status, 502);
    assert.equal((await detail(id)).parcelCount, 0);
  });

  test("input is validated before anything is sent to Geoportal", async () => {
    const id = await newField("Walidacja");
    for (const teryt of ["64", "Goślinowo 64", "300303_2.0006.64|x", "300303_2.0006.64&request=GetParcelByXY", ""]) {
      assert.equal((await owner.call("POST", `${a}/fields/${id}/parcels`, { teryt })).status, 400, teryt);
    }
    assert.equal((await owner.call("GET", `${a}/geoportal/parcels?number=64`)).status, 400, "a bare number needs a precinct");
    assert.equal((await owner.call("GET", `${a}/geoportal/parcels?precinct=${encodeURIComponent("Goślinowo|x")}&number=64`)).status, 400);
    assert.equal((await owner.call("GET", `${a}/geoportal/parcels?precinct=x&number=${encodeURIComponent("64 65")}`)).status, 400);
    assert.equal(geoportal.calls.length, 0);
    assert.equal((await owner.ok<ParcelRefDto[]>("GET", `${a}/geoportal/parcels?number=${GOSLINOWO_64}`)).length, 1, "a full identifier needs no precinct");
  });

  test("an ambiguous precinct name: parcels near the farm's own come first", async () => {
    const search = `/geoportal/parcels?precinct=${encodeURIComponent("Stara Wieś")}&number=756`;
    // A farm without land gets ULDK's order.
    const far = await stranger.ok<ParcelRefDto[]>("GET", b + search);
    assert.equal(far.length, 8);
    assert.equal(far[0].voivodeship, "lubelskie");
    // With a parcel in Małopolska (12…), the two candidates from that voivodeship move to the top.
    const id = await newField("Małopolska");
    await add(id, MUNIAKOWICE_500);
    const near = await owner.ok<ParcelRefDto[]>("GET", a + search);
    assert.deepEqual(near.slice(0, 2).map((p) => p.commune), ["Limanowa", "Grybów"]);
    assert.equal(near.length, 8);
    assert.deepEqual(near.slice(2).map((p) => p.teryt), far.filter((p) => p.voivodeship !== "małopolskie").map((p) => p.teryt), "the rest keep their order");
  });
});

describe("parcels and fields are separate things", () => {
  test("one parcel can hold two fields; it leaves the farm when the last field lets go", async () => {
    const farm = other();
    const north = await newField("Północ", {}, farm);
    const south = await newField("Południe", {}, farm);
    const first = (await add(north, GOSLINOWO_69, farm)).id;
    const second = (await add(south, GOSLINOWO_69, farm)).id;
    assert.equal(first, second, "the farm keeps one record of the parcel");
    assert.deepEqual((await detail(north, farm)).parcels[0].otherFieldIds, [south]);

    await farm.c.ok("DELETE", `${farm.base}/fields/${north}/parcels/${first}`);
    const emptied = await detail(north, farm);
    assert.deepEqual([emptied.parcelCount, emptied.boundary, emptied.areaHa], [0, null, null]);
    const kept = await detail(south, farm);
    assert.deepEqual([kept.parcelCount, kept.parcels[0].otherFieldIds, kept.boundary?.type], [1, [], "Polygon"]);
    assert.equal((await farm.c.call("DELETE", `${farm.base}/fields/${north}/parcels/${first}`)).status, 404, "already removed");

    await farm.c.ok("DELETE", `${farm.base}/fields/${south}/parcels/${first}`);
    assert.equal((await detail(south, farm)).parcelCount, 0);
    const again = (await add(south, GOSLINOWO_69, farm)).id;
    assert.notEqual(again, first, "the record was dropped with its last field and is created anew");
    const log = (await farm.c.ok("GET", `${farm.base}/activity?limit=20`)).filter((x: { action: string }) => x.action === "parcelRemoved");
    assert.deepEqual(log.map((x: { entityId: string }) => x.entityId).sort(), [north, south].sort());

    // Deleting a field does not take the parcel from a field that shares it.
    await add(north, GOSLINOWO_69, farm);
    await farm.c.ok("DELETE", `${farm.base}/assets/${north}`);
    const after = await detail(south, farm);
    assert.deepEqual([after.parcelCount, after.parcels[0].otherFieldIds], [1, []]);
    assert.equal((await farm.c.ok<FieldDto[]>("GET", `${farm.base}/fields`)).some((f) => f.assetId === north), false);
  });
});

describe("permissions and tenants", () => {
  let fieldId: string, parcelId: string;
  before(async () => {
    mock.restoreAll();
    resetGeoportal();
    fakeGeoportal();
    fieldId = await newField("Pole A");
    parcelId = (await add(fieldId, GOSLINOWO_64)).id;
  });

  test("employees see fields and parcels but cannot import or change them", async () => {
    assert.equal((await worker.ok<FieldDto[]>("GET", `${a}/fields`)).some((f) => f.assetId === fieldId), true);
    assert.equal((await worker.ok<FieldDetailDto>("GET", `${a}/fields/${fieldId}`)).parcels.length, 1);
    for (const [method, url, body] of [
      ["GET", `${a}/geoportal/parcels?precinct=x&number=1`, undefined],
      ["GET", `${a}/geoportal/parcel?teryt=${GOSLINOWO_69}`, undefined],
      ["GET", `${a}/geoportal/parcel-at?lon=17.62&lat=52.57`, undefined],
      ["POST", `${a}/fields/${fieldId}/parcels`, { teryt: GOSLINOWO_69 }],
      ["POST", `${a}/fields/${fieldId}/parcels/${parcelId}/refresh`, {}],
      ["DELETE", `${a}/fields/${fieldId}/parcels/${parcelId}`, undefined],
      ["POST", `${a}/assets`, { kind: "field", name: "x", type: "arable" }],
    ] as const) {
      assert.equal((await worker.call(method, url, body)).status, 403, `${method} ${url}`);
    }
    assert.equal(geoportal.calls.length, 0, "a refused request never reaches Geoportal");
  });

  test("another farm cannot see or touch the field or its parcels", async () => {
    assert.equal((await stranger.call("GET", `${a}/fields`)).status, 404);
    assert.equal((await stranger.call("GET", `${a}/fields/${fieldId}`)).status, 404);
    assert.equal((await stranger.call("GET", `${b}/fields/${fieldId}`)).status, 404);
    assert.equal((await stranger.call("POST", `${b}/fields/${fieldId}/parcels`, { teryt: GOSLINOWO_69 })).status, 404);
    assert.equal((await stranger.call("DELETE", `${b}/fields/${fieldId}/parcels/${parcelId}`)).status, 404);
    assert.equal((await stranger.ok<FieldDto[]>("GET", `${b}/fields`)).some((f) => f.assetId === fieldId), false);

    // The same parcel in two farms is two records; removing one leaves the other.
    const theirs = (await stranger.ok("POST", `${b}/assets`, { kind: "field", name: "Pole B", type: "meadow" })).id;
    const theirParcel = (await stranger.ok("POST", `${b}/fields/${theirs}/parcels`, { teryt: GOSLINOWO_64 })).id;
    assert.notEqual(theirParcel, parcelId);
    assert.equal((await owner.call("DELETE", `${a}/fields/${fieldId}/parcels/${theirParcel}`)).status, 404);
    await stranger.ok("DELETE", `${b}/fields/${theirs}/parcels/${theirParcel}`);
    assert.equal((await detail(fieldId)).parcelCount, 1);
  });
});
