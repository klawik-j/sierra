import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { areaHa, type AreaGeometry } from "@sierra/shared";
import { geoJson, kml, shapefile, type FieldShape } from "../src/features/fields/exportShapes";
import { addCorner, canClose, canRemove, canUndo, clear, close, insertCorner, moveCorner, newShape, removeCorner, replaceWith, select, snapPoint, toGeometry, toLine, undo } from "../src/features/fields/shapeEditor";
import { zip } from "../src/features/records/xlsx";
import { translator } from "../src/core/i18n";
import { cardAreaBasis } from "../src/features/records/pdfModel";
import { buildRows, rowArea, seasonAreas } from "../src/features/rotation/grid";
import type { AssetDto, CropDto, FieldCardDto, FieldDto } from "@sierra/shared";

const square = (w: number, s: number, d = 0.002): { type: "Polygon"; coordinates: number[][][] } => ({
  type: "Polygon",
  coordinates: [
    [
      [w, s],
      [w + d, s],
      [w + d, s + d],
      [w, s + d],
      [w, s],
    ],
  ],
});

describe("drawing a shape", () => {
  test("taps add corners, the first corner closes it, undo goes back step by step", () => {
    let s = newShape("polygon");
    assert.equal(toGeometry(s), null);
    s = addCorner(s, [17.6, 52.5]);
    s = addCorner(s, [17.602, 52.5]);
    assert.equal(canClose(s), false, "two corners enclose nothing");
    s = addCorner(s, [17.602, 52.502]);
    s = addCorner(s, [17.6, 52.502]);
    assert.equal(canClose(s), true);
    s = close(s);
    assert.equal(s.open, false);
    const g = toGeometry(s)!;
    assert.equal(g.type, "Polygon");
    assert.equal((g as { coordinates: number[][][] }).coordinates[0]!.length, 5, "closed ring");
    assert.ok(areaHa(g) > 3);
    assert.deepEqual(addCorner(s, [17.7, 52.6]).parts, s.parts, "a tap on a closed shape adds nothing");
    s = undo(s);
    assert.equal(s.open, true, "undo reopens it");
    for (let i = 0; i < 4; i++) s = undo(s);
    assert.deepEqual(s.parts, [[[]]]);
    assert.equal(canUndo(s), false);
  });

  test("corners move, are added on an edge and removed, never below three", () => {
    let s = newShape("polygon", square(17.6, 52.5));
    assert.equal(s.open, false);
    assert.equal(s.parts[0]![0]!.length, 4, "the closing corner is not a corner of its own");
    s = moveCorner(s, [0, 0, 2], [17.603, 52.503]);
    assert.deepEqual(s.parts[0]![0]![2], [17.603, 52.503]);
    assert.deepEqual(s.selected, [0, 0, 2]);
    s = insertCorner(s, [0, 0, 3], [17.599, 52.501]);
    assert.equal(s.parts[0]![0]!.length, 5);
    assert.deepEqual(s.parts[0]![0]![4], [17.599, 52.501], "after the last corner: on the closing edge");
    s = select(s, [0, 0, 1]);
    s = removeCorner(s);
    s = select(s, [0, 0, 1]);
    s = removeCorner(s);
    assert.equal(s.parts[0]![0]!.length, 3);
    s = select(s, [0, 0, 0]);
    assert.equal(canRemove(s), false, "a closed outline keeps three corners");
    assert.deepEqual(removeCorner(s).parts, s.parts);
    const back = undo(undo(s));
    assert.equal(back.parts[0]![0]!.length, 5);
  });

  test("starting over and starting from another outline can be undone", () => {
    const s = newShape("polygon", square(17.6, 52.5));
    const empty = clear(s);
    assert.deepEqual([empty.parts, empty.open], [[[[]]], true]);
    assert.deepEqual(undo(empty).parts, s.parts);
    const other = replaceWith(s, square(17.7, 52.5));
    assert.equal(other.parts[0]![0]![0]![0], 17.7);
    assert.equal(undo(other).parts[0]![0]![0]![0], 17.6);
  });

  test("a line: one point is enough, corners are removed down to none", () => {
    let s = newShape("line");
    s = addCorner(s, [17.6, 52.5]);
    assert.deepEqual(toLine(s), [[17.6, 52.5]]);
    s = addCorner(s, [17.61, 52.5]);
    s = select(s, [0, 0, 0]);
    assert.equal(canRemove(s), true);
    assert.deepEqual(toLine(removeCorner(s)), [[17.61, 52.5]]);
    assert.equal(toGeometry(s), null, "a line has no area");
    assert.deepEqual(toLine(newShape("line", null, [[1, 2], [3, 4]])), [[1, 2], [3, 4]]);
  });

  test("a dropped corner snaps to a corner, else an edge, within a finger's width", () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    assert.deepEqual(snapPoint({ x: 96, y: 5 }, [ring], 10), { point: { x: 100, y: 0 }, snapped: "corner" });
    assert.deepEqual(snapPoint({ x: 50, y: 6 }, [ring], 10), { point: { x: 50, y: 0 }, snapped: "edge" });
    assert.deepEqual(snapPoint({ x: 50, y: 30 }, [ring], 10), { point: { x: 50, y: 30 }, snapped: null });
  });
});

/** Reads the files back out of a ZIP stored without compression, as any unzip tool would. */
function unzip(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, Uint8Array>();
  let at = 0;
  while (v.getUint32(at, true) === 0x04034b50) {
    const method = v.getUint16(at + 8, true);
    const size = v.getUint32(at + 18, true);
    const nameLength = v.getUint16(at + 26, true);
    const extra = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength + extra, at + 30 + nameLength + extra + size);
    files.set(name, method === 8 ? inflateRawSync(data) : data);
    at += 30 + nameLength + extra + size;
  }
  return files;
}

/** A minimal reader of polygon Shapefiles, written from the ESRI specification, independent of the writer. */
function readShp(shp: Uint8Array, shx: Uint8Array) {
  const v = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
  const x = new DataView(shx.buffer, shx.byteOffset, shx.byteLength);
  assert.equal(v.getInt32(0, false), 9994);
  assert.equal(v.getInt32(24, false) * 2, shp.length, "file length in 16-bit words");
  assert.equal(v.getInt32(28, true), 1000);
  assert.equal(v.getInt32(32, true), 5, "polygons");
  assert.equal(x.getInt32(24, false) * 2, shx.length);
  const out: number[][][][] = [];
  for (let i = 0; 100 + 8 * i < shx.length; i++) {
    const offset = x.getInt32(100 + 8 * i, false) * 2;
    assert.equal(v.getInt32(offset, false), i + 1, "record numbers from 1");
    const c = offset + 8;
    assert.equal(v.getInt32(c, true), 5);
    const parts = v.getInt32(c + 36, true);
    const points = v.getInt32(c + 40, true);
    const starts = Array.from({ length: parts }, (_, k) => v.getInt32(c + 44 + 4 * k, true));
    const all = Array.from({ length: points }, (_, k) => [v.getFloat64(c + 44 + 4 * parts + 16 * k, true), v.getFloat64(c + 44 + 4 * parts + 16 * k + 8, true)]);
    out.push(starts.map((s, k) => all.slice(s, starts[k + 1] ?? points)));
  }
  return out;
}

function readDbf(dbf: Uint8Array) {
  const v = new DataView(dbf.buffer, dbf.byteOffset, dbf.byteLength);
  const count = v.getUint32(4, true);
  const headerLength = v.getUint16(8, true);
  const recordLength = v.getUint16(10, true);
  const fields: { name: string; length: number }[] = [];
  for (let at = 32; dbf[at] !== 0x0d; at += 32) {
    fields.push({ name: new TextDecoder().decode(dbf.subarray(at, at + 11)).replace(/\0+$/, ""), length: dbf[at + 16]! });
  }
  assert.equal(headerLength, 32 + 32 * fields.length + 1);
  assert.equal(dbf[dbf.length - 1], 0x1a);
  return Array.from({ length: count }, (_, r) => {
    let at = headerLength + r * recordLength + 1;
    const row: Record<string, string> = {};
    for (const f of fields) {
      row[f.name] = new TextDecoder().decode(dbf.subarray(at, at + f.length)).trim();
      at += f.length;
    }
    return row;
  });
}

const signedArea = (ring: number[][]) => ring.slice(0, -1).reduce((s, p, i) => s + p[0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * p[1]!, 0);

describe("exporting field shapes", () => {
  const holed: AreaGeometry = { type: "Polygon", coordinates: [square(17.6, 52.5, 0.004).coordinates[0]!, [[17.601, 52.501], [17.601, 52.502], [17.602, 52.502], [17.602, 52.501], [17.601, 52.501]]] };
  const shapes: FieldShape[] = [
    { name: "Pole za lasem", type: "Grunt orny", areaHa: 6.18, treatableHa: 5.9, season: 2027, crop: "Pszenica ozima", cropCode: "winter_wheat", parcels: ["300303_2.0006.64", "300303_2.0006.69"], geometry: holed },
    {
      name: 'Łąka "przy strudze" & <rów>',
      type: "Łąka",
      areaHa: null,
      treatableHa: null,
      season: 2027,
      crop: null,
      cropCode: null,
      parcels: [],
      geometry: { type: "MultiPolygon", coordinates: [square(17.61, 52.5).coordinates, square(17.62, 52.5).coordinates] },
    },
  ];

  test("GeoJSON parses back with every attribute", () => {
    const back = JSON.parse(geoJson(shapes));
    assert.equal(back.type, "FeatureCollection");
    assert.deepEqual(back.features[0].properties, { name: "Pole za lasem", type: "Grunt orny", area_ha: 6.18, treat_ha: 5.9, season: 2027, crop: "Pszenica ozima", crop_code: "winter_wheat", parcels: "300303_2.0006.64, 300303_2.0006.69" });
    assert.deepEqual(back.features[1].geometry, shapes[1]!.geometry);
  });

  test("KML is well-formed XML with escaped names, one placemark per field, holes and several parts", () => {
    const text = kml(shapes, "Gospodarstwo – granice");
    assert.match(text, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.equal(text.match(/<Placemark>/g)!.length, 2);
    assert.ok(text.includes("<name>Łąka &quot;przy strudze&quot; &amp; &lt;rów&gt;</name>"));
    assert.equal(text.match(/<innerBoundaryIs>/g)!.length, 1);
    assert.equal(text.match(/<MultiGeometry>/g)!.length, 1);
    assert.ok(text.includes('<Data name="parcels"><value>300303_2.0006.64, 300303_2.0006.69</value></Data>'));
    // Every opened element is closed, in order.
    const stack: string[] = [];
    for (const [, close, name, selfClosing] of text.replace(/<\?xml[^>]*\?>/, "").matchAll(/<(\/?)([A-Za-z]+)[^>]*?(\/?)>/g)) {
      if (selfClosing) continue;
      if (close) assert.equal(stack.pop(), name);
      else stack.push(name!);
    }
    assert.deepEqual(stack, []);
    const coords = /<coordinates>([^<]*)<\/coordinates>/.exec(text)![1]!.split(" ").map((p) => p.split(",").map(Number));
    assert.deepEqual(coords, holed.coordinates[0], "longitude,latitude");
  });

  test("the Shapefile ZIP holds .shp, .shx, .dbf, .prj and .cpg that read back", () => {
    const files = unzip(zip(shapefile(shapes, "granice")));
    assert.deepEqual([...files.keys()], ["granice.shp", "granice.shx", "granice.dbf", "granice.prj", "granice.cpg"]);
    const polygons = readShp(files.get("granice.shp")!, files.get("granice.shx")!);
    assert.equal(polygons.length, 2);
    const [outer, hole] = polygons[0]!;
    assert.ok(signedArea(outer!) < 0, "outer ring clockwise");
    assert.ok(signedArea(hole!) > 0, "hole anticlockwise");
    assert.equal(polygons[1]!.length, 2, "two parts");
    for (const ring of polygons.flat()) assert.deepEqual(ring[0], ring[ring.length - 1], "closed rings");
    assert.deepEqual(new Set(outer!.map((p) => p.join())), new Set(holed.coordinates[0]!.map((p) => p.join())));

    const rows = readDbf(files.get("granice.dbf")!);
    assert.deepEqual(rows[0], { NAME: "Pole za lasem", TYPE: "Grunt orny", AREA_HA: "6.1800", TREAT_HA: "5.9000", SEASON: "2027", CROP: "Pszenica ozima", CROP_CODE: "winter_wheat", PARCELS: "300303_2.0006.64, 300303_2.0006.69" });
    assert.deepEqual([rows[1]!.NAME, rows[1]!.AREA_HA, rows[1]!.CROP], ['Łąka "przy strudze" & <rów>', "", ""], "UTF-8 text, empty numbers");
    assert.match(new TextDecoder().decode(files.get("granice.prj")), /^GEOGCS\["GCS_WGS_1984"/);
    assert.equal(new TextDecoder().decode(files.get("granice.cpg")), "UTF-8");
  });

  test("a long text is cut to the field's size without splitting a letter", () => {
    const long = { ...shapes[0]!, parcels: Array.from({ length: 40 }, (_, i) => `300303_2.0006.${i}ż`) };
    const rows = readDbf(unzip(zip(shapefile([long], "x"))).get("x.dbf")!);
    assert.ok(rows[0]!.PARCELS!.length > 200);
    assert.ok(!rows[0]!.PARCELS!.includes("\ufffd"), "no broken character");
  });
});

describe("past seasons keep their area on screen", () => {
  const en = translator("en");

  test("the rotation's hectares of a past season use the area the season kept", () => {
    const assets = [{ id: "f", kind: "field", name: "North", type: "arable" }] as AssetDto[];
    const land = [{ assetId: "f", areaHa: 4, pastAreas: [{ season: 2025, areaHa: 6 }] }] as FieldDto[];
    const crops = [2025, 2026].map((season) => ({ id: `c${season}`, fieldId: "f", season, crop: "oats", name: null, role: "main", areaHa: null, createdAt: "" })) as unknown as CropDto[];
    const rows = buildRows(assets, land, crops, "en");
    assert.deepEqual([rowArea(rows[0]!, 2025), rowArea(rows[0]!, 2026)], [6, 4]);
    assert.deepEqual([seasonAreas(rows, 2025, en)[0]!.areaHa, seasonAreas(rows, 2026, en)[0]!.areaHa], [6, 4]);
  });

  test("the field card says where its area comes from", () => {
    const field = { areaBasis: "boundary", boundarySource: "manual", pastAreas: [{ season: 2025, areaHa: 6 }] } as FieldCardDto["field"];
    assert.equal(cardAreaBasis(en, { season: 2025, field }), en("card.areaKept"));
    assert.equal(cardAreaBasis(en, { season: 2026, field }), "from the boundary drawn by hand");
    assert.equal(cardAreaBasis(en, { season: 2026, field: { ...field, boundarySource: "parcels" } }), en("fields.area.basis.boundary"));
  });
});
