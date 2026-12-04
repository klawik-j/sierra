import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { calendarYear, locationText, parcelText, protectionRows, recordSummary, rowComplete, rowGaps, seasonWindow, type ProtectionSource, type TreatmentDto, type TreatmentLineDto } from "../src/index";

const line = (productId: string, productKind: TreatmentLineDto["productKind"] = "plant_protection", dose = 1.5): TreatmentLineDto => ({ productId, productName: productId.toUpperCase(), productKind, unit: "l", dose, quantity: dose * 4 });

const treatment = (over: Partial<TreatmentDto>): TreatmentDto => ({
  id: "t1",
  fieldId: "f1",
  fieldName: "Za lasem",
  cropId: "c1",
  season: 2027,
  kind: "spraying",
  status: "done",
  groupId: null,
  date: "2027-04-20",
  startTime: "06:30",
  areaHa: 4,
  ticketId: null,
  machineIds: [],
  performedBy: "u1",
  reason: "Chwasty dwuliścienne",
  bbch: 25,
  waterLPerHa: 200,
  notes: null,
  products: [line("p1")],
  createdBy: "u1",
  createdAt: "2027-04-20T08:00:00.000Z",
  updatedAt: "2027-04-20T08:00:00.000Z",
  ...over,
});

const source = (treatments: TreatmentDto[], over: Partial<ProtectionSource> = {}): ProtectionSource => ({
  treatments,
  crops: [
    { id: "c1", crop: "winter_wheat", name: null, eppoCode: "TRZAW" },
    { id: "c2", crop: "catch_crop", name: null, eppoCode: null },
  ],
  fields: [
    { id: "f1", name: "Za lasem", deleted: false, parcels: [{ teryt: "300303_2.0006.64", number: "64", precinct: "Goślinowo" }] },
    { id: "f2", name: "Sprzedane", deleted: true, parcels: [] },
  ],
  products: [
    { id: "p1", registrationNo: "R-16/2024 h.r." },
    { id: "p2", registrationNo: null },
  ],
  people: [{ id: "u1", name: "Olga" }],
  ...over,
});

describe("protectionRows", () => {
  test("a line per plant protection product of a done treatment, with every item of the record", () => {
    const rows = protectionRows(source([treatment({ products: [line("p1"), line("fert", "fertilizer"), line("p2", "plant_protection", 0.2)] })]));
    assert.equal(rows.length, 2, "the fertilizer of a mixed tank is not in the plant protection record");
    const [first, second] = rows;
    assert.deepEqual(
      { ...first, gaps: first!.gaps },
      {
        treatmentId: "t1",
        groupId: null,
        kind: "spraying",
        date: "2027-04-20",
        startTime: "06:30",
        season: 2027,
        fieldId: "f1",
        fieldName: "Za lasem",
        fieldDeleted: false,
        lpis: [],
        parcels: [{ teryt: "300303_2.0006.64", number: "64", precinct: "Goślinowo" }],
        cropId: "c1",
        crop: "winter_wheat",
        cropName: null,
        eppoCode: "TRZAW",
        bbch: 25,
        productId: "p1",
        productName: "P1",
        registrationNo: "R-16/2024 h.r.",
        dose: 1.5,
        unit: "l",
        quantity: 6,
        areaHa: 4,
        reason: "Chwasty dwuliścienne",
        performedBy: "u1",
        performedByName: "Olga",
        waterLPerHa: 200,
        createdBy: "u1",
        gaps: [],
      },
    );
    assert.deepEqual([second!.productId, second!.dose, second!.gaps], ["p2", 0.2, ["registrationNo"]]);
  });

  test("planned treatments are never in the record", () => {
    assert.deepEqual(protectionRows(source([treatment({ status: "planned" })])), []);
  });

  test("a done spraying without a plant protection product is a line with the gap, other work without one is not in the record", () => {
    const rows = protectionRows(source([treatment({ id: "foliar", products: [line("fert", "fertilizer")] }), treatment({ id: "sow", kind: "sowing", products: [line("seed", "seed")] })]));
    assert.deepEqual(
      rows.map((r) => [r.treatmentId, r.productId, r.gaps]),
      [["foliar", null, ["product"]]],
    );
  });

  test("a sowing with a treated seed's plant protection product is in the record", () => {
    const rows = protectionRows(source([treatment({ kind: "sowing", products: [line("p1")] })]));
    assert.deepEqual(
      rows.map((r) => [r.kind, r.productId]),
      [["sowing", "p1"]],
    );
  });

  test("oldest first: day, start time, field", () => {
    const rows = protectionRows(
      source([
        treatment({ id: "late", date: "2027-05-02" }),
        treatment({ id: "noon", date: "2027-04-20", startTime: "12:00" }),
        treatment({ id: "dawn-b", date: "2027-04-20", startTime: "05:00", fieldName: "B" }),
        treatment({ id: "dawn-a", date: "2027-04-20", startTime: "05:00", fieldName: "A", fieldId: "fa" }),
      ]),
    );
    assert.deepEqual(
      rows.map((r) => r.treatmentId),
      ["dawn-a", "dawn-b", "noon", "late"],
    );
  });

  test("a deleted field keeps its lines, under its own name", () => {
    const [row] = protectionRows(source([treatment({ fieldId: "f2", fieldName: "Sprzedane" })]));
    assert.deepEqual([row!.fieldName, row!.fieldDeleted, row!.gaps], ["Sprzedane", true, ["location"]]);
  });

  test("everything the law asks for and the farm can fill in is named when it is missing", () => {
    const [row] = protectionRows(source([treatment({ cropId: null, startTime: null, bbch: null, reason: "  ", products: [line("p2")] })], { fields: [] }));
    assert.deepEqual(row!.gaps, ["registrationNo", "startTime", "crop", "bbch", "reason", "location"]);
    assert.equal(rowComplete(row!), false);
  });

  test("the location is the season's agricultural parcels when the application was imported, else the cadastral parcels", () => {
    const lpis = [
      { season: 2026, designation: "Z" },
      { season: 2027, designation: "B" },
      { season: 2027, designation: "A" },
    ];
    const fields = [{ id: "f2", name: "Bez działek", deleted: false, parcels: [], lpis }];
    const [row] = protectionRows(source([treatment({ fieldId: "f2" })], { fields }));
    assert.deepEqual([row!.lpis, row!.parcels, row!.gaps], [["B", "A"], [], []], "the season's only, as the application lists them");
    const [other] = protectionRows(source([treatment({ fieldId: "f2", season: 2028 })], { fields }));
    assert.deepEqual([other!.lpis, other!.gaps], [[], ["location"]], "another season's application is not this season's location");
    const label = (list: string, year: number) => `działki rolne ${list} (wniosek ${year})`;
    assert.equal(locationText(row!, label), "działki rolne B, A (wniosek 2027)");
    const [cadastral] = protectionRows(source([treatment({})]));
    assert.equal(locationText(cadastral!, label), "Goślinowo (300303_2.0006): 64");
  });

  test("a crop without an EPPO code is a note, not a missing item", () => {
    const [row] = protectionRows(source([treatment({ cropId: "c2" })]));
    assert.deepEqual(row!.gaps, ["eppo"]);
    assert.equal(rowComplete(row!), true);
  });

  test("BBCH 0 is a stage, not a gap; a crop the record cannot find counts as none", () => {
    const [row] = protectionRows(source([treatment({ bbch: 0, cropId: "unknown" })]));
    assert.deepEqual([row!.bbch, row!.cropId, row!.gaps], [0, null, ["crop"]]);
  });

  test("who did it stays empty for someone no longer known", () => {
    const [row] = protectionRows(source([treatment({ performedBy: "gone" })]));
    assert.equal(row!.performedByName, null);
  });
});

describe("rowGaps", () => {
  test("a line without a product does not also ask for its number", () => {
    const [row] = protectionRows(source([treatment({ products: [] })]));
    assert.deepEqual(rowGaps(row!), ["product"]);
  });
});

describe("recordSummary", () => {
  test("counts lines, treatments, fields, incomplete lines and each gap", () => {
    const rows = protectionRows(
      source([
        treatment({ id: "a", products: [line("p1"), line("p2")] }),
        treatment({ id: "b", fieldId: "f2", bbch: null }),
        treatment({ id: "c", cropId: "c2" }),
      ]),
    );
    const summary = recordSummary(rows);
    assert.deepEqual(
      { ...summary, gaps: Object.fromEntries(Object.entries(summary.gaps).filter(([, n]) => n)) },
      { rows: 4, treatments: 3, fields: 2, incomplete: 2, gaps: { registrationNo: 1, bbch: 1, location: 1, eppo: 1 } },
    );
  });
});

describe("parcelText", () => {
  test("numbers grouped by precinct, each with its identifier prefix", () => {
    assert.equal(
      parcelText([
        { teryt: "300303_2.0006.64", number: "64", precinct: "Goślinowo" },
        { teryt: "300303_2.0006.69", number: "69", precinct: "Goślinowo" },
        { teryt: "120612_5.0009.500/2", number: "500/2", precinct: null },
      ]),
      "Goślinowo (300303_2.0006): 64, 69; 120612_5.0009: 500/2",
    );
    assert.equal(parcelText([]), "");
  });
});

describe("periods", () => {
  test("a calendar year and a season's window", () => {
    assert.deepEqual(calendarYear(2027), { from: "2027-01-01", to: "2027-12-31" });
    assert.deepEqual(seasonWindow(2027), { from: "2026-08-01", to: "2027-10-31" });
  });
});
