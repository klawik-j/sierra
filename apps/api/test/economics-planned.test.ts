import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { EconomicsReportDto, TreatmentCostDto } from "@sierra/shared";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client;
let a: string;

before(async () => {
  await startApp();
  const farms = await twoFarms();
  owner = farms.ownerA;
  a = `/api/o/${farms.orgA}`;
});

after(stopApp);

const field = async (name: string, usableAreaHa: number) => (await owner.ok("POST", `${a}/assets`, { kind: "field", name, type: "arable", details: { usableAreaHa } })).id as string;
const product = async (name: string) => (await owner.ok("POST", `${a}/products`, { name, kind: "plant_protection", unit: "l" })).id as string;
const report = (season: number) => owner.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${season}`);
const costs = (season: number) => owner.ok<TreatmentCostDto[]>("GET", `${a}/economics/treatment-costs?season=${season}`);

describe("planned treatments in economics", () => {
  test("a plan is no cost, no gap and no field of the season until it is marked done", async () => {
    const season = 2040;
    const north = await field("Północ", 10);
    const south = await field("Południe", 5);
    const wheat = (await owner.ok("POST", `${a}/crops`, { fieldId: north, season, crop: "winter_wheat" })).id as string;
    const priced = await product("Wyceniony");
    const unpriced = await product("Bez ceny");
    await owner.ok("POST", `${a}/purchases`, { date: day(-10), counterparty: "Agro", lines: [{ productId: priced, quantity: 10, unit: "l", netAmount: 100000, vatRate: "8", grossAmount: 108000 }] });

    // Done on the north field: 1 l/ha × 10 ha = 10 l = the whole purchase.
    await owner.ok("POST", `${a}/treatments`, { fieldId: north, cropId: wheat, season, kind: "spraying", date: day(-5), areaHa: 10, products: [{ productId: priced, dose: 1 }] });
    const before = await report(season);
    assert.equal(before.totals.directTotal, 108000);
    assert.equal(before.treatments.length, 1);

    // Planned on both fields, with a priced and an unpriced product; the south field has nothing else this season.
    const plan = await owner.ok<{ ids: string[] }>("POST", `${a}/treatments/batch`, {
      kind: "spraying",
      status: "planned",
      date: day(20),
      products: [
        { productId: priced, dose: 2 },
        { productId: unpriced, dose: 1 },
      ],
      fields: [
        { fieldId: north, cropId: wheat, season, areaHa: 10 },
        { fieldId: south, season, areaHa: 5 },
      ],
    });
    const planned = await report(season);
    assert.deepEqual(planned.totals, before.totals, "the plan adds no cost");
    assert.equal(planned.treatments.length, 1);
    assert.deepEqual(planned.gaps, before.gaps, "no missing price, no field without a crop");
    assert.ok(!planned.fields.some((f) => f.fieldId === south), "a field with only a plan is not in the season");
    assert.equal((await costs(season)).length, 1, "nor in the treatment costs the lists show");

    // Once done they count, missing price and all.
    await owner.ok("POST", `${a}/treatments/complete`, { ids: plan.ids, date: day() });
    const done = await report(season);
    assert.equal(done.treatments.length, 3);
    assert.equal(done.totals.directTotal, 108000 + 324000, "2 l/ha on 15 ha at 10 800 gr per litre");
    assert.ok(done.gaps.some((g) => g.kind === "no_price" && g.productId === unpriced));
    assert.ok(done.gaps.some((g) => g.kind === "no_crop" && g.fieldId === south));
    assert.ok(done.fields.some((f) => f.fieldId === south));
  });
});
