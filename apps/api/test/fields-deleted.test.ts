import assert from "node:assert/strict";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import type { EconomicsReportDto, FieldDetailDto, FieldDto, ParcelRefDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69, MUNIAKOWICE_500 } from "./fields-geoportal-fake.js";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, stranger: Client;
let a: string, b: string;
let geoportal: ReturnType<typeof fakeGeoportal>;

type Farm = { c: Client; base: string };
const mine = (): Farm => ({ c: owner, base: a });
const other = (): Farm => ({ c: stranger, base: b });
const newField = async (name: string, farm = mine()) => (await farm.c.ok("POST", `${farm.base}/assets`, { kind: "field", name, type: "arable" })).id as string;
const add = (fieldId: string, teryt: string, farm = mine()) => farm.c.ok<{ id: string }>("POST", `${farm.base}/fields/${fieldId}/parcels`, { teryt });
const detail = (fieldId: string, farm = mine()) => farm.c.ok<FieldDetailDto>("GET", `${farm.base}/fields/${fieldId}`);
const remove = (fieldId: string, farm = mine()) => farm.c.ok("DELETE", `${farm.base}/assets/${fieldId}`);

before(async () => {
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000" });
  const farms = await twoFarms();
  ({ ownerA: owner, ownerB: stranger } = farms);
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

describe("a deleted field lets go of its parcels", () => {
  test("a parcel only it had is added to a new field as a new one; a shared parcel stays as it was on the other field", async () => {
    const sold = await newField("Sprzedane");
    const kept = await newField("Zostaje");
    await add(sold, GOSLINOWO_64);
    await add(sold, GOSLINOWO_69);
    await add(kept, GOSLINOWO_69);
    const before = await detail(kept);
    assert.deepEqual(before.parcels[0].otherFieldIds, [sold]);

    await remove(sold);
    assert.equal((await owner.call("GET", `${a}/fields/${sold}`)).status, 404);
    assert.equal((await owner.call("POST", `${a}/fields/${sold}/parcels`, { teryt: GOSLINOWO_64 })).status, 404, "nothing is added to a deleted field");
    assert.deepEqual((await owner.ok<FieldDto[]>("GET", `${a}/fields`)).map((f) => f.assetId), [kept], "the farm's land is the land of its live fields");
    const after = await detail(kept);
    assert.deepEqual(after, { ...before, parcels: [{ ...before.parcels[0], otherFieldIds: [] }] }, "untouched, and on no other field any more");

    const bought = await newField("Kupione");
    await add(bought, GOSLINOWO_64);
    const field = await detail(bought);
    assert.deepEqual(field.parcels.map((p) => [p.teryt, p.areaHa, p.areaSource, p.otherFieldIds]), [[GOSLINOWO_64, 4.87, "registry", []]]);
    assert.deepEqual([field.areaHa, field.areaBasis, field.boundary], [4.87, "parcels", field.parcels[0].geometry]);
    const log = (await owner.ok("GET", `${a}/activity?limit=5`)).find((x: { action: string }) => x.action === "parcelAdded");
    assert.deepEqual([log.entityId, log.data.teryt], [bought, GOSLINOWO_64], "it is in the new field's history as an added parcel");

    // It comes off and goes back on like any parcel, and the other field's parcel can still be refreshed and removed.
    await owner.ok("DELETE", `${a}/fields/${bought}/parcels/${field.parcels[0].id}`);
    assert.equal((await detail(bought)).parcelCount, 0);
    await add(bought, GOSLINOWO_64);
    assert.equal((await detail(bought)).parcelCount, 1);
    assert.equal((await owner.ok("POST", `${a}/fields/${kept}/parcels/${after.parcels[0].id}/refresh`)).registry, "ok");
    await owner.ok("DELETE", `${a}/fields/${kept}/parcels/${after.parcels[0].id}`);
    assert.deepEqual([(await detail(kept)).parcelCount, (await detail(bought)).parcelCount], [0, 1]);
  });

  test("its parcels no longer say where the farm is when a precinct name is ambiguous", async () => {
    const farm = other();
    const search = `${b}/geoportal/parcels?precinct=${encodeURIComponent("Stara Wieś")}&number=756`;
    const far = await stranger.ok<ParcelRefDto[]>("GET", search);
    const sold = await newField("Małopolska", farm);
    await add(sold, MUNIAKOWICE_500, farm);
    assert.equal((await stranger.ok<ParcelRefDto[]>("GET", search))[0].voivodeship, "małopolskie", "with land there, Małopolska comes first");
    await remove(sold, farm);
    assert.deepEqual(await stranger.ok<ParcelRefDto[]>("GET", search), far, "without it, the order is ULDK's again");
  });
});

describe("a deleted field's history", () => {
  test("its figures in a past season's report do not move when its parcel gets a new field", async () => {
    const season = 2031;
    const sold = await newField("Sprzedane z historią");
    const farmed = await newField("Uprawiane");
    await add(sold, GOSLINOWO_64);
    await add(farmed, GOSLINOWO_69);
    for (const fieldId of [sold, farmed]) await owner.ok("POST", `${a}/crops`, { fieldId, season, crop: "winter_wheat" });
    const cost = { date: "2030-10-15", season, netAmount: 100000, vatRate: "23", grossAmount: 123000 };
    await owner.ok("POST", `${a}/costs`, { ...cost, category: "rent", fieldId: sold });
    await owner.ok("POST", `${a}/costs`, { ...cost, category: "tax" });
    await owner.ok("POST", `${a}/treatments`, { fieldId: sold, season, kind: "tillage", date: "2030-09-01", areaHa: 4.87 });
    const report = () => owner.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${season}`);

    await remove(sold);
    const before = await report();
    assert.equal(before.fields.some((f) => f.fieldId === sold && f.fieldName === "Sprzedane z historią"), true, "the deleted field is still a row of the report");

    // The register is down when the parcel is taken over, so the farm's record of it changes; then it is refreshed and removed.
    const bought = await newField("Kupione z historią");
    geoportal.kiegDown = true;
    resetGeoportal();
    const parcelId = (await add(bought, GOSLINOWO_64)).id;
    assert.equal((await detail(bought)).parcels[0].areaSource, "computed");
    assert.deepEqual(await report(), before);
    geoportal.kiegDown = false;
    await owner.ok("POST", `${a}/fields/${bought}/parcels/${parcelId}/refresh`);
    assert.deepEqual(await report(), before);
    await owner.ok("DELETE", `${a}/fields/${bought}/parcels/${parcelId}`);
    assert.deepEqual(await report(), before);
    assert.equal((await owner.ok("GET", `${a}/treatments?fieldId=${sold}`))[0].fieldName, "Sprzedane z historią");
  });
});
