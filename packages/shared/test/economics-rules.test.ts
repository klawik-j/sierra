import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { economicsReport, pickPrice, priceTreatments, type PriceCandidate, type ReportInput, type TreatmentCostDto } from "../src/index";

const buy = (over: Partial<PriceCandidate>): PriceCandidate => ({ purchaseId: "p", productId: "komplet", date: "2026-03-01", createdAt: "2026-03-01T10:00:00Z", counterparty: "Agro", quantity: 20, unit: "l", netAmount: 100000, grossAmount: 108000, ...over });

describe("the price rule", () => {
  const list = [buy({ purchaseId: "march", date: "2026-03-01" }), buy({ purchaseId: "may", date: "2026-05-10" }), buy({ purchaseId: "may-later", date: "2026-05-10", createdAt: "2026-05-10T12:00:00Z" })];

  test("the latest purchase on or before the day", () => {
    assert.equal(pickPrice(list, "l", "2026-04-01")?.purchaseId, "march");
    assert.equal(pickPrice(list, "l", "2026-05-10")?.purchaseId, "may-later");
    assert.equal(pickPrice(list, "l", "2026-12-01")?.purchaseId, "may-later");
    assert.equal(pickPrice(list, "l", "2026-04-01")?.later, false);
  });

  test("only bought after the work: the first purchase after it, marked", () => {
    const got = pickPrice(list, "l", "2026-01-15");
    assert.equal(got?.purchaseId, "march");
    assert.equal(got?.later, true);
  });

  test("a purchase in a unit that does not convert is not a price", () => {
    assert.equal(pickPrice([buy({ unit: "kg" })], "l", "2026-04-01"), null);
    assert.equal(pickPrice([], "l", "2026-04-01"), null);
    assert.equal(pickPrice([buy({ unit: "l" })], "ml", "2026-04-01")?.unit, "l");
  });
});

const treatment = (over: Partial<Parameters<typeof priceTreatments>[0][number]> = {}) => ({
  id: "t1",
  fieldId: "f1",
  fieldName: "Pole za lasem",
  cropId: "c1",
  season: 2027,
  kind: "spraying" as const,
  date: "2026-10-01",
  areaHa: 5.5,
  products: [{ productId: "komplet", productName: "Komplet 560 SC", productKind: "plant_protection" as const, unit: "l" as const, dose: 0.5, quantity: 2.75 }],
  ...over,
});

describe("priceTreatments", () => {
  test("quantity × the purchase's amount ÷ its quantity, in the farm's basis, rounded per line", () => {
    const [gross] = priceTreatments([treatment()], [buy({})], "gross");
    // 2,75 l of 20 l bought for 1 080,00 zł gross = 148,50 zł.
    assert.equal(gross!.lines[0]!.cost, 14850);
    assert.equal(gross!.total, 14850);
    assert.equal(gross!.unpriced, 0);
    assert.deepEqual(gross!.lines[0]!.price, { purchaseId: "p", date: "2026-03-01", counterparty: "Agro", quantity: 20, unit: "l", amount: 108000, later: false });
    const [net] = priceTreatments([treatment()], [buy({})], "net");
    assert.equal(net!.lines[0]!.cost, 13750);
  });

  test("units convert: fertilizer bought by the tonne, used in kilograms; a product in ml bought in litres", () => {
    const fert = treatment({ products: [{ productId: "saletra", productName: "Saletra", productKind: "fertilizer", unit: "kg", dose: 150, quantity: 637.5 }] });
    const [t] = priceTreatments([fert], [buy({ productId: "saletra", quantity: 2, unit: "t", netAmount: 380000, grossAmount: 410400 })], "net");
    // 637,5 kg at 1 900 zł/t = 1 211,25 zł.
    assert.equal(t!.lines[0]!.cost, 121125);
    const ml = treatment({ products: [{ productId: "atpolan", productName: "Atpolan", productKind: "other", unit: "ml", dose: 90.909091, quantity: 500 }] });
    const [u] = priceTreatments([ml], [buy({ productId: "atpolan", quantity: 1, unit: "l", netAmount: 6173, grossAmount: 6667 })], "net");
    assert.equal(u!.lines[0]!.cost, 3087);
  });

  test("a product never bought has no cost, not a cost of zero", () => {
    const [t] = priceTreatments([treatment()], [], "gross");
    assert.equal(t!.lines[0]!.cost, null);
    assert.equal(t!.lines[0]!.price, null);
    assert.equal(t!.unpriced, 1);
    assert.equal(t!.total, 0);
  });
});

const priced = (cost: number | null, over: Partial<TreatmentCostDto> = {}): TreatmentCostDto => ({
  treatmentId: "t1",
  fieldId: "f1",
  fieldName: "Pole za lasem",
  cropId: "c1",
  season: 2027,
  kind: "spraying",
  date: "2026-10-01",
  areaHa: 6,
  lines: [{ productId: "komplet", productName: "Komplet", productKind: "plant_protection", quantity: 3, unit: "l", cost, price: null }],
  total: cost ?? 0,
  unpriced: cost === null ? 1 : 0,
  ...over,
});

const base = (over: Partial<ReportInput> = {}): ReportInput => ({
  season: 2027,
  costBasis: "net",
  fields: [
    { id: "f1", name: "Pole za lasem", areaHa: 6 },
    { id: "f2", name: "Pole przy drodze", areaHa: 4 },
  ],
  crops: [
    { id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", areaHa: null },
    { id: "c2", fieldId: "f2", crop: "winter_wheat", name: null, role: "main", areaHa: null },
  ],
  treatments: [],
  yields: [],
  costs: [],
  revenues: [],
  ...over,
});

const cost = (over: Partial<ReportInput["costs"][number]>): ReportInput["costs"][number] => ({ id: "k", category: "other", fieldId: null, cropId: null, crop: null, cropName: null, netAmount: 0, grossAmount: 0, ...over });
const revenue = (over: Partial<ReportInput["revenues"][number]>): ReportInput["revenues"][number] => ({
  id: "r",
  kind: "sale",
  fieldId: null,
  cropId: null,
  crop: "winter_wheat",
  cropName: null,
  output: "main",
  quantity: null,
  unit: null,
  netAmount: 0,
  grossAmount: 0,
  ...over,
});

const fieldRow = (r: ReturnType<typeof economicsReport>, id: string) => r.fields.find((f) => f.fieldId === id)!;

describe("economicsReport", () => {
  test("product costs go to the treatment's field and crop by product kind", () => {
    const r = economicsReport(base({ treatments: [priced(30000)] }));
    const f1 = fieldRow(r, "f1");
    assert.deepEqual(f1.breakdown.direct, { plant_protection: 30000 });
    assert.equal(f1.breakdown.result, -30000);
    assert.deepEqual(f1.treatmentIds, ["t1"]);
    assert.equal(r.crops[0]!.key, "winter_wheat");
    assert.equal(r.crops[0]!.areaHa, 10);
    assert.equal(r.totals.directTotal, 30000);
    assert.equal(r.gaps.length, 0);
    assert.equal(f1.noYield, true, "no harvest recorded yet");
  });

  test("an unpriced line is counted and listed, never added as zero cost silently", () => {
    const r = economicsReport(base({ treatments: [priced(null), priced(null, { treatmentId: "t2" })] }));
    assert.equal(fieldRow(r, "f1").breakdown.unpriced, 2);
    assert.equal(r.totals.unpriced, 2);
    assert.deepEqual(r.gaps, [{ kind: "no_price", productId: "komplet", productName: "Komplet", unit: "l", quantity: 6, lines: 2 }]);
  });

  test("field costs count whole; crop-wide ones spread over that crop's hectares; farm-wide ones are overhead by hectares", () => {
    const r = economicsReport(
      base({
        costs: [
          cost({ id: "rent", category: "rent", fieldId: "f2", netAmount: 80000 }),
          cost({ id: "ins", category: "insurance", crop: "winter_wheat", netAmount: 1000 }),
          cost({ id: "tax", category: "tax", netAmount: 1001 }),
        ],
      }),
    );
    const [f1, f2] = [fieldRow(r, "f1"), fieldRow(r, "f2")];
    assert.deepEqual(f2.breakdown.direct, { rent: 80000, insurance: 400 });
    assert.deepEqual(f1.breakdown.direct, { insurance: 600 });
    assert.deepEqual(f1.breakdown.overhead, { tax: 601 });
    assert.deepEqual(f2.breakdown.overhead, { tax: 400 });
    assert.equal(f2.breakdown.margin, -80400);
    assert.equal(f2.breakdown.result, -80800);
    assert.equal(r.totals.directTotal + r.totals.overheadTotal, 82001, "the parts add up to the whole");
    assert.equal(r.spreadAreaHa, 10);
    assert.deepEqual(
      f1.items.map((i) => [i.id, i.amount, i.spread]),
      [
        ["ins", 600, true],
        ["tax", 601, true],
      ],
    );
  });

  test("gross or net, by the farm's basis", () => {
    const input = base({ costs: [cost({ fieldId: "f1", netAmount: 10000, grossAmount: 12300 })] });
    assert.equal(economicsReport(input).totals.directTotal, 10000);
    assert.equal(economicsReport({ ...input, costBasis: "gross" }).totals.directTotal, 12300);
  });

  test("sales are pooled per crop and shared out by each field's yield; unsold harvest is valued at the average price", () => {
    const r = economicsReport(
      base({
        yields: [
          { fieldId: "f1", cropId: "c1", quantity: 48, unit: "t", output: "main" },
          { fieldId: "f2", cropId: "c2", quantity: 320, unit: "dt", output: "main" },
        ],
        // 60 t sold for 54 000 zł: 900 zł/t. 20 t left.
        revenues: [revenue({ id: "s1", quantity: 40, unit: "t", netAmount: 3600000 }), revenue({ id: "s2", quantity: 20000, unit: "kg", netAmount: 1800000 })],
      }),
    );
    const [f1, f2] = [fieldRow(r, "f1"), fieldRow(r, "f2")];
    assert.equal(f1.breakdown.sales + f2.breakdown.sales, 5400000);
    assert.equal(f1.breakdown.sales, 3240000);
    assert.equal(f1.breakdown.estimate, 1080000);
    assert.equal(f2.breakdown.estimate, 720000);
    assert.equal(f1.breakdown.revenue, 48 * 90000);
    assert.equal(f1.noYield, false);
    const [pool] = r.pools;
    assert.equal(pool!.harvested, 80);
    assert.equal(pool!.sold, 60);
    assert.equal(pool!.price, 90000);
    assert.equal(pool!.estimate, 1800000);
    assert.deepEqual(
      r.gaps.map((g) => g.kind),
      ["estimated"],
    );
    assert.deepEqual(f1.harvest, [{ pool: "winter_wheat|main|t", quantity: 48, sales: 3240000, valuation: 0, estimate: 1080000 }]);
  });

  test("a harvest with no sale and no valuation is a gap, not a revenue of zero", () => {
    const r = economicsReport(base({ yields: [{ fieldId: "f1", cropId: "c1", quantity: 48, unit: "t", output: "main" }] }));
    assert.equal(r.totals.revenue, 0);
    assert.deepEqual(r.gaps, [{ kind: "unsold", pool: "winter_wheat|main|t", crop: "winter_wheat", cropName: null, output: "main", quantity: 48, unit: "t" }]);
  });

  test("valuations count like sales; selling more than was harvested leaves the rest off the fields", () => {
    const r = economicsReport(
      base({
        yields: [{ fieldId: "f1", cropId: "c1", quantity: 10, unit: "t", output: "main" }],
        revenues: [revenue({ id: "v", kind: "valuation", quantity: 5, unit: "t", netAmount: 400000 }), revenue({ id: "s", quantity: 15, unit: "t", netAmount: 1200000 })],
      }),
    );
    const f1 = fieldRow(r, "f1");
    assert.equal(f1.breakdown.valuation, 200000);
    assert.equal(f1.breakdown.sales, 600000);
    assert.equal(r.unassigned.sales, 600000);
    assert.equal(r.unassigned.valuation, 200000);
    assert.equal(r.totals.revenue, 1600000);
    assert.deepEqual(r.gaps, [{ kind: "sold_without_yield", pool: "winter_wheat|main|t", crop: "winter_wheat", cropName: null, output: "main", amount: 800000 }]);
  });

  test("a sale with no harvest of that crop recorded is kept off the fields and listed", () => {
    const r = economicsReport(base({ revenues: [revenue({ crop: "other", cropName: "Facelia", quantity: 2, unit: "t", netAmount: 500000 })] }));
    assert.equal(r.unassigned.sales, 500000);
    assert.equal(r.gaps[0]!.kind, "sold_without_yield");
    assert.equal(r.pools[0]!.key, "other:facelia|main|t");
    assert.equal(r.pools[0]!.cropName, "Facelia");
  });

  test("subsidies: farm-wide ones spread by hectares, crop and field ones where they belong", () => {
    const r = economicsReport(
      base({
        revenues: [
          revenue({ id: "dp", kind: "subsidy", crop: null, output: null, netAmount: 100000 }),
          revenue({ id: "fuel", kind: "other", crop: null, output: null, fieldId: "f2", netAmount: 5000 }),
          revenue({ id: "coupled", kind: "subsidy", crop: "winter_wheat", output: null, netAmount: 10000 }),
        ],
      }),
    );
    assert.equal(fieldRow(r, "f1").breakdown.subsidies, 66000);
    assert.equal(fieldRow(r, "f2").breakdown.subsidies, 44000);
    assert.equal(fieldRow(r, "f2").breakdown.otherRevenue, 5000);
    assert.equal(r.totals.revenue, 115000);
  });

  test("records without a crop: on the field, in a row of their own per crop, and listed", () => {
    const r = economicsReport(
      base({
        treatments: [priced(1000, { cropId: null })],
        costs: [cost({ id: "svc", category: "services", fieldId: "f1", netAmount: 500 })],
        yields: [{ fieldId: "f1", cropId: null, quantity: 3, unit: "t", output: "main" }],
      }),
    );
    assert.equal(fieldRow(r, "f1").breakdown.directTotal, 1500);
    const none = r.crops.find((c) => c.key === "none")!;
    assert.equal(none.breakdown.directTotal, 1500);
    assert.equal(none.areaHa, null);
    assert.deepEqual(r.gaps, [{ kind: "no_crop", fieldId: "f1", fieldName: "Pole za lasem", fieldDeleted: false, treatments: 1, yields: 1, entries: 1 }]);
  });

  test("a field without an area gets no share of spread costs and is listed; with nothing to spread over, costs stay unassigned", () => {
    const r = economicsReport(base({ fields: [{ id: "f1", name: "Pole za lasem", areaHa: null }], crops: [{ id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", areaHa: null }], costs: [cost({ id: "tax", category: "tax", netAmount: 1000 }), cost({ id: "rapeseed", crop: "winter_rapeseed", netAmount: 300 })] }));
    assert.equal(fieldRow(r, "f1").breakdown.overheadTotal, 0);
    assert.equal(r.unassigned.overheadTotal, 1000);
    assert.equal(r.unassigned.directTotal, 300);
    assert.equal(r.totals.result, -1300);
    assert.deepEqual(
      r.gaps.map((g) => g.kind),
      ["unspread", "unspread", "no_area"],
    );
  });

  test("a field without a main crop shares farm costs by its own area; a catch crop does not take a share", () => {
    const r = economicsReport(
      base({
        crops: [
          { id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", areaHa: 3 },
          { id: "c3", fieldId: "f1", crop: "catch_crop", name: null, role: "catch", areaHa: null },
        ],
        costs: [cost({ id: "loose", category: "fuel", fieldId: "f2", netAmount: 1 }), cost({ id: "tax", category: "tax", netAmount: 700 })],
      }),
    );
    assert.equal(fieldRow(r, "f1").breakdown.overheadTotal, 300);
    assert.equal(fieldRow(r, "f2").breakdown.overheadTotal, 400);
    assert.equal(r.crops.find((c) => c.key === "catch_crop")!.breakdown.overheadTotal, 0);
    assert.equal(r.spreadAreaHa, 7);
  });

  test("a deleted field counts with the area it is given, like a live one, and is marked", () => {
    const input = base({ costs: [cost({ id: "rent", category: "rent", fieldId: "f1", cropId: "c1", netAmount: 123000 }), cost({ id: "tax", category: "tax", netAmount: 123000 })] });
    const live = economicsReport(input);
    const gone = economicsReport({ ...input, fields: input.fields.map((f) => (f.id === "f1" ? { ...f, deleted: true } : f)) });
    const unmark = (r: ReturnType<typeof economicsReport>) => ({ ...r, fields: r.fields.map((f) => ({ ...f, fieldDeleted: false })) });
    assert.deepEqual(unmark(gone), live, "every figure, share and gap is the same");
    assert.deepEqual(
      gone.fields.map((f) => [f.fieldName, f.fieldDeleted, f.areaHa, f.breakdown.overheadTotal]),
      [
        ["Pole przy drodze", false, 4, 49200],
        ["Pole za lasem", true, 6, 73800],
      ],
    );
    assert.equal(gone.crops.every((c) => !c.fieldDeleted), true);
    assert.deepEqual(gone.gaps, []);
  });

  test("a deleted field takes part in a season only through its records there, not through a crop planned on it", () => {
    const fields = [
      { id: "f1", name: "Pole za lasem", areaHa: 6, deleted: true },
      { id: "f2", name: "Pole przy drodze", areaHa: 4 },
    ];
    const planned = economicsReport(base({ fields, costs: [cost({ id: "tax", category: "tax", netAmount: 1000 }), cost({ id: "ins", category: "insurance", crop: "winter_wheat", netAmount: 500 })] }));
    assert.deepEqual(
      planned.fields.map((f) => f.fieldId),
      ["f2"],
    );
    assert.deepEqual([fieldRow(planned, "f2").breakdown.overheadTotal, fieldRow(planned, "f2").breakdown.directTotal, planned.spreadAreaHa, planned.crops[0]!.areaHa], [1000, 500, 4, 4]);
    assert.deepEqual(planned.gaps, []);

    for (const records of [{ treatments: [priced(100)] }, { yields: [{ fieldId: "f1", cropId: "c1", quantity: 1, unit: "t" as const, output: "main" as const }] }, { costs: [cost({ id: "rent", fieldId: "f1", netAmount: 1 })] }, { revenues: [revenue({ id: "sub", kind: "subsidy", crop: null, fieldId: "f1", netAmount: 1 })] }]) {
      const r = economicsReport(base({ fields, ...records }));
      assert.deepEqual([fieldRow(r, "f1").fieldDeleted, fieldRow(r, "f1").areaHa, r.spreadAreaHa], [true, 6, 10], "any record keeps it and its crops in");
    }
  });

  test("a deleted field without an area is listed as one, marked deleted", () => {
    const r = economicsReport(base({ fields: [{ id: "f1", name: "Pole za lasem", areaHa: null, deleted: true }], crops: [], treatments: [priced(100, { cropId: null })] }));
    assert.deepEqual(
      r.gaps.filter((g) => g.kind === "no_area" || g.kind === "no_crop").map((g) => [g.kind, "fieldDeleted" in g && g.fieldDeleted]),
      [
        ["no_crop", true],
        ["no_area", true],
      ],
    );
  });

  test("a farm with nothing recorded has an empty report", () => {
    const r = economicsReport(base({ fields: [], crops: [] }), false);
    assert.equal(r.fields.length, 0);
    assert.equal(r.crops.length, 0);
    assert.equal(r.totals.result, 0);
    assert.equal(r.basisChosen, false);
    assert.equal(r.spreadAreaHa, 0);
  });
});
