import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";
import { after, before, describe, test } from "node:test";
import proj4 from "proj4";
import { fromPuwg1992, toPuwg1992, type LpisPreviewDto } from "@sierra/shared";
import { rect } from "./fields-shapes.js";
import { multipart, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client;
let a: string;

const FIXTURES = new URL("../../../packages/shared/test/lpis-fixtures/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));
const send = (data: Buffer, name = "uprawy.gml", type = "application/gml+xml", fields: Record<string, string> = { season: "2026" }) => {
  const { payload, headers } = multipart(fields, { name, type, data });
  return owner.call("POST", `${a}/lpis/preview`, payload, headers);
};
const error = async (data: Buffer, name?: string) => {
  const res = await send(data, name);
  return [res.status, res.body.error];
};

/** A ZIP of the files given, deflated (or stored, or with a size it lies about). */
function zip(files: { name: string; data: Buffer; store?: boolean; claimSize?: number }[]) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const packed = f.store ? f.data : deflateRawSync(f.data);
    const name = Buffer.from(f.name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x800, 6);
    head.writeUInt16LE(f.store ? 0 : 8, 8);
    head.writeUInt32LE(crc32(f.data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(f.claimSize ?? f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x800, 8);
    dir.writeUInt16LE(f.store ? 0 : 8, 10);
    dir.writeUInt32LE(crc32(f.data), 16);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(f.claimSize ?? f.data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(head, name, packed);
    central.push(dir, name);
    offset += 30 + name.length + packed.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

before(async () => {
  await startApp();
  const farms = await twoFarms();
  owner = farms.ownerA;
  a = `/api/o/${farms.orgA}`;
});

after(async () => {
  await stopApp();
});

describe("the uploaded file", () => {
  const gml = fixture("ewniosekplus-uprawy.gml");

  test("only .gml, .xml or .zip, and at most 25 MB", async () => {
    assert.deepEqual(await error(gml, "uprawy.txt"), [415, "lpis_file_type"]);
    assert.deepEqual(await error(gml, "uprawy.shp"), [415, "lpis_file_type"]);
    assert.equal((await send(gml, "UPRAWY.XML")).status, 200);
    assert.deepEqual(await error(Buffer.alloc(26 * 1024 * 1024, 0x20), "duzy.gml"), [413, "too_large"]);
    const boundary = "----sierra-test";
    const onlySeason = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="season"\r\n\r\n2026\r\n--${boundary}--\r\n`);
    const noFile = await owner.call("POST", `${a}/lpis/preview`, onlySeason, { "content-type": `multipart/form-data; boundary=${boundary}` });
    assert.deepEqual([noFile.status, noFile.body.error], [400, "validation"]);
  });

  test("the season is required and must be a harvest year", async () => {
    for (const season of ["", "abc", "1800"]) {
      const res = await send(gml, "uprawy.gml", "application/gml+xml", { season });
      assert.deepEqual([res.status, res.body.error], [400, "validation"], season);
    }
  });

  test("malformed XML and files that are not the application are refused with a reason", async () => {
    const cases: [string, string][] = [
      ["<elements><featureMembers><uprawa></featureMembers></elements>", "gml_not_xml"],
      ["not xml at all", "gml_not_xml"],
      ["<a>&unknown;</a>", "gml_not_xml"],
      ["<elements xmlns='http://www.opengis.net/gml/3.2'><featureMembers/></elements>", "gml_no_parcels"],
      [String(fixture("ewniosekplus-uprawy.gml")).replace(/EPSG:2180/g, "EPSG:3857"), "gml_unsupported_crs"],
      [String(fixture("ewniosekplus-uprawy.gml")).replace(/<uprawa /g, "<dzialkaReferencyjna ").replace(/<\/uprawa>/g, "</dzialkaReferencyjna>"), "gml_reference_parcels"],
      [String(fixture("gsa-wfs-4326.gml")).replace(/52\.53/g, "48.13"), "gml_outside_poland"],
    ];
    for (const [text, code] of cases) assert.deepEqual(await error(Buffer.from(text)), [400, code], code);
  });

  test("a document type is refused before anything in it is read: no external entity (XXE), no entity expansion", async () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE elements [<!ENTITY x SYSTEM "file:///etc/passwd">]><elements><featureMembers><uprawa><oznaczenie_uprawy>&x;</oznaczenie_uprawy></uprawa></featureMembers></elements>`;
    const res = await send(Buffer.from(xxe));
    assert.deepEqual([res.status, res.body.error], [400, "gml_doctype"]);
    assert.doesNotMatch(JSON.stringify(res.body), /root:/);
    const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">]><lolz>&lol3;</lolz>`;
    assert.deepEqual(await error(Buffer.from(laughs)), [400, "gml_doctype"]);
    const remote = `<!DOCTYPE elements SYSTEM "http://127.0.0.1:1/evil.dtd"><elements/>`;
    assert.deepEqual(await error(Buffer.from(remote)), [400, "gml_doctype"]);
  });

  test("a ZIP holding the GML is read; one without a GML, a broken one or one that would unpack too large is refused", async () => {
    const packed = zip([{ name: "readme.txt", data: Buffer.from("x") }, { name: "eksport/062345678_uprawy_2026-04-12.gml", data: gml }]);
    const res = await send(packed, "wniosek.zip", "application/zip");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((res.body as LpisPreviewDto).fileName, "062345678_uprawy_2026-04-12.gml");
    assert.equal((res.body as LpisPreviewDto).parcels.length, 3);
    assert.equal((await send(zip([{ name: "a.gml", data: gml, store: true }]), "a.zip")).status, 200, "stored, not deflated");
    assert.deepEqual(await error(zip([{ name: "readme.txt", data: Buffer.from("x") }]), "a.zip"), [400, "lpis_zip_no_gml"]);
    assert.deepEqual(await error(Buffer.from("PK\u0003\u0004 but nothing else"), "a.zip"), [400, "lpis_bad_zip"]);
    assert.deepEqual(await error(Buffer.from("plain text"), "a.zip"), [400, "lpis_bad_zip"]);
    // 70 MB of spaces deflate to about 70 kB.
    assert.deepEqual(await error(zip([{ name: "bomb.gml", data: Buffer.alloc(70 * 1024 * 1024, 0x20) }]), "bomb.zip"), [413, "too_large"]);
    // An archive that says its file is small but unpacks larger is stopped at the limit, too.
    assert.deepEqual(await error(zip([{ name: "liar.gml", data: Buffer.alloc(70 * 1024 * 1024, 0x20), claimSize: 1000 }]), "liar.zip"), [400, "lpis_bad_zip"]);
  });

  test("other writers' files: prefixes, windows-1250, northing first, GML 2 coordinates in degrees", async () => {
    const urn = (await send(fixture("inny-program-urn.gml"))).body as LpisPreviewDto;
    assert.deepEqual(
      urn.parcels.map((p) => [p.designation, p.cropName, p.cropCode, p.crop, p.declaredAreaHa, p.geometry?.type]),
      [
        ["A", "Pszenżyto ozime", null, "winter_triticale", 5.47, "Polygon"],
        ["B", "rzepak ozimy & jary", "RZO", null, 4.5, "MultiPolygon"],
      ],
    );
    const gsa = (await send(fixture("gsa-wfs-4326.gml"))).body as LpisPreviewDto;
    assert.deepEqual([gsa.crs, gsa.warnings, gsa.parcels.map((p) => [p.designation, p.cropName, p.declaredAreaHa])], ["EPSG:4326", ["designations_missing"], [["A", "kukurydza na ziarno", 1.5]]]);
  });

  test("positions written northing first under a name that says easting first are read the way that matches the farm's fields", async () => {
    const field = (await owner.ok("POST", `${a}/assets`, { kind: "field", name: "Przy drodze", type: "arable", details: {} })).id;
    await owner.ok("PUT", `${a}/fields/${field}/boundary`, { boundary: rect(17.6, 52.53, 300, 200) });
    const swapped = String(gml).replace(/<posList srsDimension="2">([^<]+)<\/posList>/g, (_, list: string) => {
      const n = list.trim().split(/\s+/);
      const out: string[] = [];
      for (let k = 0; k < n.length; k += 2) out.push(n[k + 1]!, n[k]!);
      return `<posList srsDimension="2">${out.join(" ")}</posList>`;
    });
    const got = (await send(Buffer.from(swapped))).body as LpisPreviewDto;
    assert.deepEqual(got.warnings, ["axes_swapped"]);
    assert.deepEqual(got.parcels[0]!.suggested, { action: "field", fieldId: field });
    const plain = (await send(gml)).body as LpisPreviewDto;
    assert.deepEqual(got.parcels[0]!.geometry, plain.parcels[0]!.geometry);
  });
});

describe("the national grid (EPSG:2180)", () => {
  test("agrees with proj4 to well under a millimetre across Poland, both ways", () => {
    const toGrid = proj4("EPSG:4326", "+proj=tmerc +lat_0=0 +lon_0=19 +k=0.9993 +x_0=500000 +y_0=-5300000 +ellps=GRS80 +units=m +no_defs");
    let worst = 0;
    for (let i = 0; i <= 40; i++)
      for (let j = 0; j <= 40; j++) {
        const lon = 14.1 + (10 * i) / 40;
        const lat = 49 + (5.8 * j) / 40;
        const [e, n] = toGrid.forward([lon, lat]);
        const ours = toPuwg1992(lon, lat);
        worst = Math.max(worst, Math.hypot(ours.x - n!, ours.y - e!));
        const [lon2, lat2] = fromPuwg1992(n!, e!);
        worst = Math.max(worst, Math.hypot((lon2 - lon) * 70_000, (lat2 - lat) * 111_000));
      }
    assert.ok(worst < 1e-4, `worst ${worst} m`);
  });
});
