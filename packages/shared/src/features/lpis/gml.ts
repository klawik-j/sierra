import type { AreaGeometry } from "../fields";
import { areaM2, POLAND_BOUNDS, tidyGeometry } from "../fields";
import { fromPuwg1992 } from "./projection";
import { descendants, parseXml, XmlError, type XmlElement } from "./xml";

/*
 * Reads the declared agricultural parcels (działki rolne) of an area-aid application from GML: the eWniosekPlus
 * export ("Powierzchnie deklarowane (Działki rolne)" → "Eksportuj do GML"), written by OpenLayers' GML 3.2 writer as
 * `uprawa` features (docs/FEATURE-RESEARCH.md §17), and, as tolerantly as can be, anything shaped like it: other
 * namespaces and prefixes, GML 2 and 3.1, single and multi polygons with holes, EPSG:2180 in either axis order, and
 * WGS84. Attributes are recognised by name, whatever their order.
 */

export const GML_LIMITS = {
  /** A farm declares tens of parcels; a thousand is far beyond any application. */
  parcels: 1000,
  designationLength: 20,
} as const;

export const gmlErrors = ["gml_not_xml", "gml_doctype", "gml_too_complex", "gml_no_parcels", "gml_reference_parcels", "gml_unsupported_crs", "gml_outside_poland", "gml_too_many_parcels"] as const;
export type GmlErrorCode = (typeof gmlErrors)[number];

/** Things the file did not say clearly, which the import worked around. */
export const gmlWarnings = ["axes_swapped", "designations_missing", "designations_duplicate", "geometry_missing", "areas_missing"] as const;
export type GmlWarning = (typeof gmlWarnings)[number];

export class GmlError extends Error {
  constructor(
    readonly code: GmlErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface DeclaredParcel {
  /** Oznaczenie działki rolnej: the letter (A, B, …) the application gives it. Unique in the file. */
  designation: string;
  /** The crop as declared, in ARiMR's words ("pszenica zwyczajna ozima"). */
  cropName: string | null;
  /** A crop code, when the file has one (the eWniosekPlus export names the crop only). */
  cropCode: string | null;
  /** Hectares as declared. */
  declaredAreaHa: number | null;
  /** WGS84, tidied; null when the file has no outline for it. */
  geometry: AreaGeometry | null;
  /** Hectares measured from the outline. */
  areaHa: number | null;
  /** Payments (`PWD`, `UPP`, …) and eco-schemes (`E_ZSU`, …) applied for on it, as the file lists them. */
  payments: string[];
  ecoSchemes: string[];
}

export interface AidGml {
  parcels: DeclaredParcel[];
  /** The grid the coordinates were in. */
  crs: "EPSG:2180" | "EPSG:4326";
  /** Numer gospodarstwa / producenta, when the file names one. */
  farmNumber: string | null;
  warnings: GmlWarning[];
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const KEYS = {
  designation: ["oznaczenieuprawy", "oznaczeniedzialkirolnej", "oznaczeniedzialki", "oznaczenie", "dzialkarolna", "litera", "symbol", "etykieta", "nrdzialkirolnej"],
  cropName: ["roslinauprawna", "roslina", "nazwauprawy", "nazwarosliny", "uprawa", "rodzajuprawy", "roslinaskrocona"],
  cropCode: ["koduprawy", "kodrosliny", "kodroslinyuprawnej", "kod"],
  area: ["powierzchnia", "powierzchniadeklarowana", "powierzchniaha", "powha", "pow", "area", "areaha"],
  farm: ["gospodarstwo", "numerproducenta", "nrproducenta", "numeridentyfikacyjny", "idgospodarstwa"],
  payments: ["listaplatnosci", "platnosci"],
  ecoSchemes: ["listaekoschematow", "ekoschematy"],
} as const;

const FEATURE_HOLDERS = new Set(["featureMember", "featureMembers", "member"]);
const POLYGONS = new Set(["Polygon", "PolygonPatch"]);

type Pair = [number, number];

function pick(attrs: Map<string, string>, keys: readonly string[]) {
  for (const k of keys) {
    const v = attrs.get(k);
    if (v !== undefined && v !== "") return v;
  }
  return null;
}

const list = (text: string | null) =>
  text
    ? text
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** "1.25", "1,25", "0.32 ha", "3200 m2", "12 a" → a number and the unit it was given in, if any. */
function readArea(text: string): { value: number; unit: "ha" | "a" | "m2" | null } | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(ha|a|ar|ary|m2|m²|m\^2)?\s*$/i.exec(text.replace(/\u00a0/g, " "));
  if (!m) return null;
  const value = Number(m[1]!.replace(",", "."));
  const unit = m[2]?.toLowerCase();
  return { value, unit: !unit ? null : unit === "ha" ? "ha" : unit.startsWith("m") ? "m2" : "a" };
}

/** Declared hectares; a bare number is hectares, unless the outline shows it plainly is square metres or ares. */
function declaredHa(text: string | null, measuredHa: number | null) {
  const area = text ? readArea(text) : null;
  if (!area || area.value < 0) return null;
  let ha = area.unit === "m2" ? area.value / 1e4 : area.unit === "a" ? area.value / 100 : area.value;
  if (!area.unit && measuredHa && measuredHa > 0) {
    const near = (x: number) => x / measuredHa > 0.5 && x / measuredHa < 2;
    if (!near(area.value) && near(area.value / 1e4)) ha = area.value / 1e4;
    else if (!near(area.value) && near(area.value / 100)) ha = area.value / 100;
  }
  return Math.round(ha * 1e4) / 1e4;
}

/** The srsName in force for an element: its own, else the nearest ancestor's. */
function srsOf(path: readonly XmlElement[]) {
  for (let k = path.length - 1; k >= 0; k--) {
    const srs = path[k]!.attrs.srsName;
    if (srs) return srs;
  }
  return null;
}

type Crs = { grid: "2180" | "4326"; northFirst: boolean | null };

/**
 * What a srsName says. EPSG:2180 is northing first by its definition, which URN and http forms follow; the short
 * `EPSG:2180` form (what eWniosekPlus writes) is easting first by GIS custom. For degrees the numbers tell latitude
 * from longitude in Poland, so the order is not taken from the name.
 */
function crsOf(srs: string | null): Crs | null {
  if (!srs) return null;
  const s = srs.trim();
  if (/(^|[^0-9])2180$/.test(s)) return { grid: "2180", northFirst: /^urn:|opengis\.net\/def\/crs/i.test(s) };
  if (/(^|[^0-9])4326$|CRS:?84$/i.test(s)) return { grid: "4326", northFirst: null };
  throw new GmlError("gml_unsupported_crs", `Coordinates in ${s} are not supported; EPSG:2180 or EPSG:4326 are`);
}

function numbers(text: string) {
  const parts = text.trim().split(/\s+/);
  const out = parts.map(Number);
  if (out.some((n) => !Number.isFinite(n))) throw new GmlError("gml_not_xml", "A coordinate is not a number");
  return out;
}

/** The positions of a ring in file order, whatever GML spells them with. */
function ringPairs(ring: XmlElement, dim: number): Pair[] {
  const pairs: Pair[] = [];
  for (const el of descendants(ring)) {
    if (el.name === "posList") {
      const d = Number(el.attrs.srsDimension ?? el.attrs.dimension ?? dim) || 2;
      const n = numbers(el.text);
      for (let k = 0; k + 1 < n.length; k += d) pairs.push([n[k]!, n[k + 1]!]);
    } else if (el.name === "pos") {
      const n = numbers(el.text);
      if (n.length >= 2) pairs.push([n[0]!, n[1]!]);
    } else if (el.name === "coordinates") {
      const cs = el.attrs.cs ?? ",";
      const ts = el.attrs.ts ?? " ";
      const decimal = el.attrs.decimal ?? ".";
      for (const tuple of el.text.trim().split(ts === " " ? /\s+/ : ts)) {
        if (!tuple) continue;
        const [a, b] = tuple.split(cs).map((v) => Number(decimal === "." ? v : v.replace(decimal, ".")));
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw new GmlError("gml_not_xml", "A coordinate is not a number");
        pairs.push([a!, b!]);
      }
    } else if (el.name === "coord") {
      const x = el.children.find((c) => c.name === "X");
      const y = el.children.find((c) => c.name === "Y");
      if (x && y) pairs.push([Number(x.text), Number(y.text)]);
    }
  }
  return pairs;
}

interface RawPolygon {
  rings: Pair[][];
  crs: Crs | null;
}

function rawPolygons(feature: XmlElement): RawPolygon[] {
  const out: RawPolygon[] = [];
  const walk = (el: XmlElement, path: XmlElement[]) => {
    const here = [...path, el];
    if (POLYGONS.has(el.name)) {
      const dim = Number(srsDim(here)) || 2;
      const outer: XmlElement[] = [];
      const inner: XmlElement[] = [];
      for (const c of el.children) {
        if (c.name === "exterior" || c.name === "outerBoundaryIs") outer.push(c);
        else if (c.name === "interior" || c.name === "innerBoundaryIs") inner.push(c);
      }
      const rings = [...outer, ...inner].map((r) => ringPairs(r, dim)).filter((r) => r.length >= 3);
      if (outer.length && rings.length) out.push({ rings, crs: crsOf(srsOf(here)) });
      return;
    }
    for (const c of el.children) walk(c, here);
  };
  walk(feature, []);
  return out;
}

function srsDim(path: readonly XmlElement[]) {
  for (let k = path.length - 1; k >= 0; k--) {
    const d = path[k]!.attrs.srsDimension;
    if (d) return d;
  }
  return null;
}

const inPoland = ([lon, lat]: Pair) => lon >= POLAND_BOUNDS.west && lon <= POLAND_BOUNDS.east && lat >= POLAND_BOUNDS.south && lat <= POLAND_BOUNDS.north;

/** Converts a position to WGS84 `[lon, lat]` in the grid and order given. */
function toLonLat([a, b]: Pair, grid: "2180" | "4326", northFirst: boolean): Pair {
  if (grid === "4326") return a > b ? [b, a] : [a, b];
  return northFirst ? fromPuwg1992(a, b) : fromPuwg1992(b, a);
}

/** The features of the file: what `featureMember(s)` / `member` hold, else the elements that carry polygons. */
function featuresOf(root: XmlElement) {
  const found: XmlElement[] = [];
  for (const el of descendants(root)) if (FEATURE_HOLDERS.has(el.name)) found.push(...el.children);
  if (found.length) return found;
  // A file without collection wrappers: the parents of the elements that hold the geometry.
  return root.children.filter((c) => [...descendants(c)].some((d) => POLYGONS.has(d.name)));
}

/** Letters A…Z, AA, AB, … as eWniosekPlus gives them. */
function letters(k: number) {
  let s = "";
  let n = k + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Reads the application's parcels. `swapAxes` reads EPSG:2180 positions in the order opposite to the one the file
 * declares (for a file whose writer got it wrong and whose positions land in Poland either way).
 */
export function parseAidGml(source: string, options: { swapAxes?: boolean } = {}): AidGml {
  let root: XmlElement;
  try {
    root = parseXml(source);
  } catch (err) {
    if (err instanceof XmlError) throw new GmlError(err.code, err.message);
    throw err;
  }
  const features = featuresOf(root);
  if (features.length && features.every((f) => norm(f.name) === "dzialkareferencyjna")) {
    throw new GmlError("gml_reference_parcels", "This is the file of reference parcels, not of the declared agricultural parcels");
  }
  const rows = features
    .map((f) => {
      const attrs = new Map<string, string>();
      for (const c of f.children) if (!c.children.length) attrs.set(norm(c.name), c.text);
      for (const [k, v] of Object.entries(f.attrs)) if (!attrs.has(norm(k))) attrs.set(norm(k), v);
      return { feature: f, attrs, polygons: rawPolygons(f) };
    })
    .filter((r) => r.polygons.length || pick(r.attrs, KEYS.designation) || pick(r.attrs, KEYS.cropName));
  if (!rows.length) throw new GmlError("gml_no_parcels", "The file holds no agricultural parcels");
  if (rows.length > GML_LIMITS.parcels) throw new GmlError("gml_too_many_parcels", `At most ${GML_LIMITS.parcels} parcels can be imported at once`);

  const warnings = new Set<GmlWarning>();
  const all = rows.flatMap((r) => r.polygons);
  const declared = all.find((p) => p.crs)?.crs ?? null;
  const pairs = all.flatMap((p) => p.rings.flat());
  // No srsName at all: degrees are small numbers, the national grid hundreds of thousands of metres.
  const grid = declared?.grid ?? (pairs.every(([a, b]) => Math.abs(a) <= 180 && Math.abs(b) <= 180) ? "4326" : "2180");
  let northFirst = declared?.northFirst ?? false;
  if (options.swapAxes && grid === "2180") northFirst = !northFirst;
  if (pairs.length && grid === "2180") {
    const fits = (nf: boolean) => pairs.every((p) => inPoland(toLonLat(p, grid, nf)));
    if (!fits(northFirst)) {
      if (!fits(!northFirst)) throw new GmlError("gml_outside_poland", "The parcels do not lie in Poland");
      northFirst = !northFirst;
      warnings.add("axes_swapped");
    }
  } else if (pairs.length && !pairs.every((p) => inPoland(toLonLat(p, grid, false)))) {
    throw new GmlError("gml_outside_poland", "The parcels do not lie in Poland");
  }
  if (options.swapAxes) warnings.add("axes_swapped");

  const used = new Set<string>();
  const parcels = rows.map((r): DeclaredParcel & { given: string | null } => {
    const polygons = r.polygons.map((p) => p.rings.map((ring) => ring.map((pair) => toLonLat(pair, grid, northFirst))));
    const raw: AreaGeometry | null = !polygons.length ? null : polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons };
    const geometry = raw ? tidyGeometry(raw) : null;
    const areaHa = geometry ? Math.round(areaM2(geometry)) / 1e4 : null;
    let given = pick(r.attrs, KEYS.designation)?.trim() || null;
    if (given && given.length > GML_LIMITS.designationLength) given = null;
    return {
      given,
      designation: "",
      cropName: pick(r.attrs, KEYS.cropName)?.trim() || null,
      cropCode: pick(r.attrs, KEYS.cropCode)?.trim() || null,
      declaredAreaHa: declaredHa(pick(r.attrs, KEYS.area), areaHa),
      geometry,
      areaHa,
      payments: list(pick(r.attrs, KEYS.payments)),
      ecoSchemes: list(pick(r.attrs, KEYS.ecoSchemes)),
    };
  });
  // Designations: as given; a repeated one gets a number, a missing one the next free letter.
  for (const p of parcels) {
    if (!p.given) continue;
    let d = p.given;
    for (let k = 2; used.has(d.toUpperCase()); k++) {
      d = `${p.given} (${k})`;
      warnings.add("designations_duplicate");
    }
    p.designation = d;
    used.add(d.toUpperCase());
  }
  let next = 0;
  for (const p of parcels) {
    if (p.designation) continue;
    while (used.has(letters(next))) next++;
    p.designation = letters(next);
    used.add(p.designation);
    warnings.add("designations_missing");
  }
  if (parcels.some((p) => !p.geometry)) warnings.add("geometry_missing");
  if (parcels.some((p) => p.declaredAreaHa === null)) warnings.add("areas_missing");
  const farmNumber = rows.map((r) => pick(r.attrs, KEYS.farm)).find(Boolean) ?? null;

  return {
    parcels: parcels.map(({ given: _given, ...p }) => p),
    crs: grid === "2180" ? "EPSG:2180" : "EPSG:4326",
    farmNumber: farmNumber?.trim() || null,
    warnings: gmlWarnings.filter((w) => warnings.has(w)),
  };
}

/**
 * The text of a GML file from its bytes, in the encoding its XML declaration names (UTF-8 when it names none, as
 * eWniosekPlus writes; windows-1250 and ISO-8859-2 from older Polish software).
 */
export function decodeGml(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return new TextDecoder(bytes[0] === 0xff ? "utf-16le" : "utf-16be").decode(bytes.subarray(2));
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const declared = /^\s*<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head)?.[1];
  try {
    return new TextDecoder(declared ?? "utf-8").decode(bytes);
  } catch {
    // An encoding the platform does not know: most of a GML is ASCII anyway.
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * The application year the file name suggests: eWniosekPlus names the export after the application
 * (`…-PLA-26-…_uprawy_2026-02-26godz…gml`). Null when it says nothing.
 */
export function yearFromFileName(name: string): number | null {
  const pla = /PLA-(\d{2})-/i.exec(name);
  if (pla) return 2000 + Number(pla[1]);
  const dated = /uprawy_(\d{4})-\d{2}-\d{2}/i.exec(name);
  return dated ? Number(dated[1]) : null;
}
