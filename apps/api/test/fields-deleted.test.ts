import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  const report = (season: number) => owner.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${season}`);
  /** The report as it was before the field was deleted: the same, with the field marked deleted. */
  const markDeleted = (r: EconomicsReportDto, id: string): EconomicsReportDto => ({
    ...r,
    fields: r.fields.map((f) => (f.fieldId === id ? { ...f, fieldDeleted: true } : f)),
    gaps: r.gaps.map((g) => ("fieldId" in g && g.fieldId === id ? { ...g, fieldDeleted: true } : g)),
  });
  const figures = (r: EconomicsReportDto) => r.fields.map((f) => [f.fieldName, f.fieldDeleted, f.areaHa, f.breakdown.overheadTotal, f.breakdown.result]);

  test("its figures in a past season's report stay as they were: on deleting it, and when its parcel gets a new field", async () => {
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

    // 1 230 zł rent on 4,87 ha, and a 1 230 zł farm tax shared with 1,31 ha by area.
    const live = await report(season);
    assert.deepEqual(figures(live), [
      ["Sprzedane z historią", false, 4.87, 96927, -219927],
      ["Uprawiane", false, 1.31, 26073, -26073],
    ]);

    await remove(sold);
    const before = await report(season);
    assert.deepEqual(before, markDeleted(live, sold), "deleting it changes no figure: area, shares, totals and gaps are the same");
    assert.equal(
      before.gaps.some((g) => g.kind === "no_area"),
      false,
    );
    assert.equal((await report(season + 1)).fields.length, 0, "a season it has no records in gets nothing from it");

    // The register is down when the parcel is taken over, so the farm's record of it changes; then it is refreshed and removed.
    const bought = await newField("Kupione z historią");
    geoportal.kiegDown = true;
    resetGeoportal();
    const parcelId = (await add(bought, GOSLINOWO_64)).id;
    assert.equal((await detail(bought)).parcels[0].areaSource, "computed");
    assert.deepEqual(await report(season), before);
    geoportal.kiegDown = false;
    await owner.ok("POST", `${a}/fields/${bought}/parcels/${parcelId}/refresh`);
    assert.deepEqual(await report(season), before);
    await owner.ok("DELETE", `${a}/fields/${bought}/parcels/${parcelId}`);
    assert.deepEqual(await report(season), before);
    assert.equal((await owner.ok("GET", `${a}/treatments?fieldId=${sold}`))[0].fieldName, "Sprzedane z historią");
  });

  test("a field deleted before its area was saved gets it from what it kept, once, when the migration runs", async () => {
    const season = 2033;
    const onParcel = await newField("Usunięte z działką");
    const usable = (await owner.ok("POST", `${a}/assets`, { kind: "field", name: "Usunięte z powierzchnią", type: "arable", details: { usableAreaHa: 2.5 } })).id as string;
    const bare = await newField("Usunięte bez powierzchni");
    await add(onParcel, GOSLINOWO_64);
    for (const fieldId of [onParcel, usable, bare]) await owner.ok("POST", `${a}/treatments`, { fieldId, season, kind: "tillage", date: "2032-09-01", areaHa: 1 });
    await owner.ok("POST", `${a}/costs`, { date: "2032-10-15", season, netAmount: 1000, vatRate: "zw", grossAmount: 1000, category: "tax" });
    const live = await report(season);
    for (const id of [onParcel, usable, bare]) await remove(id);
    assert.deepEqual(await report(season), [onParcel, usable, bare].reduce(markDeleted, live));

    // As the database was before: no saved area, and no land row for a field that never had a parcel.
    const { db } = await import("../src/db/client.js");
    const { fields } = await import("../src/db/schema.js");
    const { eq, sql } = await import("drizzle-orm");
    await db.update(fields).set({ areaHaAtDeletion: null });
    await db.delete(fields).where(eq(fields.assetId, usable));
    assert.deepEqual(await report(season), [onParcel, usable, bare].reduce(markDeleted, live), "until then, the kept land gives the same area");
    const migration = readFileSync(new URL("../drizzle/0006_deleted_field_area.sql", import.meta.url), "utf8").split("--> statement-breakpoint")[1]!;
    await db.execute(sql.raw(migration));
    const saved = await db.select({ id: fields.assetId, areaHa: fields.areaHaAtDeletion }).from(fields);
    assert.deepEqual(
      [onParcel, usable, bare].map((id) => saved.find((s) => s.id === id)?.areaHa ?? null),
      [4.87, 2.5, null],
    );
    const liveIds = (await owner.ok<FieldDto[]>("GET", `${a}/fields`)).map((f) => f.assetId);
    assert.deepEqual(
      saved.filter((s) => liveIds.includes(s.id)).map((s) => s.areaHa),
      liveIds.map(() => null),
      "live fields are untouched",
    );

    // Its parcel's record then changes; the saved area does not.
    const bought = await newField("Kupione po migracji");
    geoportal.kiegDown = true;
    resetGeoportal();
    await add(bought, GOSLINOWO_64);
    assert.notEqual((await detail(bought)).areaHa, 4.87);
    await remove(bought);
    assert.deepEqual(await report(season), [onParcel, usable, bare].reduce(markDeleted, live));
  });
});
