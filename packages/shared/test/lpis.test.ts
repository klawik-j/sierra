import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { areaM2 } from "../src/features/fields/geometry";
import type { AreaGeometry } from "../src/features/fields/types";
import { cropFromArimr, lpisFieldName } from "../src/features/lpis/crops";
import { decodeGml, GmlError, parseAidGml, yearFromFileName } from "../src/features/lpis/gml";
import { isLpisMatch, lpisChanges, lpisOverlaps, suggestedField } from "../src/features/lpis/matching";
import { fromPuwg1992, toPuwg1992 } from "../src/features/lpis/projection";
import { lpisDecisionInput, lpisImportInput } from "../src/features/lpis/schemas";
import { parseXml, XmlError } from "../src/features/lpis/xml";
import { issues, parsed } from "./helpers";

const fixture = (name: string) => decodeGml(readFileSync(new URL(`./lpis-fixtures/${name}`, import.meta.url)));

const MX = 1 / 67_800;
const MY = 1 / 111_260;
const rect = (west: number, south: number, w: number, h: number): AreaGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [west + w * MX, south],
      [west + w * MX, south + h * MY],
      [west, south + h * MY],
      [west, south],
    ],
  ],
});

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof GmlError || err instanceof XmlError) return err.code;
    throw err;
  }
  return null;
};

describe("the national grid PUWG 1992 (EPSG:2180)", () => {
  test("the central meridian: easting 500 000 m, northing the meridian arc on GRS80 times 0.9993 less 5 300 000 m", () => {
    // The meridian arc by numerical integration of the meridian's radius of curvature: independent of the series used.
    const a = 6378137;
    const f = 1 / 298.257222101;
    const e2 = f * (2 - f);
    const arc = (lat: number) => {
      const steps = 20000;
      const h = ((lat * Math.PI) / 180) / steps;
      let sum = 0;
      for (let k = 0; k <= steps; k++) {
        const phi = k * h;
        const w = k === 0 || k === steps ? 1 : k % 2 ? 4 : 2;
        sum += w * ((a * (1 - e2)) / (1 - e2 * Math.sin(phi) ** 2) ** 1.5);
      }
      return (sum * h) / 3;
    };
    for (const lat of [49, 50.5, 52, 54.8]) {
      const got = toPuwg1992(19, lat);
      assert.ok(Math.abs(got.y - 500000) < 1e-6);
      assert.ok(Math.abs(got.x - (0.9993 * arc(lat) - 5300000)) < 0.001, `${lat}: ${got.x}`);
    }
  });

  test("points across Poland, to the millimetre (two independent implementations agree: Krüger's series and proj4)", () => {
    const points: [number, number, number, number][] = [
      [52, 19, 459309.209, 500000.0],
      [52.25, 21, 488991.044, 636487.031],
      [50, 20, 237447.417, 571644.939],
      [54, 15, 689131.392, 237946.302],
      [49.5, 23, 189085.468, 789506.706],
    ];
    for (const [lat, lon, x, y] of points) {
      const got = toPuwg1992(lon, lat);
      assert.ok(Math.abs(got.x - x) < 0.001 && Math.abs(got.y - y) < 0.001, `${lat} ${lon}: ${got.x} ${got.y}`);
      const [lon2, lat2] = fromPuwg1992(x, y);
      assert.ok(Math.abs(lon2 - lon) < 2e-8 && Math.abs(lat2 - lat) < 2e-8, `${lon2} ${lat2}`);
    }
  });

  test("a parcel of ARiMR's own public service lands where the service puts it in degrees", () => {
    // geoportal-w2.arimr.gov.pl, gsa_public:uprawy_rolne_2026: N 549870.171, E 273819.0959; lon 15.6462, lat 52.767.
    const [lon, lat] = fromPuwg1992(549870.171, 273819.0959);
    assert.ok(Math.abs(lon - 15.6462) < 0.0001 && Math.abs(lat - 52.767) < 0.001, `${lon} ${lat}`);
  });

  test("there and back again changes nothing", () => {
    for (let lon = 14.2; lon < 24.2; lon += 0.7)
      for (let lat = 49.1; lat < 54.9; lat += 0.6) {
        const { x, y } = toPuwg1992(lon, lat);
        const [lon2, lat2] = fromPuwg1992(x, y);
        assert.ok(Math.abs(lon2 - lon) < 1e-10 && Math.abs(lat2 - lat) < 1e-10);
      }
  });
});

describe("reading XML", () => {
  test("elements by local name, attributes, text, CDATA, entities and character references", () => {
    const root = parseXml(`\uFEFF<?xml version="1.0"?><!-- c --><a:root xmlns:a="x" a:id="1" b='2'><a:k>x &amp; y &#261;&#x105;</a:k><![CDATA[<raw>]]><e/></a:root>`);
    assert.deepEqual([root.name, root.attrs, root.text], ["root", { id: "1", b: "2" }, "<raw>"]);
    assert.deepEqual(
      root.children.map((c) => [c.name, c.text]),
      [
        ["k", "x & y ąą"],
        ["e", ""],
      ],
    );
  });

  test("anything not well-formed is refused, and a document type always", () => {
    for (const bad of ["", "<a>", "<a></b>", "<a b=1/>", "<a>&nope;</a>", "<a/><b/>", "text<a/>", "<a><!-- </a>", "<a b='<'/>", "<a & b/>"]) assert.equal(code(() => parseXml(bad)), "gml_not_xml", bad);
    assert.equal(code(() => parseXml(`<!DOCTYPE a [<!ENTITY e "x">]><a>&e;</a>`)), "gml_doctype");
    assert.equal(code(() => parseXml(`${"<a>".repeat(300)}${"</a>".repeat(300)}`)), "gml_too_complex");
  });
});

describe("the eWniosekPlus GML", () => {
  test("the export: designations, crops, areas, payments, eco-schemes, the farm number and the outlines with their holes", () => {
    const got = parseAidGml(fixture("ewniosekplus-uprawy.gml"));
    assert.deepEqual([got.crs, got.farmNumber, got.warnings], ["EPSG:2180", "062345678", []]);
    assert.deepEqual(
      got.parcels.map((p) => [p.designation, p.cropName, p.cropCode, p.declaredAreaHa, p.payments, p.ecoSchemes, p.geometry?.type]),
      [
        ["A", "pszenica zwyczajna ozima", null, 5.47, ["PWD_2327", "UPP_2327"], ["E_ZSU"], "Polygon"],
        ["B", "rzepak ozimy", null, 4.5, ["PWD_2327"], [], "MultiPolygon"],
        ["C", "kukurydza na ziarno", null, 1.5, ["PWD_2327"], [], "Polygon"],
      ],
    );
    const a = got.parcels[0]!;
    assert.equal(a.geometry!.coordinates.length, 2, "outline and the hole");
    // The fixture was written from a rectangle with its south-west corner 5 m east and north of 17.6° E, 52.53° N.
    const corner = (a.geometry!.coordinates[0] as number[][]).reduce((best, p) => (p[0]! + p[1]! < best[0]! + best[1]! ? p : best));
    assert.ok(Math.abs(corner[0]! - (17.6 + 5 * MX)) < 1e-8 && Math.abs(corner[1]! - (52.53 + 5 * MY)) < 1e-8, String(corner));
    assert.ok(Math.abs(a.areaHa! - (290 * 190 - 20 * 20) / 1e4) < 0.01, `${a.areaHa}`);
  });

  test("other writers: prefixes, attributes in another order, windows-1250, northing first under a URN, codes and m²", () => {
    const got = parseAidGml(fixture("inny-program-urn.gml"));
    assert.deepEqual(
      got.parcels.map((p) => [p.designation, p.cropName, p.cropCode, p.declaredAreaHa, p.geometry?.type]),
      [
        ["A", "Pszenżyto ozime", null, 5.47, "Polygon"],
        ["B", "rzepak ozimy & jary", "RZO", 4.5, "MultiPolygon"],
      ],
    );
    const same = parseAidGml(fixture("ewniosekplus-uprawy.gml")).parcels[0]!.geometry!;
    const dx = (got.parcels[0]!.geometry!.coordinates[0] as number[][])[0]![0]! - (same.coordinates[0] as number[][])[0]![0]!;
    assert.ok(Math.abs(dx) < 1e-6, "the same land, written the other way round");
  });

  test("the public GSA layer: degrees latitude first in GML 2 coordinates, area with its unit, no designation", () => {
    const got = parseAidGml(fixture("gsa-wfs-4326.gml"));
    assert.deepEqual([got.crs, got.warnings], ["EPSG:4326", ["designations_missing"]]);
    assert.deepEqual(got.parcels.map((p) => [p.designation, p.cropName, p.declaredAreaHa]), [["A", "kukurydza na ziarno", 1.5]]);
    const [lon, lat] = (got.parcels[0]!.geometry!.coordinates[0] as number[][])[0]!;
    assert.ok(lon! > 17 && lon! < 18 && lat! > 52 && lat! < 53);
  });

  test("tolerant of what a file leaves out or repeats", () => {
    const one = (inner: string, srs = "EPSG:2180") =>
      `<elements xmlns="http://www.opengis.net/gml/3.2"><featureMembers>${inner.replace(/SRS/g, srs)}</featureMembers></elements>`;
    const square = (e: number, n: number) => `<Polygon srsName="SRS"><exterior><LinearRing><posList>${e} ${n} ${e + 100} ${n} ${e + 100} ${n + 100} ${e} ${n + 100} ${e} ${n}</posList></LinearRing></exterior></Polygon>`;
    const doc = one(
      [
        `<uprawa><geometry>${square(405000, 519000)}</geometry><oznaczenie_uprawy>A</oznaczenie_uprawy><powierzchnia>1</powierzchnia></uprawa>`,
        `<uprawa><geometry>${square(405200, 519000)}</geometry><oznaczenie_uprawy>A</oznaczenie_uprawy><powierzchnia>10000</powierzchnia></uprawa>`,
        `<uprawa><geometry>${square(405400, 519000)}</geometry><powierzchnia>1,00 ha</powierzchnia></uprawa>`,
        `<uprawa><oznaczenie_uprawy>Z</oznaczenie_uprawy><roslina_uprawna>ugór</roslina_uprawna></uprawa>`,
      ].join(""),
    );
    const got = parseAidGml(doc);
    assert.deepEqual(got.warnings, ["designations_missing", "designations_duplicate", "geometry_missing", "areas_missing"]);
    assert.deepEqual(
      got.parcels.map((p) => [p.designation, p.declaredAreaHa, !!p.geometry]),
      [
        ["A", 1, true],
        ["A (2)", 1, true],
        ["B", 1, true],
        ["Z", null, false],
      ],
      "a bare 10000 on a 1 ha outline is square metres",
    );
    // GML 3.1 gml:pos per corner and srsDimension 3; GML 2 outerBoundaryIs with gml:coordinates and a MultiPolygon.
    const pos = one(`<uprawa><oznaczenie>K</oznaczenie><g><Polygon srsName="SRS" srsDimension="3"><exterior><LinearRing>${[
      [405000, 519000],
      [405100, 519000],
      [405100, 519100],
      [405000, 519000],
    ]
      .map(([e, n]) => `<pos>${e} ${n} 101.5</pos>`)
      .join("")}</LinearRing></exterior></Polygon></g></uprawa>`);
    assert.equal(parseAidGml(pos).parcels[0]!.geometry!.coordinates[0]!.length, 4);
    const gml2 = one(
      `<featureMember><dzialka><nr>1</nr><MultiPolygon srsName="SRS"><polygonMember><Polygon><outerBoundaryIs><LinearRing><coordinates>405000,519000 405100,519000 405100,519100 405000,519000</coordinates></LinearRing></outerBoundaryIs></Polygon></polygonMember><polygonMember><Polygon><outerBoundaryIs><LinearRing><coordinates decimal="," cs=";" ts=" ">405200,5;519000 405300,5;519000 405300,5;519100 405200,5;519000</coordinates></LinearRing></outerBoundaryIs></Polygon></polygonMember></MultiPolygon></dzialka></featureMember>`,
    );
    assert.equal(parseAidGml(gml2).parcels[0]!.geometry!.type, "MultiPolygon");
  });

  test("the axis order: by the srsName, swapped when only the other order lies in Poland, or swapped on request", () => {
    const square = (a: number, b: number, srs: string) =>
      `<elements><featureMembers><uprawa><oznaczenie_uprawy>A</oznaczenie_uprawy><powierzchnia>1</powierzchnia><Polygon srsName="${srs}"><exterior><LinearRing><posList>${a} ${b} ${a + 100} ${b} ${a + 100} ${b + 100} ${a} ${b + 100} ${a} ${b}</posList></LinearRing></exterior></Polygon></uprawa></featureMembers></elements>`;
    const at = (text: string, opts?: { swapAxes?: boolean }): [string[], number[]] => {
      const p = parseAidGml(text, opts);
      return [p.warnings, (p.parcels[0]!.geometry!.coordinates[0] as number[][])[0]!.map((v) => Math.round(v * 100) / 100)];
    };
    // 210000 m east is near the western border, and as a northing near the southern one; 700000 the other way round.
    const [warnEN, en] = at(square(210000, 700000, "EPSG:2180"));
    assert.deepEqual(warnEN, []);
    assert.ok(en![0]! < 15.5 && en![1]! > 53.5, `${en}`);
    assert.deepEqual(at(square(700000, 210000, "urn:ogc:def:crs:EPSG::2180"))[1], en);
    assert.deepEqual(at(square(700000, 210000, "http://www.opengis.net/def/crs/EPSG/0/2180"))[1], en);
    // Easting first under a name that says northing first: 800000 m north is beyond the Baltic coast.
    const [warn] = at(square(800000, 300000, "urn:ogc:def:crs:EPSG::2180"));
    assert.deepEqual(warn, ["axes_swapped"]);
    assert.deepEqual(at(square(210000, 700000, "EPSG:2180"), { swapAxes: true })[0], ["axes_swapped"]);
    assert.equal(code(() => parseAidGml(square(5000000, 5000000, "EPSG:2180"))), "gml_outside_poland");
    assert.equal(code(() => parseAidGml(square(210000, 700000, "EPSG:2177"))), "gml_unsupported_crs");
  });

  test("not the application: no parcels, the reference parcels' export, too many parcels", () => {
    assert.equal(code(() => parseAidGml("<elements><featureMembers/></elements>")), "gml_no_parcels");
    assert.equal(code(() => parseAidGml("<elements><featureMembers><dzialkaReferencyjna fid='1'><powierzchnia>1</powierzchnia></dzialkaReferencyjna></featureMembers></elements>")), "gml_reference_parcels");
    const many = `<elements><featureMembers>${"<uprawa><oznaczenie_uprawy>A</oznaczenie_uprawy></uprawa>".repeat(1001)}</featureMembers></elements>`;
    assert.equal(code(() => parseAidGml(many)), "gml_too_many_parcels");
  });

  test("the encoding the declaration names, a byte order mark, and the year in the file name", () => {
    const text = `<?xml version="1.0" encoding="ISO-8859-2"?><a>\u00b1</a>`;
    assert.equal(parseXml(decodeGml(Buffer.from(text, "latin1"))).text, "ą");
    assert.equal(parseXml(decodeGml(Buffer.from(`\uFEFF<a>ż</a>`))).text, "ż");
    assert.equal(parseXml(decodeGml(Buffer.from(`<?xml version="1.0" encoding="x-unknown"?><a>ż</a>`))).text, "ż");
    assert.equal(yearFromFileName("062345678-PLA-26-0002_uprawy_2026-02-26godz06-54-33.gml"), 2026);
    assert.equal(yearFromFileName("uprawy_2025-05-01godz10-00-00.gml"), 2025);
    assert.equal(yearFromFileName("moje.gml"), null);
  });
});

describe("crops in ARiMR's words", () => {
  test("the plant and its form, where the words tell them", () => {
    const cases: [string, string | null][] = [
      ["pszenica zwyczajna ozima", "winter_wheat"],
      ["Pszenica jara", "spring_wheat"],
      ["pszenica", null],
      ["pszenżyto ozime", "winter_triticale"],
      ["PSZENŻYTO JARE", "spring_triticale"],
      ["jęczmień ozimy", "winter_barley"],
      ["jęczmień jary", "spring_barley"],
      ["żyto ozime", "winter_rye"],
      ["żyto", "winter_rye"],
      ["owies zwyczajny", "oats"],
      ["mieszanka zbożowa jara", "cereal_mix"],
      ["rzepak ozimy", "winter_rapeseed"],
      ["kukurydza na ziarno", "grain_maize"],
      ["kukurydza na kiszonkę", "silage_maize"],
      ["kukurydza", null],
      ["burak cukrowy", "sugar_beet"],
      ["ziemniak", "potatoes"],
      ["groch siewny", "peas"],
      ["bobik", "faba_bean"],
      ["łubin wąskolistny", "lupin"],
      ["soja", "soybean"],
      ["słonecznik", "sunflower"],
      ["gryka", "buckwheat"],
      ["koniczyna czerwona", "clover"],
      ["lucerna siewna", "alfalfa"],
      ["TUZ", "grass"],
      ["trawy na gruntach ornych", "grass"],
      ["łąka trwała", "grass"],
      ["ugór", "fallow"],
      ["międzyplon ścierniskowy", "catch_crop"],
      ["Sad", null],
      ["Uprawa mieszana_", null],
      ["", null],
    ];
    for (const [name, crop] of cases) assert.equal(cropFromArimr(name), crop, name);
    assert.equal(cropFromArimr(null), null);
  });

  test("a new field's name", () => {
    assert.equal(lpisFieldName("A", "pszenica ozima"), "A – pszenica ozima");
    assert.equal(lpisFieldName("B", null), "B");
  });
});

describe("matching parcels to fields", () => {
  const field = rect(17.6, 52.53, 300, 200);
  test("by the share of either area, the field sharing most land first", () => {
    const inside = rect(17.6 + 5 * MX, 52.53 + 5 * MY, 290, 190);
    const fields = [
      { id: "f", boundary: field },
      { id: "far", boundary: rect(17.7, 52.6, 100, 100) },
      { id: "none", boundary: null },
      { id: "edge", boundary: rect(17.6 + 250 * MX, 52.53, 200, 200) },
    ];
    const got = lpisOverlaps(inside, fields);
    assert.deepEqual(
      got.map((o) => o.fieldId),
      ["f", "edge"],
    );
    assert.ok(got[0]!.shareOfParcel > 0.999 && Math.abs(got[0]!.shareOfField - (290 * 190) / (300 * 200)) < 0.005);
    assert.equal(suggestedField(got), "f");
    // A parcel half on the field and half off is the same land only when it is most of the field.
    const half = rect(17.6 + 150 * MX, 52.53, 300, 200);
    assert.equal(suggestedField(lpisOverlaps(half, [{ id: "f", boundary: field }])), null);
    const big = rect(17.6 - 30 * MX, 52.53 - 20 * MY, 360, 240);
    assert.equal(suggestedField(lpisOverlaps(big, [{ id: "f", boundary: field }])), "f", "the whole field lies in it");
    assert.equal(isLpisMatch({ shareOfParcel: 0.79, shareOfField: 0.8 }), true);
    assert.equal(isLpisMatch({ shareOfParcel: 0.79, shareOfField: 0.5 }), false);
    assert.deepEqual(lpisOverlaps(rect(17.6 + 300 * MX, 52.53, 100, 100), [{ id: "f", boundary: field }]), [], "touching is not sharing");
  });

  test("what changed: the crop, the declared area, the outline", () => {
    const base = { cropName: "rzepak ozimy", cropCode: null, declaredAreaHa: 4.5, geometry: field };
    assert.deepEqual(lpisChanges(base, { ...base, cropName: "Rzepak ozimy " }), []);
    assert.deepEqual(lpisChanges(base, { ...base, cropName: "pszenica" }), ["crop"]);
    assert.deepEqual(lpisChanges(base, { ...base, declaredAreaHa: 4.4 }), ["area"]);
    assert.deepEqual(lpisChanges(base, { ...base, geometry: rect(17.6, 52.53, 300, 199.9) }), [], "10 cm is the same outline");
    assert.deepEqual(lpisChanges(base, { ...base, geometry: rect(17.6, 52.53, 280, 200) }), ["shape"]);
    assert.deepEqual(lpisChanges(base, { ...base, geometry: null }), ["shape"]);
    assert.ok(areaM2(field) > 0);
  });
});

describe("import decisions", () => {
  test("a field to link to, a name and a crop of the list", () => {
    assert.deepEqual(parsed(lpisDecisionInput, { designation: " A ", action: "create" }), { designation: "A", action: "create", fieldId: null, name: null, crop: null, setCrop: false });
    assert.deepEqual(issues(lpisDecisionInput, { designation: "A", action: "field" }), ["fieldId:custom"]);
    assert.deepEqual(issues(lpisDecisionInput, { designation: "", action: "move", crop: "rice" }), ["designation:too_small", "action:invalid_value", "crop:invalid_value"]);
    assert.deepEqual(issues(lpisImportInput, { season: 1989, decisions: [] }), ["season:too_small"]);
    assert.deepEqual(issues(lpisImportInput, { season: 2026, decisions: Array(1001).fill({ designation: "A", action: "skip" }) }), ["decisions:too_big"]);
  });
});
