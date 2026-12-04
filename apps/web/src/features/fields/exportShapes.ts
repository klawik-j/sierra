import { orientRing, polygonsOf, type AreaGeometry } from "@sierra/shared";

/*
 * Field shapes as files other software opens: GeoJSON (RFC 7946), KML 2.2 (Google Earth, eWniosekPlus viewers,
 * phones) and an ESRI Shapefile (ZIP of .shp, .shx, .dbf, .prj and .cpg; GIS programs and tractor terminals). All in
 * WGS84 longitude and latitude, with the field's name, area, crop of a season and cadastral parcels. Built in the
 * browser from data the app already has, so the server does no file work.
 */

export interface FieldShape {
  name: string;
  /** The asset type: arable, meadow, ... */
  type: string;
  /** Hectares to calculate with. */
  areaHa: number | null;
  /** Hectares treated: without the excluded areas. */
  treatableHa: number | null;
  season: number;
  /** Names of the season's main crops, joined. */
  crop: string | null;
  /** Sierra's codes of those crops, e.g. `winter_wheat`. */
  cropCode: string | null;
  /** Cadastral parcel identifiers (TERYT based). */
  parcels: string[];
  geometry: AreaGeometry;
}

const round = (n: number | null, digits: number) => (n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits);

/** The same attributes in every format, under the same names (the Shapefile limits a name to 10 characters). */
const attributes = (f: FieldShape) => ({
  name: f.name,
  type: f.type,
  area_ha: round(f.areaHa, 4),
  treat_ha: round(f.treatableHa, 4),
  season: f.season,
  crop: f.crop,
  crop_code: f.cropCode,
  parcels: f.parcels.join(", "),
});

export function geoJson(shapes: readonly FieldShape[]): string {
  return JSON.stringify(
    {
      type: "FeatureCollection",
      features: shapes.map((f) => ({ type: "Feature", properties: attributes(f), geometry: f.geometry })),
    },
    null,
    1,
  );
}

const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function kmlPolygon(rings: number[][][]) {
  const ring = (r: number[][]) => `<LinearRing><coordinates>${r.map((p) => `${p[0]},${p[1]}`).join(" ")}</coordinates></LinearRing>`;
  const [outer, ...holes] = rings;
  return `<Polygon><outerBoundaryIs>${ring(outer!)}</outerBoundaryIs>${holes.map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join("")}</Polygon>`;
}

export function kml(shapes: readonly FieldShape[], title: string): string {
  const placemarks = shapes.map((f) => {
    const polygons = polygonsOf(f.geometry).map(kmlPolygon);
    // The name is the placemark's own; repeated as data it would clash with it in GIS software.
    const data = Object.entries(attributes(f))
      .filter(([k, v]) => k !== "name" && v !== null && v !== "")
      .map(([k, v]) => `<Data name="${k}"><value>${xml(String(v))}</value></Data>`)
      .join("");
    const geometry = polygons.length === 1 ? polygons[0] : `<MultiGeometry>${polygons.join("")}</MultiGeometry>`;
    return `<Placemark><name>${xml(f.name)}</name><styleUrl>#field</styleUrl><ExtendedData>${data}</ExtendedData>${geometry}</Placemark>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
    `<name>${xml(title)}</name>`,
    '<Style id="field"><LineStyle><color>ff4dd8ff</color><width>2</width></LineStyle><PolyStyle><color>404dd8ff</color></PolyStyle></Style>',
    ...placemarks,
    "</Document></kml>",
  ].join("\n");
}

/** WGS84 as ESRI software writes it in a .prj file. */
const PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

interface DbfField {
  name: string;
  kind: "C" | "N";
  length: number;
  decimals: number;
  value: (f: FieldShape) => string | number | null;
}

const DBF_FIELDS: DbfField[] = [
  { name: "NAME", kind: "C", length: 120, decimals: 0, value: (f) => f.name },
  { name: "TYPE", kind: "C", length: 20, decimals: 0, value: (f) => f.type },
  { name: "AREA_HA", kind: "N", length: 13, decimals: 4, value: (f) => round(f.areaHa, 4) },
  { name: "TREAT_HA", kind: "N", length: 13, decimals: 4, value: (f) => round(f.treatableHa, 4) },
  { name: "SEASON", kind: "N", length: 4, decimals: 0, value: (f) => f.season },
  { name: "CROP", kind: "C", length: 120, decimals: 0, value: (f) => f.crop },
  { name: "CROP_CODE", kind: "C", length: 60, decimals: 0, value: (f) => f.cropCode },
  { name: "PARCELS", kind: "C", length: 254, decimals: 0, value: (f) => f.parcels.join(", ") },
];

/** UTF-8 bytes of `s`, cut to `max` bytes without splitting a character. */
function utf8(s: string, max: number) {
  const enc = new TextEncoder();
  let bytes = enc.encode(s);
  if (bytes.length <= max) return bytes;
  let cut = s;
  while (bytes.length > max) {
    cut = cut.slice(0, -1);
    bytes = enc.encode(cut);
  }
  return bytes;
}

function dbf(shapes: readonly FieldShape[]): Uint8Array {
  const recordLength = 1 + DBF_FIELDS.reduce((n, f) => n + f.length, 0);
  const headerLength = 32 + 32 * DBF_FIELDS.length + 1;
  const out = new Uint8Array(headerLength + recordLength * shapes.length + 1);
  const v = new DataView(out.buffer);
  const now = new Date();
  out[0] = 0x03;
  out[1] = now.getFullYear() - 1900;
  out[2] = now.getMonth() + 1;
  out[3] = now.getDate();
  v.setUint32(4, shapes.length, true);
  v.setUint16(8, headerLength, true);
  v.setUint16(10, recordLength, true);
  DBF_FIELDS.forEach((f, i) => {
    const at = 32 + 32 * i;
    out.set(new TextEncoder().encode(f.name), at);
    out[at + 11] = f.kind.charCodeAt(0);
    out[at + 16] = f.length;
    out[at + 17] = f.decimals;
  });
  out[headerLength - 1] = 0x0d;
  shapes.forEach((shape, r) => {
    let at = headerLength + r * recordLength;
    out[at++] = 0x20;
    for (const f of DBF_FIELDS) {
      out.fill(0x20, at, at + f.length);
      const value = f.value(shape);
      if (value !== null) {
        if (f.kind === "N") {
          const text = new TextEncoder().encode(Number(value).toFixed(f.decimals).slice(0, f.length));
          out.set(text, at + f.length - text.length);
        } else out.set(utf8(String(value), f.length), at);
      }
      at += f.length;
    }
  });
  out[out.length - 1] = 0x1a;
  return out;
}

/** The main file and its index: polygons (type 5), outer rings clockwise and holes anticlockwise, as the format wants. */
function shpAndShx(shapes: readonly FieldShape[]) {
  const records = shapes.map((f) => {
    const rings = polygonsOf(f.geometry).flatMap((polygon) => polygon.map((ring, i) => orientRing(ring, i !== 0)));
    const points = rings.flat();
    const xs = points.map((p) => p[0]!);
    const ys = points.map((p) => p[1]!);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
    const content = new DataView(new ArrayBuffer(44 + 4 * rings.length + 16 * points.length));
    content.setInt32(0, 5, true);
    box.forEach((n, i) => content.setFloat64(4 + 8 * i, n, true));
    content.setInt32(36, rings.length, true);
    content.setInt32(40, points.length, true);
    let start = 0;
    rings.forEach((ring, i) => {
      content.setInt32(44 + 4 * i, start, true);
      start += ring.length;
    });
    points.forEach((p, i) => {
      content.setFloat64(44 + 4 * rings.length + 16 * i, p[0]!, true);
      content.setFloat64(44 + 4 * rings.length + 16 * i + 8, p[1]!, true);
    });
    return { content: new Uint8Array(content.buffer), box };
  });
  const shpLength = 100 + records.reduce((n, r) => n + 8 + r.content.length, 0);
  const shxLength = 100 + 8 * records.length;
  const all = records.map((r) => r.box);
  const box = all.length ? [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))] : [0, 0, 0, 0];
  const header = (length: number) => {
    const h = new DataView(new ArrayBuffer(100));
    h.setInt32(0, 9994, false);
    h.setInt32(24, length / 2, false);
    h.setInt32(28, 1000, true);
    h.setInt32(32, 5, true);
    box.forEach((n, i) => h.setFloat64(36 + 8 * i, n, true));
    return new Uint8Array(h.buffer);
  };
  const shp = new Uint8Array(shpLength);
  const shx = new Uint8Array(shxLength);
  shp.set(header(shpLength));
  shx.set(header(shxLength));
  const shpView = new DataView(shp.buffer);
  const shxView = new DataView(shx.buffer);
  let offset = 100;
  records.forEach((r, i) => {
    shxView.setInt32(100 + 8 * i, offset / 2, false);
    shxView.setInt32(104 + 8 * i, r.content.length / 2, false);
    shpView.setInt32(offset, i + 1, false);
    shpView.setInt32(offset + 4, r.content.length / 2, false);
    shp.set(r.content, offset + 8);
    offset += 8 + r.content.length;
  });
  return { shp, shx };
}

/** The files of a Shapefile named `base`, for a ZIP. */
export function shapefile(shapes: readonly FieldShape[], base: string) {
  const { shp, shx } = shpAndShx(shapes);
  const text = (s: string) => new TextEncoder().encode(s);
  return [
    { name: `${base}.shp`, data: shp },
    { name: `${base}.shx`, data: shx },
    { name: `${base}.dbf`, data: dbf(shapes) },
    { name: `${base}.prj`, data: text(PRJ) },
    { name: `${base}.cpg`, data: text("UTF-8") },
  ];
}
