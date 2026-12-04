import assert from "node:assert/strict";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import { areaHa, workSeason, type AreaGeometry, type EconomicsReportDto, type FieldCardDto, type FieldDetailDto, type FieldDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69 } from "./fields-geoportal-fake.js";
import { rect } from "./fields-shapes.js";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;

const newField = async (name: string, c = owner, base = a, details: object = {}) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable", details })).id as string;
const detail = (id: string, c = owner, base = a) => c.ok<FieldDetailDto>("GET", `${base}/fields/${id}`);
const draw = (id: string, boundary: AreaGeometry, c = owner, base = a) => c.call("PUT", `${base}/fields/${id}/boundary`, { boundary });

before(async () => {
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000" });
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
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

describe("a boundary drawn by hand", () => {
  test("a field without parcels gets the outline drawn; its area is measured from it", async () => {
    const id = await newField("Rysowane");
    const shape = rect(17.6, 52.5, 300, 200);
    assert.equal((await draw(id, shape)).status, 200);
    const got = await detail(id);
    assert.deepEqual([got.boundarySource, got.areaBasis, got.parcelCount], ["manual", "boundary", 0]);
    assert.ok(Math.abs(got.boundaryAreaHa! - 6) < 0.05, `about 6 ha, got ${got.boundaryAreaHa}`);
    assert.equal(got.areaHa, got.boundaryAreaHa);
    assert.equal(got.boundaryAreaHa, areaHa(got.boundary!), "the web app measures it the same way");
    assert.equal(got.treatableAreaHa, got.areaHa, "nothing excluded");
    const history = await owner.ok<{ entityId: string; action: string }[]>("GET", `${a}/activity?limit=5`);
    assert.ok(history.some((x) => x.entityId === id && x.action === "boundaryDrawn"));
  });

  test("an outline that crosses itself, is too small or too large, or lies outside Poland is refused", async () => {
    const id = await newField("Złe");
    const bowtie: AreaGeometry = { type: "Polygon", coordinates: [[[17.6, 52.5], [17.61, 52.51], [17.61, 52.5], [17.6, 52.51], [17.6, 52.5]]] };
    const cases: [AreaGeometry, string][] = [
      [bowtie, "boundary_self_intersects"],
      [rect(17.6, 52.5, 5, 5), "boundary_too_small"],
      [rect(17.6, 52.5, 20_000, 20_000), "boundary_too_large"],
      [rect(12.5, 52.5, 300, 200), "boundary_outside_poland"],
    ];
    for (const [shape, code] of cases) {
      const res = await draw(id, shape);
      assert.deepEqual([res.status, res.body.error], [400, code]);
    }
    for (const body of [{ boundary: { type: "Polygon", coordinates: [[[17.6, 52.5], [17.61, 52.5], [17.6, 52.5]]] } }, { boundary: { type: "Point", coordinates: [17.6, 52.5] } }, { boundary: { type: "Polygon", coordinates: [[[17.6, "x"]]] } }, {}]) {
      assert.equal((await owner.call("PUT", `${a}/fields/${id}/boundary`, body)).status, 400);
    }
    assert.equal((await detail(id)).boundary, null, "nothing was saved");
  });

  test("the parcels' outline is adjusted by hand, kept when parcels change, and reset to the parcels", async () => {
    const id = await newField("Z działki");
    await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_64 });
    const fromParcels = await detail(id);
    assert.deepEqual([fromParcels.boundarySource, fromParcels.areaBasis, fromParcels.areaHa], ["parcels", "parcels", 4.87]);
    // The field ends a few metres short of the parcel's edge: move one corner inwards.
    const ring = (fromParcels.boundary as { coordinates: number[][][] }).coordinates[0]!;
    const cx = ring.reduce((s, p) => s + p[0]!, 0) / ring.length;
    const cy = ring.reduce((s, p) => s + p[1]!, 0) / ring.length;
    const edited = ring.map((p, i) => (i === 0 || i === ring.length - 1 ? [p[0]! + (cx - p[0]!) * 0.2, p[1]! + (cy - p[1]!) * 0.2] : p));
    assert.equal((await draw(id, { type: "Polygon", coordinates: [edited] })).status, 200);
    const drawn = await detail(id);
    assert.deepEqual([drawn.boundarySource, drawn.areaBasis, drawn.parcelsAreaHa], ["manual", "boundary", 4.87]);
    assert.ok(drawn.areaHa! < 4.87 && drawn.areaHa === drawn.boundaryAreaHa, "the drawn edge is the area to calculate with");

    await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_69 });
    const more = await detail(id);
    assert.deepEqual([more.parcelCount, more.boundaryAreaHa], [2, drawn.boundaryAreaHa], "a new parcel leaves the drawn outline alone");

    await owner.ok("PATCH", `${a}/assets/${id}`, { details: { usableAreaHa: 4 } });
    assert.deepEqual([(await detail(id)).areaHa, (await detail(id)).areaBasis], [4, "usable"], "the usable area still wins");
    await owner.ok("PATCH", `${a}/assets/${id}`, { details: { usableAreaHa: null } });

    await owner.ok("DELETE", `${a}/fields/${id}/boundary`);
    const reset = await detail(id);
    assert.deepEqual([reset.boundarySource, reset.areaBasis, reset.areaHa], ["parcels", "parcels", 6.18]);
    assert.ok(Math.abs(reset.boundaryAreaHa! - 6.1984) < 0.001, "the merged outline of both parcels");

    const bare = await newField("Bez działek");
    await draw(bare, rect(17.62, 52.5, 100, 100));
    const res = await owner.call("DELETE", `${a}/fields/${bare}/boundary`);
    assert.deepEqual([res.status, res.body.error], [400, "no_parcels"]);
  });

  test("owners and admins draw; employees and other farms cannot", async () => {
    const id = await newField("Prawa");
    assert.equal((await draw(id, rect(17.6, 52.5, 100, 100), admin)).status, 200);
    assert.equal((await draw(id, rect(17.6, 52.5, 120, 100), worker)).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/fields/${id}/boundary`)).status, 403);
    assert.equal((await draw(id, rect(17.6, 52.5, 120, 100), stranger)).status, 404, "farm B's owner is not a member of farm A");
    assert.equal((await draw(id, rect(17.6, 52.5, 120, 100), stranger, b)).status, 404, "farm A's field is not in farm B");
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Ursus", type: "tractor" })).id;
    assert.equal((await draw(machine, rect(17.6, 52.5, 120, 100))).status, 404, "only a field has a boundary");
    assert.ok(Math.abs((await detail(id)).boundaryAreaHa! - 1) < 0.01, "unchanged by the refused attempts");
  });
});

describe("past seasons keep their area", () => {
  const now = workSeason(day());
  const past = now - 1;

  test("redrawing, parcels and the usable area change today's area, never a past season's figures", async () => {
    const id = await newField("Historia");
    await draw(id, rect(17.64, 52.5, 400, 250));
    const before = await detail(id);
    const crop = (await owner.ok("POST", `${a}/crops`, { fieldId: id, season: past, crop: "winter_wheat" })).id;
    await owner.ok("POST", `${a}/treatments`, { fieldId: id, cropId: crop, season: past, kind: "sowing", date: `${past}-04-01`, areaHa: before.areaHa });
    await owner.ok("POST", `${a}/yields`, { fieldId: id, cropId: crop, season: past, date: `${past}-07-30`, areaHa: before.areaHa, quantity: 80, unit: "t" });
    await owner.ok("POST", `${a}/costs`, { season: past, date: `${past}-05-10`, category: "services", fieldId: id, cropId: crop, netAmount: 120_000, grossAmount: 120_000 });
    const report = (s: number) => owner.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${s}`);
    const rowOf = async (s: number) => (await report(s)).fields.find((f) => f.fieldName === "Historia");
    const card = (s: number) => owner.ok<FieldCardDto>("GET", `${a}/records/fields/${id}?season=${s}`);
    const pastRow = await rowOf(past);
    assert.equal(pastRow?.areaHa, before.areaHa);

    await draw(id, rect(17.64, 52.5, 200, 250));
    const after = await detail(id);
    assert.ok(after.areaHa! < before.areaHa! / 1.9, "today's area follows the new outline");
    assert.deepEqual(after.pastAreas, [{ season: past, areaHa: before.areaHa }], "only the season with records is kept");
    assert.deepEqual(await rowOf(past), pastRow, "the past season's report is unchanged, per hectare too");
    assert.equal((await card(past)).field.areaHa, before.areaHa, "the field card of the past season too");
    assert.equal((await card(now)).field.areaHa, after.areaHa, "the current season takes the new area");

    // Whatever changes the land later, the season keeps what it had the first time.
    await owner.ok("PATCH", `${a}/assets/${id}`, { details: { usableAreaHa: 3 } });
    await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_64 });
    await owner.ok("DELETE", `${a}/fields/${id}/boundary`);
    assert.deepEqual((await detail(id)).pastAreas, [{ season: past, areaHa: before.areaHa }]);
    assert.deepEqual(await rowOf(past), pastRow);
    const listed = (await owner.ok<FieldDto[]>("GET", `${a}/fields`)).find((f) => f.assetId === id)!;
    assert.deepEqual(listed.pastAreas, [{ season: past, areaHa: before.areaHa }], "the list carries them for the web app's season views");
  });

  test("a season that had no area takes the first one the field gets", async () => {
    const id = await newField("Bez pola");
    await owner.ok("POST", `${a}/crops`, { fieldId: id, season: past, crop: "oats" });
    await draw(id, rect(17.66, 52.5, 100, 100));
    const got = await detail(id);
    assert.deepEqual(got.pastAreas, []);
    assert.equal((await owner.ok<FieldCardDto>("GET", `${a}/records/fields/${id}?season=${past}`)).field.areaHa, got.areaHa);
  });

  test("another farm's changes and areas are its own", async () => {
    const theirs = await newField("Ich", stranger, b);
    assert.equal((await stranger.call("PUT", `${b}/fields/${theirs}/boundary`, { boundary: rect(17.68, 52.5, 100, 100) })).status, 200);
    assert.deepEqual((await detail(theirs, stranger, b)).pastAreas, []);
    assert.equal((await owner.call("GET", `${a}/fields/${theirs}`)).status, 404);
  });
});
