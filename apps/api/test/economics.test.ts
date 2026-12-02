import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { CostDto, EconomicsReportDto, EconomicsSettingsDto, ProductDto, PurchaseDto, RevenueDto, TreatmentCostDto } from "@sierra/shared";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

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

const field = async (name: string, usableAreaHa: number | null, base = a, c = owner) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable", details: { usableAreaHa } })).id as string;
const product = async (name: string, kind: string, unit: string, base = a, c = owner) => (await c.ok("POST", `${base}/products`, { name, kind, unit })).id as string;
const crop = async (fieldId: string, season: number, code = "winter_wheat") => (await owner.ok("POST", `${a}/crops`, { fieldId, season, crop: code })).id as string;
const buy = (productId: string, date: string, quantity: number, unit: string, netAmount: number, grossAmount: number, c = owner, base = a) =>
  c.ok("POST", `${base}/purchases`, { date, counterparty: "Agro-Handel", documentNo: `FV/${date}`, lines: [{ productId, quantity, unit, netAmount, vatRate: "8", grossAmount }] });
const report = (season: number, c = owner) => c.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${season}`);
const doc = (over: object) => ({ date: "2026-10-15", season: 2027, netAmount: 10000, vatRate: "23", grossAmount: 12300, ...over });

describe("purchases", () => {
  test("a purchase document with lines; prices may be in another unit of the same kind", async () => {
    const saletra = await product("Saletra amonowa 34%", "fertilizer", "kg");
    const roundup = await product("Roundup 360 Plus", "plant_protection", "l");
    const id = (
      await admin.ok("POST", `${a}/purchases`, {
        date: "2026-09-02",
        counterparty: "Agro-Handel",
        documentNo: "FV 12/09/2026",
        lines: [
          { productId: saletra, description: "Saletra 34% big bag", quantity: 2, unit: "t", netAmount: 380000, vatRate: "8", grossAmount: 410400 },
          { productId: roundup, quantity: 20, unit: "l", netAmount: 60000, vatRate: "8", grossAmount: 64800 },
        ],
      })
    ).id;
    const [got] = await owner.ok<PurchaseDto[]>("GET", `${a}/purchases?productId=${roundup}`);
    assert.equal(got!.id, id);
    assert.equal(got!.source, "manual");
    assert.equal(got!.netTotal, 440000);
    assert.equal(got!.grossTotal, 475200);
    assert.deepEqual(
      got!.lines.map((l) => [l.productName, l.quantity, l.unit, l.productUnit, l.description]),
      [
        ["Saletra amonowa 34%", 2, "t", "kg", "Saletra 34% big bag"],
        ["Roundup 360 Plus", 20, "l", "l", null],
      ],
    );
    assert.deepEqual(await owner.ok("GET", `${a}/purchases?productId=nothing`), []);

    await owner.ok("PUT", `${a}/purchases/${id}`, { date: "2026-09-03", lines: [{ productId: roundup, quantity: 10, unit: "l", netAmount: 30000, grossAmount: 32400 }] });
    const after = (await owner.ok<PurchaseDto[]>("GET", `${a}/purchases`)).find((p) => p.id === id)!;
    assert.equal(after.date, "2026-09-03");
    assert.equal(after.counterparty, null);
    assert.equal(after.lines.length, 1);
    await owner.ok("DELETE", `${a}/purchases/${id}`);
    assert.equal((await owner.ok<PurchaseDto[]>("GET", `${a}/purchases`)).some((p) => p.id === id), false);
  });

  test("a unit that does not convert to the product's, or an unknown product or contact, is refused", async () => {
    const p = await product("Mospilan 20 SP", "plant_protection", "g");
    const bad = await owner.call("POST", `${a}/purchases`, { date: "2026-09-02", lines: [{ productId: p, quantity: 1, unit: "l", netAmount: 1, grossAmount: 1 }] });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "unit_mismatch");
    const unknown = await owner.call("POST", `${a}/purchases`, { date: "2026-09-02", lines: [{ productId: "nope", quantity: 1, unit: "g", netAmount: 1, grossAmount: 1 }] });
    assert.equal(unknown.body.error, "invalid_reference");
    const contact = await owner.call("POST", `${a}/purchases`, { date: "2026-09-02", contactId: "nope", lines: [{ productId: p, quantity: 1, unit: "kg", netAmount: 1, grossAmount: 1 }] });
    assert.equal(contact.body.error, "invalid_reference");
    const supplier = (await owner.ok("POST", `${a}/contacts`, { name: "Jan Nowak", company: "Agro-Handel", category: "supplier" })).id;
    await owner.ok("POST", `${a}/purchases`, { date: "2026-09-02", contactId: supplier, lines: [{ productId: p, quantity: 1, unit: "kg", netAmount: 1, grossAmount: 1 }] });
  });

  test("a purchased product is archived, not deleted, and keeps its kind of unit", async () => {
    const p = await product("Pulsar 40 SL", "plant_protection", "l");
    await buy(p, "2026-04-01", 5, "l", 50000, 54000);
    assert.equal((await owner.call("PUT", `${a}/products/${p}`, { name: "Pulsar", kind: "plant_protection", unit: "kg" })).body.error, "product_unit_locked");
    await owner.ok("PUT", `${a}/products/${p}`, { name: "Pulsar", kind: "plant_protection", unit: "ml" });
    assert.equal((await owner.ok("DELETE", `${a}/products/${p}`)).archived, true);
    const [kept] = await owner.ok<PurchaseDto[]>("GET", `${a}/purchases?productId=${p}`);
    assert.equal(kept!.lines[0]!.productName, "Pulsar");
    // An old purchase of an archived product can still be corrected, but a new one cannot name it.
    await owner.ok("PUT", `${a}/purchases/${kept!.id}`, { date: "2026-04-02", lines: [{ productId: p, quantity: 5, unit: "l", netAmount: 50000, grossAmount: 54000 }] });
    assert.equal((await buy(p, "2026-04-03", 1, "l", 1, 1).catch((e: Error) => e)) instanceof Error, true);
  });
});

describe("money is for owners and admins only", () => {
  test("an employee gets 403 from every economics endpoint", async () => {
    const calls: ["GET" | "PUT" | "POST" | "DELETE", string][] = [
      ["GET", "/economics/settings"],
      ["PUT", "/economics/settings"],
      ["GET", "/economics/report?season=2027"],
      ["GET", "/economics/treatment-costs"],
      ["GET", "/purchases"],
      ["POST", "/purchases"],
      ["PUT", "/purchases/x"],
      ["DELETE", "/purchases/x"],
      ["GET", "/costs"],
      ["POST", "/costs"],
      ["PUT", "/costs/x"],
      ["DELETE", "/costs/x"],
      ["GET", "/revenues"],
      ["POST", "/revenues"],
      ["PUT", "/revenues/x"],
      ["DELETE", "/revenues/x"],
    ];
    for (const [method, path] of calls) assert.equal((await worker.call(method, `${a}${path}`, method === "GET" || method === "DELETE" ? undefined : {})).status, 403, `${method} ${path}`);
  });

  test("what employees read about products and treatments carries no price", async () => {
    const f = await field("Bez cen", 2);
    const p = await product("Tebu 250 EW", "plant_protection", "l");
    await buy(p, "2026-04-01", 5, "l", 50000, 54000);
    await worker.ok("POST", `${a}/treatments`, { fieldId: f, season: 2026, kind: "spraying", date: "2026-05-01", areaHa: 2, products: [{ productId: p, dose: 1 }] });
    const seen = JSON.stringify([await worker.ok("GET", `${a}/products`), await worker.ok("GET", `${a}/treatments`), await worker.ok("GET", `${a}/yields`), await worker.ok("GET", `${a}/crops`)]);
    for (const word of ["price", "cost", "amount", "Amount", "54000", "50000"]) assert.equal(seen.includes(word), false, word);
  });

  test("another farm's money is invisible and untouchable", async () => {
    const p = await product("Obcy", "fertilizer", "kg");
    const purchase = (await buy(p, "2026-04-01", 1, "t", 100, 100)).id;
    const costId = (await owner.ok("POST", `${a}/costs`, doc({ category: "tax" }))).id;
    const revenueId = (await owner.ok("POST", `${a}/revenues`, doc({ kind: "subsidy" }))).id;
    for (const path of [`/purchases/${purchase}`, `/costs/${costId}`, `/revenues/${revenueId}`]) {
      assert.equal((await stranger.call("DELETE", `${b}${path}`)).status, 404, path);
      assert.equal((await stranger.call("DELETE", `${a}${path}`)).status, 404, `${path} through farm A`);
    }
    assert.deepEqual(await stranger.ok("GET", `${b}/purchases`), []);
    assert.deepEqual(await stranger.ok("GET", `${b}/costs`), []);
    const foreign = await stranger.call("POST", `${b}/purchases`, { date: "2026-04-01", lines: [{ productId: p, quantity: 1, unit: "kg", netAmount: 1, grossAmount: 1 }] });
    assert.equal(foreign.body.error, "invalid_reference");
    const foreignField = await stranger.call("POST", `${b}/costs`, doc({ category: "rent", fieldId: await field("A's", 1) }));
    assert.equal(foreignField.status, 404);
  });
});

describe("costs and revenues", () => {
  test("a cost on a crop takes the crop's season; on a field without a crop it joins the crop set later; the crop's season moves it", async () => {
    const f = await field("Za stodołą", 3);
    const c = await crop(f, 2027);
    const withCrop = (await owner.ok("POST", `${a}/costs`, doc({ category: "services", fieldId: f, cropId: c, season: 2020, description: "Kombajn – usługa" }))).id;
    const f2 = await field("Łąka", 2);
    const loose = (await owner.ok("POST", `${a}/costs`, doc({ category: "rent", fieldId: f2, season: 2027 }))).id;
    const sub = (await owner.ok("POST", `${a}/revenues`, doc({ kind: "other", fieldId: f2, season: 2027 }))).id;
    const c2 = await crop(f2, 2027, "grass");
    let list = await owner.ok<CostDto[]>("GET", `${a}/costs?season=2027`);
    assert.equal(list.find((x) => x.id === withCrop)!.season, 2027);
    assert.equal(list.find((x) => x.id === withCrop)!.fieldName, "Za stodołą");
    assert.equal(list.find((x) => x.id === loose)!.cropId, c2);
    assert.equal((await owner.ok<RevenueDto[]>("GET", `${a}/revenues?season=2027`)).find((x) => x.id === sub)!.cropId, c2);
    await owner.ok("PUT", `${a}/crops/${c}`, { season: 2028, crop: "winter_wheat" });
    list = await owner.ok<CostDto[]>("GET", `${a}/costs?season=2028`);
    assert.equal(list.find((x) => x.id === withCrop)?.season, 2028);
    // Deleting the crop (no treatments or yields) leaves the cost on its field.
    await owner.ok("DELETE", `${a}/crops/${c}`);
    assert.equal((await owner.ok<CostDto[]>("GET", `${a}/costs?season=2028`)).find((x) => x.id === withCrop)!.cropId, null);
  });

  test("references are checked: a crop on another field, a crop without a field, an unknown field", async () => {
    const f = await field("Pole A", 1);
    const g = await field("Pole B", 1);
    const c = await crop(g, 2027);
    assert.equal((await owner.call("POST", `${a}/costs`, doc({ category: "rent", fieldId: f, cropId: c }))).body.error, "invalid_reference");
    assert.equal((await owner.call("POST", `${a}/costs`, doc({ category: "rent", cropId: c }))).body.error, "validation");
    assert.equal((await owner.call("POST", `${a}/revenues`, doc({ kind: "subsidy", fieldId: "nope" }))).status, 404);
    assert.equal((await owner.call("POST", `${a}/revenues`, doc({ kind: "sale", crop: "winter_wheat" }))).body.error, "validation");
  });

  test("costs and revenues are corrected and deleted; a sale keeps its crop, quantity and unit", async () => {
    const id = (await owner.ok("POST", `${a}/revenues`, doc({ kind: "sale", crop: "other", cropName: "Facelia", quantity: 2, unit: "t", vatRate: "7rr", grossAmount: 10700 }))).id;
    await owner.ok("PUT", `${a}/revenues/${id}`, doc({ kind: "sale", crop: "other", cropName: "Facelia", output: "straw", quantity: 3, unit: "t", vatRate: "7rr", grossAmount: 10700 }));
    const got = (await owner.ok<RevenueDto[]>("GET", `${a}/revenues`)).find((r) => r.id === id)!;
    assert.deepEqual([got.kind, got.crop, got.cropName, got.output, got.quantity, got.unit, got.grossAmount], ["sale", "other", "Facelia", "straw", 3, "t", 10700]);
    await owner.ok("DELETE", `${a}/revenues/${id}`);
    const costId = (await admin.ok("POST", `${a}/costs`, doc({ category: "fuel" }))).id;
    await admin.ok("PUT", `${a}/costs/${costId}`, doc({ category: "insurance", crop: "winter_rapeseed" }));
    const cost = (await owner.ok<CostDto[]>("GET", `${a}/costs`)).find((x) => x.id === costId)!;
    assert.deepEqual([cost.category, cost.crop, cost.fieldId], ["insurance", "winter_rapeseed", null]);
    await admin.ok("DELETE", `${a}/costs/${costId}`);
    assert.equal((await owner.call("PUT", `${a}/costs/${costId}`, doc({ category: "fuel" }))).status, 404);
  });
});

describe("settings and the report", () => {
  test("the farm says whether net or gross counts; until it does, gross is used and flagged", async () => {
    assert.deepEqual(await owner.ok<EconomicsSettingsDto>("GET", `${a}/economics/settings`), { costBasis: "gross", chosen: false });
    await admin.ok("PUT", `${a}/economics/settings`, { costBasis: "net" });
    assert.deepEqual(await owner.ok<EconomicsSettingsDto>("GET", `${a}/economics/settings`), { costBasis: "net", chosen: true });
    await owner.ok("PUT", `${a}/economics/settings`, { costBasis: "gross" });
    assert.equal((await owner.call("PUT", `${a}/economics/settings`, { costBasis: "both" })).status, 400);
    assert.equal((await owner.call("GET", `${a}/economics/report`)).status, 400);
    assert.equal((await owner.call("GET", `${a}/economics/report?season=19`)).status, 400);
  });

  test("a season's report: treatments priced by the latest purchase, costs, a sale and a subsidy, per field and crop", async () => {
    const season = 2031;
    const north = await field("Północ", 6);
    const south = await field("Południe", 4);
    const nc = await crop(north, season);
    const sc = await crop(south, season);
    const fert = await product("Saletra 2031", "fertilizer", "kg");
    const herb = await product("Atpolan 2031", "other", "ml");
    const never = await product("Nigdy nie kupiony", "plant_protection", "l");
    await buy(fert, "2030-08-01", 1, "t", 150000, 162000);
    await buy(fert, "2030-09-01", 2, "t", 380000, 410400);
    await buy(herb, "2030-10-01", 1, "l", 6173, 6667);
    await owner.ok("POST", `${a}/treatments`, { fieldId: north, cropId: nc, season, kind: "fertilizing", date: "2030-09-15", areaHa: 6, products: [{ productId: fert, dose: 100 }] });
    await owner.ok("POST", `${a}/treatments`, { fieldId: south, cropId: sc, season, kind: "spraying", date: "2030-09-20", areaHa: 4, products: [{ productId: herb, quantity: 500 }, { productId: never, dose: 1 }] });
    await owner.ok("POST", `${a}/costs`, doc({ category: "services", fieldId: south, cropId: sc, season, netAmount: 40000, grossAmount: 49200 }));
    await owner.ok("POST", `${a}/costs`, doc({ category: "tax", season, netAmount: 10000, grossAmount: 10000 }));
    await owner.ok("POST", `${a}/yields`, { fieldId: north, cropId: nc, season, date: "2031-07-20", areaHa: 6, quantity: 48, unit: "t" });
    await owner.ok("POST", `${a}/yields`, { fieldId: south, cropId: sc, season, date: "2031-07-21", areaHa: 4, quantity: 320, unit: "dt" });
    await owner.ok("POST", `${a}/revenues`, doc({ kind: "sale", season, date: "2031-08-01", crop: "winter_wheat", quantity: 80, unit: "t", netAmount: 7200000, vatRate: "7rr", grossAmount: 7704000 }));
    await owner.ok("POST", `${a}/revenues`, doc({ kind: "subsidy", season, date: "2031-10-01", netAmount: 500000, vatRate: null, grossAmount: 500000 }));

    await owner.ok("PUT", `${a}/economics/settings`, { costBasis: "net" });
    const r = await report(season);
    assert.equal(r.costBasis, "net");
    assert.equal(r.basisChosen, true);
    const n = r.fields.find((f) => f.fieldId === north)!;
    const s = r.fields.find((f) => f.fieldId === south)!;
    // 600 kg at the September price, 1 900 zł/t.
    assert.deepEqual(n.breakdown.direct, { fertilizer: 114000 });
    assert.equal(n.areaHa, 6);
    assert.equal(n.breakdown.sales, 4320000);
    assert.equal(n.breakdown.subsidies, 300000);
    assert.equal(n.breakdown.overheadTotal, 6000);
    assert.equal(n.breakdown.result, 4320000 + 300000 - 114000 - 6000);
    // 500 ml at 61,73 zł/l; the product never bought is counted as missing.
    assert.deepEqual(s.breakdown.direct, { other_products: 3087, services: 40000 });
    assert.equal(s.breakdown.unpriced, 1);
    assert.equal(r.gaps.find((g) => g.kind === "no_price")!.kind, "no_price");
    assert.equal(r.crops.length, 1);
    assert.equal(r.crops[0]!.areaHa, 10);
    assert.equal(r.totals.revenue, 7700000);
    assert.equal(r.totals.directTotal, 114000 + 3087 + 40000);
    const t = r.treatments.find((x) => x.fieldId === north)!;
    assert.equal(t.lines[0]!.price!.date, "2030-09-01");
    assert.equal(t.lines[0]!.price!.amount, 380000);

    await owner.ok("PUT", `${a}/economics/settings`, { costBasis: "gross" });
    const g = await report(season);
    assert.deepEqual(g.fields.find((f) => f.fieldId === north)!.breakdown.direct, { fertilizer: 123120 });
    assert.equal(g.totals.sales, 7704000);

    const costs = await owner.ok<TreatmentCostDto[]>("GET", `${a}/economics/treatment-costs?fieldId=${south}`);
    assert.equal(costs.length, 1);
    assert.equal(costs[0]!.unpriced, 1);
    assert.equal((await owner.ok<TreatmentCostDto[]>("GET", `${a}/economics/treatment-costs?season=${season}`)).length, 2);
  });

  test("a season with nothing recorded reports nothing", async () => {
    const empty = await report(1999);
    assert.equal(empty.fields.length, 0);
    assert.equal(empty.totals.result, 0);
    assert.equal((await owner.ok<ProductDto[]>("GET", `${a}/products`)).length > 0, true);
  });

  test("deleting a field changes no figure of a season it has records in, and it is marked deleted", async () => {
    const season = 2032;
    const gone = await field("Sprzedane pole", 4.87);
    const kept = await field("Zostaje", 1.31);
    const wheat = await crop(gone, season);
    await crop(kept, season);
    const planned = await crop(gone, season + 1);
    await crop(kept, season + 1);
    await owner.ok("POST", `${a}/costs`, doc({ category: "rent", fieldId: gone, cropId: wheat, season, netAmount: 123000, vatRate: "zw", grossAmount: 123000 }));
    await owner.ok("POST", `${a}/costs`, doc({ category: "tax", season, netAmount: 123000, vatRate: "zw", grossAmount: 123000 }));
    await owner.ok("POST", `${a}/costs`, doc({ category: "tax", season: season + 1, netAmount: 50000, vatRate: "zw", grossAmount: 50000 }));
    const rows = (r: EconomicsReportDto) => r.fields.map((f) => [f.fieldName, f.fieldDeleted, f.areaHa, f.breakdown.overheadTotal, f.breakdown.result]);
    const before = await report(season);
    assert.deepEqual(rows(before), [
      ["Sprzedane pole", false, 4.87, 96927, -219927],
      ["Zostaje", false, 1.31, 26073, -26073],
    ]);
    assert.deepEqual(
      (await report(season + 1)).fields.map((f) => [f.fieldName, f.breakdown.overheadTotal]),
      [
        ["Sprzedane pole", 39401],
        ["Zostaje", 10599],
      ],
      "a crop planned for next season takes a share while the field is live",
    );

    await owner.ok("DELETE", `${a}/assets/${gone}`);
    const after = await report(season);
    assert.deepEqual(rows(after), [
      ["Sprzedane pole", true, 4.87, 96927, -219927],
      ["Zostaje", false, 1.31, 26073, -26073],
    ]);
    assert.deepEqual([after.totals, after.spreadAreaHa, after.crops, after.gaps], [before.totals, before.spreadAreaHa, before.crops, []]);

    const next = await report(season + 1);
    assert.deepEqual(
      next.fields.map((f) => [f.fieldName, f.breakdown.overheadTotal]),
      [["Zostaje", 50000]],
      "a season where it has only a planned crop gets nothing from it",
    );
    assert.equal(next.crops[0]!.cropIds.includes(planned), false);
    assert.equal((await report(2090)).fields.length, 0, "nor does a season with nothing on it");
    assert.equal((await worker.call("GET", `${a}/economics/report?season=${season}`)).status, 403);
  });
});
