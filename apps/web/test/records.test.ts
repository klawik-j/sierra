import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { crc32 as zlibCrc32 } from "node:zlib";
import { protectionRows, type CropDto, type ProtectionRecordDto, type TreatmentDto, type FieldCardDto } from "@sierra/shared";
import { translator } from "../src/core/i18n";
import { csv, fileSlug } from "../src/features/records/files";
import { periodChoices, periodFromParams, periodParams } from "../src/features/records/period";
import { fieldCardPdfModel, protectionPdfModel, treatmentProductsText } from "../src/features/records/pdfModel";
import { gapsText, periodText, protectionInfo, protectionJson, protectionTable } from "../src/features/records/protection";
import { filterTreatments, treatmentTable } from "../src/features/records/treatmentList";
import { columnName, crc32, xlsx, xmlText } from "../src/features/records/xlsx";

const pl = translator("pl");
const en = translator("en");

/** The parts of a stored ZIP, read the way an unzipper does: local headers, with each part's CRC checked. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    assert.equal(view.getUint16(at + 8, true), 0, "stored");
    const crc = view.getUint32(at + 14, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    assert.equal(crc, zlibCrc32(data), `CRC of ${name}`);
    parts.set(name, new TextDecoder().decode(data));
    at += 30 + nameLength + size;
  }
  assert.equal(view.getUint32(at, true), 0x02014b50, "the central directory follows the parts");
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), parts.size, "the directory lists every part");
  assert.equal(view.getUint32(end + 16, true), at, "and says where it starts");
  return parts;
}

/** Cells of a sheet as `{ A1: "text" | number }`. */
function cells(xml: string) {
  const out: Record<string, string | number> = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?: t="inlineStr")?>(?:<is><t xml:space="preserve">([^<]*)<\/t><\/is>|<v>([^<]*)<\/v>)<\/c>/g)) {
    out[m[1]!] = m[2] !== undefined ? m[2].replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"') : Number(m[3]);
  }
  return out;
}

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
  machineIds: ["m1"],
  performedBy: "u1",
  reason: "Chwasty",
  bbch: 25,
  waterLPerHa: 200,
  notes: null,
  products: [{ productId: "p1", productName: "Mustang Forte", productKind: "plant_protection", unit: "l", dose: 0.8, quantity: 3.2 }],
  createdBy: "u1",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const crop = (over: Partial<CropDto> = {}): CropDto => ({ id: "c1", fieldId: "f1", fieldName: "Za lasem", season: 2027, crop: "winter_wheat", eppoCode: "TRZAW", name: null, variety: null, role: "main", areaHa: null, notes: null, plannedYield: null, plannedUnit: "t", recordCount: 1, createdAt: "", ...over });

const record = (treatments: TreatmentDto[], lpis: { season: number; designation: string }[] = []): ProtectionRecordDto => ({
  from: "2027-01-01",
  to: "2027-12-31",
  season: null,
  rows: protectionRows({
    treatments,
    crops: [crop()],
    fields: [{ id: "f1", name: "Za lasem", deleted: false, parcels: [{ teryt: "300303_2.0006.64", number: "64", precinct: "Goślinowo" }], lpis }],
    products: [{ id: "p1", registrationNo: "R-47/2011" }],
    people: [{ id: "u1", name: "Olga" }],
  }),
});

const farm = { name: "Gospodarstwo Kowalski", address: "Goślinowo 5, 62-200 Gniezno" };
const now = new Date(2027, 11, 31, 9, 5);

describe("xlsx", () => {
  test("CRC-32 as zip and PNG compute it", () => {
    const data = new TextEncoder().encode("Pszenica ozima, żółć");
    assert.equal(crc32(data), zlibCrc32(data));
    assert.equal(crc32(new Uint8Array()), 0);
  });

  test("column names run A..Z, AA..", () => {
    assert.deepEqual([0, 25, 26, 27, 701, 702].map(columnName), ["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  test("text is escaped and characters XML refuses are dropped", () => {
    assert.equal(xmlText(`<a href="x">B & C</a>\u0001\u000b`), "&lt;a href=&quot;x&quot;&gt;B &amp; C&lt;/a&gt;");
  });

  test("a workbook: every part a spreadsheet needs, a bold frozen header with filters, text and numbers", () => {
    const parts = unzip(
      xlsx([
        { name: "Ewidencja: 2027/1", header: ["Lp.", "Środek", "Dawka"], rows: [[1, "Mustang & Co <ŚOR>", 0.8], [2, null, 12.5]] },
        { name: "Druga", header: ["A"], rows: [] },
      ]),
    );
    assert.deepEqual([...parts.keys()], ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    assert.match(parts.get("xl/workbook.xml")!, /<sheet name="Ewidencja {2}2027 1" sheetId="1" r:id="rId1"\/><sheet name="Druga" sheetId="2" r:id="rId2"\/>/);
    const sheet = parts.get("xl/worksheets/sheet1.xml")!;
    assert.deepEqual(cells(sheet), { A1: "Lp.", B1: "Środek", C1: "Dawka", A2: 1, B2: "Mustang & Co <ŚOR>", C2: 0.8, A3: 2, C3: 12.5 });
    assert.match(sheet, /<c r="A1" s="1" t="inlineStr">/, "the header is bold");
    assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(sheet, /<autoFilter ref="A1:C3"\/>/);
    assert.match(parts.get("[Content_Types].xml")!, /sheet2\.xml/);
  });
});

describe("csv", () => {
  const table = { header: ["Pole", "Dawka"], rows: [["Za \"lasem\"", 0.8], ["=SUM(A1)", null]] };

  test("Polish: a byte order mark, semicolons, decimal commas, quoted text, CRLF", () => {
    assert.equal(csv(table, "pl"), '\ufeff"Pole";"Dawka"\r\n"Za ""lasem""";0,8\r\n"\'=SUM(A1)";\r\n');
  });

  test("English: commas and decimal points", () => {
    assert.equal(csv(table, "en"), '\ufeff"Pole","Dawka"\r\n"Za ""lasem""",0.8\r\n"\'=SUM(A1)",\r\n');
  });

  test("file names without Polish letters or spaces", () => {
    assert.equal(fileSlug("Ewidencja-zabiegow-SOR", "Gospodarstwo Łąka Żółta", "sezon-2027"), "Ewidencja-zabiegow-SOR-Gospodarstwo-Laka-Zolta-sezon-2027");
  });
});

describe("the plant protection record's files", () => {
  test("a table with a column for every item, always in Polish, machine-readable values", () => {
    const table = protectionTable(record([treatment({}), treatment({ id: "t2", date: "2027-05-01", bbch: null, reason: null })]).rows, pl);
    assert.deepEqual(table.header, [
      "Lp.",
      "Data zabiegu",
      "Godzina rozpoczęcia",
      "Pole",
      "Działki rolne (wniosek ARiMR)",
      "Działki ewidencyjne (identyfikatory)",
      "Uprawa",
      "Kod EPPO uprawy",
      "Faza rozwojowa (BBCH)",
      "Środek ochrony roślin",
      "Numer zezwolenia",
      "Dawka na ha",
      "Jednostka dawki",
      "Powierzchnia zabiegu (ha)",
      "Ilość łącznie",
      "Ilość cieczy (l/ha)",
      "Przyczyna zabiegu",
      "Wykonawca",
      "Braki w ewidencji",
    ]);
    assert.deepEqual(table.rows[0], [1, "2027-04-20", "06:30", "Za lasem", null, "300303_2.0006.64", "Pszenica ozima", "TRZAW", 25, "Mustang Forte", "R-47/2011", 0.8, "l/ha", 4, 3.2, 200, "Chwasty", "Olga", null]);
    assert.equal(table.rows[1]![18], "brak fazy BBCH, brak przyczyny zabiegu");
  });

  test("the spreadsheet's second sheet names the farm, the period and the law", () => {
    const info = protectionInfo(record([]), farm, pl, now);
    assert.deepEqual(info.rows.slice(0, 5), [
      ["Dokument", "Ewidencja zabiegów środkami ochrony roślin"],
      ["Gospodarstwo", "Gospodarstwo Kowalski"],
      ["Adres", "Goślinowo 5, 62-200 Gniezno"],
      ["Okres", "01.01.2027 – 31.12.2027"],
      ["Liczba wpisów", 0],
    ]);
    assert.match(String(info.rows[6]![1]), /2023\/564/);
  });

  test("the whole record as an XLSX file and as CSV", () => {
    const rows = record([treatment({})]).rows;
    const parts = unzip(xlsx([{ name: pl("rec.sheet"), ...protectionTable(rows, pl) }]));
    const sheet = cells(parts.get("xl/worksheets/sheet1.xml")!);
    assert.equal(sheet.J1, "Środek ochrony roślin");
    assert.equal(sheet.K2, "R-47/2011");
    assert.equal(sheet.L2, 0.8);
    const text = csv(protectionTable(rows, pl), "pl").split("\r\n");
    assert.equal(text[1], '1;"2027-04-20";"06:30";"Za lasem";;"300303_2.0006.64";"Pszenica ozima";"TRZAW";25;"Mustang Forte";"R-47/2011";0,8;"l/ha";4;3,2;200;"Chwasty";"Olga";');
  });

  test("JSON with stable English keys for other software", () => {
    const json = protectionJson(record([treatment({})]), farm, pl, now);
    assert.equal(json.format, "sierra.plant-protection-record/1");
    assert.deepEqual(json.period, { from: "2027-01-01", to: "2027-12-31" });
    assert.deepEqual(json.records[0], {
      date: "2027-04-20",
      startTime: "06:30",
      field: { name: "Za lasem", deleted: false, agriculturalParcels: [], applicationYear: null, cadastralParcels: ["300303_2.0006.64"], location: "Goślinowo (300303_2.0006): 64" },
      crop: { eppoCode: "TRZAW", name: "Pszenica ozima" },
      bbch: 25,
      product: { name: "Mustang Forte", authorisationNumber: "R-47/2011" },
      dosePerHa: { value: 0.8, unit: "l/ha" },
      treatedAreaHa: 4,
      totalQuantity: { value: 3.2, unit: "l" },
      sprayVolumeLPerHa: 200,
      reason: "Chwasty",
      operator: "Olga",
      missing: [],
    });
  });

  test("the agricultural parcels of the season's application are the location when imported; the cadastral ones stay listed", () => {
    const rec = record([treatment({})], [
      { season: 2027, designation: "A" },
      { season: 2027, designation: "C" },
    ]);
    const table = protectionTable(rec.rows, pl);
    assert.deepEqual(table.rows[0]!.slice(3, 6), ["Za lasem", "A, C", "300303_2.0006.64"]);
    const json = protectionJson(rec, farm, pl, now);
    assert.deepEqual(json.records[0]!.field, { name: "Za lasem", deleted: false, agriculturalParcels: ["A", "C"], applicationYear: 2027, cadastralParcels: ["300303_2.0006.64"], location: "działki rolne A, C (wniosek ARiMR 2027)" });
    const pdf = protectionPdfModel(rec, farm, pl, now);
    assert.equal(pdf.tables[0]!.body[0]![2]!.text, "Za lasem\ndziałki rolne A, C (wniosek ARiMR 2027)");
  });

  test("periods and gaps in words", () => {
    assert.equal(periodText(pl, { from: null, to: null, season: 2027 }), "sezon (zbiór) 2027");
    assert.equal(gapsText(pl, { gaps: ["eppo", "bbch"] }), "uprawa bez kodu EPPO, brak fazy BBCH");
    assert.equal(gapsText(pl, { gaps: ["eppo", "bbch"] }, false), "brak fazy BBCH");
  });

  test("the PDF: landscape, the farm and period on top, a cell per item, missing ones marked, a signature line", () => {
    const model = protectionPdfModel(record([treatment({}), treatment({ id: "t2", date: "2027-05-01", startTime: null, reason: null })]), farm, pl, now);
    assert.equal(model.orientation, "landscape");
    assert.equal(model.fileTitle, "Ewidencja zabiegów środkami ochrony roślin – Gospodarstwo Kowalski – 01.01.2027 – 31.12.2027");
    assert.deepEqual(model.facts, [
      ["Okres", "01.01.2027 – 31.12.2027"],
      ["Liczba wpisów", "2"],
      ["Wygenerowano", "31.12.2027 09:05"],
    ]);
    const [table] = model.tables;
    assert.equal(table!.head.length, table!.widths.length);
    assert.equal(table!.body[0]!.length, table!.head.length);
    assert.deepEqual(
      table!.body[0]!.map((c) => c.text),
      ["1", "20.04.2027\n06:30", "Za lasem\nGoślinowo (300303_2.0006): 64", "Pszenica ozima\nTRZAW", "25", "Mustang Forte\nnr R-47/2011", "0,8 l/ha", "4", "3,2 l", "200", "Chwasty", "Olga"],
    );
    assert.deepEqual(
      table!.body[1]!.flatMap((c, i) => (c.missing ? [i] : [])),
      [1, 10],
      "the start time and the reason are missing",
    );
    assert.equal(table!.body[1]![1]!.text, "01.05.2027\n—");
    assert.equal(model.signature, "data i podpis prowadzącego ewidencję");
    assert.equal(model.pageOf, "Strona {page} z {pages}");
  });
});

describe("the field card's PDF", () => {
  const card: FieldCardDto = {
    season: 2027,
    field: { assetId: "f1", boundarySource: "parcels", boundaryAreaHa: 4.87, parcelCount: 1, parcelsAreaHa: 4.87, parcelsAreaOfficial: true, areaHa: 4.5, areaBasis: "usable", soilClasses: ["RIIIa"], parcelTeryts: ["300303_2.0006.64"], pastAreas: [], excludedAreaHa: 0, treatableAreaHa: 4.5, exclusionCount: 0, name: "Za lasem", type: "arable", notes: null, usableAreaHa: 4.5, deleted: false },
    parcels: [{ teryt: "300303_2.0006.64", number: "64", precinct: "Goślinowo", commune: "Gniezno", county: null, voivodeship: null, areaHa: 4.87, areaSource: "registry", soilClasses: ["RIIIa"] }],
    lpis: [],
    crops: [crop({ variety: "RGT" })],
    treatments: [treatment({})],
    yields: [{ id: "y1", fieldId: "f1", fieldName: "Za lasem", cropId: "c1", season: 2027, date: "2027-07-30", areaHa: 4.5, quantity: 36, unit: "t", output: "main", moisturePct: 14.5, ticketId: null, notes: null, createdBy: null, createdAt: "" }],
    photos: [{ id: "ph1", ownerType: "asset", ownerId: "f1", tag: "other", name: "a.jpg", mime: "image/jpeg", size: 1, width: 1, height: 1, caption: null, isImage: true, uploadedBy: null, createdAt: "2027-05-02T10:00:00.000Z" }],
  };

  test("the land, crops, treatments with products and doses, yields per hectare and photos, in the user's language", () => {
    const model = fieldCardPdfModel(card, farm, en, "en", new Map([["u1", "Olga"]]), now, true);
    assert.equal(model.orientation, "portrait");
    assert.equal(model.title, "Field card: Za lasem");
    assert.deepEqual(model.lines, ["Harvest 2027"]);
    assert.deepEqual(model.facts[0], ["Area to calculate with", "4.50 ha (usable, entered by hand)"]);
    assert.deepEqual(model.facts[1], ["Land use", "Arable land"]);
    const [parcels, crops, treatments, yields] = model.tables;
    assert.deepEqual(parcels!.body[0]!.map((c) => c.text), ["300303_2.0006.64", "Goślinowo", "Gniezno", "4.87 ha", "RIIIa"]);
    assert.deepEqual(crops!.body[0]!.map((c) => c.text), ["Winter wheat", "RGT", "Main crop", "whole field", "TRZAW"]);
    assert.deepEqual(treatments!.body[0]!.map((c) => c.text), ["04/20/2027\n06:30", "Spraying", "4", "Mustang Forte: 0.8 l/ha (3.2 l)", "25", "Winter wheat\nReason: Chwasty\nSpray: 200 l/ha", "Olga"]);
    assert.deepEqual(yields!.body[0]!.map((c) => c.text), ["07/30/2027", "Main crop", "36 t", "8 t/ha", "4.5", "14.5%"]);
    assert.deepEqual(model.photos, [{ fileId: "ph1", caption: "05/02/2027" }]);
    assert.deepEqual(fieldCardPdfModel(card, farm, en, "en", new Map(), now, false).photos, []);
  });

  test("the agricultural parcels of the season's application come first when it was imported", () => {
    const model = fieldCardPdfModel({ ...card, lpis: [{ season: 2027, designation: "A", cropName: "pszenica zwyczajna ozima", cropCode: null, declaredAreaHa: 4.47 }] }, farm, pl, "pl", new Map(), now, false);
    assert.equal(model.tables[0]!.title, "Działki rolne (wniosek ARiMR 2027)");
    assert.deepEqual(model.tables[0]!.body[0]!.map((c) => c.text), ["A", "pszenica zwyczajna ozima", "4,47 ha"]);
    assert.equal(model.tables[1]!.title, "Działki ewidencyjne");
  });

  test("an empty season says so in each part", () => {
    const model = fieldCardPdfModel({ ...card, parcels: [], crops: [], treatments: [], yields: [], photos: [] }, farm, pl, "pl", new Map(), now, true);
    assert.deepEqual(
      model.tables.map((x) => [x.body.length, x.empty]),
      [
        [0, "Pole nie ma działek ewidencyjnych."],
        [0, "Brak uprawy w tym sezonie."],
        [0, "Brak wykonanych zabiegów w tym sezonie."],
        [0, "Brak zapisanych plonów."],
      ],
    );
  });

  test("products of a treatment, one per line", () => {
    const two = treatment({ products: [...treatment({}).products, { productId: "p2", productName: "Saletra", productKind: "fertilizer", unit: "kg", dose: 150, quantity: 600 }] });
    assert.equal(treatmentProductsText(pl, "pl", two), "Mustang Forte: 0,8 l/ha (3,2 l)\nSaletra: 150 kg/ha (600 kg)");
  });
});

describe("the treatment list", () => {
  const list = [
    treatment({ id: "a", date: "2027-05-01", kind: "spraying" }),
    treatment({ id: "b", date: "2027-03-10", kind: "fertilizing", cropId: null, products: [{ productId: "n", productName: "RSM", productKind: "fertilizer", unit: "l", dose: 100, quantity: 400 }], performedBy: "u2" }),
    treatment({ id: "c", date: "2027-06-01", status: "planned", fieldId: "f2", fieldName: "Łąka", products: [] }),
  ];
  const crops = [crop()];

  test("each filter narrows the season's records; oldest first", () => {
    const ids = (f: Parameters<typeof filterTreatments>[2]) => filterTreatments(list, crops, f).map((x) => x.id);
    assert.deepEqual(ids({}), ["b", "a", "c"]);
    assert.deepEqual(ids({ fieldId: "f2" }), ["c"]);
    assert.deepEqual(ids({ crop: "winter_wheat" }), ["a", "c"]);
    assert.deepEqual(ids({ crop: "none" }), ["b"]);
    assert.deepEqual(ids({ kind: "fertilizing" }), ["b"]);
    assert.deepEqual(ids({ productId: "p1" }), ["a"]);
    assert.deepEqual(ids({ performedBy: "u2" }), ["b"]);
    assert.deepEqual(ids({ status: "planned" }), ["c"]);
    assert.deepEqual(ids({ from: "2027-04-01", to: "2027-05-31" }), ["a"]);
  });

  test("a row per product line, a record without products in one row; no prices", () => {
    const names = { person: (id: string) => (id === "u1" ? "Olga" : null), machine: () => "Opryskiwacz" };
    const table = treatmentTable(filterTreatments(list, crops, {}), crops, pl, names);
    assert.equal(table.header.length, table.rows[0]!.length);
    assert.ok(!table.header.some((h) => /cen|koszt|zł/i.test(h)));
    assert.deepEqual(table.rows[1], ["2027-05-01", "06:30", "Wykonany", "Oprysk", "Za lasem", "Pszenica ozima", 2027, 4, "Mustang Forte", "Środek ochrony roślin", 0.8, "l/ha", 3.2, 25, 200, "Chwasty", "Olga", "Opryskiwacz", null]);
    assert.deepEqual(table.rows[2]!.slice(2, 13), ["Zaplanowany", "Oprysk", "Łąka", "Pszenica ozima", 2027, 4, null, null, null, null, null]);
    const csvText = csv(table, "pl");
    assert.ok(csvText.startsWith('\ufeff"Data";"Godzina rozpoczęcia";"Stan"'));
  });

  test("with a product filter only that product's lines", () => {
    const mixed = treatment({ products: [...treatment({}).products, { productId: "n", productName: "RSM", productKind: "fertilizer", unit: "l", dose: 100, quantity: 400 }] });
    const table = treatmentTable([mixed], crops, pl, { person: () => null, machine: () => null }, "n");
    assert.deepEqual(
      table.rows.map((r) => r[8]),
      ["RSM"],
    );
  });
});

describe("periods", () => {
  test("this year and two before, the season worked towards and two before", () => {
    assert.deepEqual(
      periodChoices("2026-12-04").map((p) => p.key),
      ["year:2026", "year:2025", "year:2024", "season:2027", "season:2026", "season:2025"],
    );
    assert.deepEqual(periodChoices("2026-12-04")[0], { key: "year:2026", from: "2026-01-01", to: "2026-12-31", season: null });
  });

  test("read from the address and written back; this year by default", () => {
    const read = (q: string) => periodFromParams(new URLSearchParams(q), "2026-12-04");
    assert.deepEqual(read("year=2025"), { key: "year:2025", from: "2025-01-01", to: "2025-12-31", season: null });
    assert.deepEqual(read("season=2027"), { key: "season:2027", from: null, to: null, season: 2027 });
    assert.deepEqual(read("from=2026-03-01&to=2026-05-31"), { key: "custom", from: "2026-03-01", to: "2026-05-31", season: null });
    assert.equal(read("from=2026-05-31&to=2026-03-01").key, "year:2026", "a reversed range is not taken");
    assert.equal(read("year=abc").key, "year:2026");
    assert.deepEqual(periodParams(read("year=2025")), { year: "2025" });
    assert.deepEqual(periodParams(read("season=2027")), { season: "2027" });
    assert.deepEqual(periodParams(read("from=2026-03-01&to=2026-05-31")), { from: "2026-03-01", to: "2026-05-31" });
  });
});
