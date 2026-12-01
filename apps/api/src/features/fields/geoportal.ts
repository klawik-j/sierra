import type { AreaGeometry, ParcelLookupDto, ParcelRefDto } from "@sierra/shared";
import { areaHa, interiorPoint, parseWkt } from "./geo.js";
import { HttpError } from "../../core/errors.js";

/*
 * Client for the two public GUGiK services behind "Geoportal import":
 *   ULDK — finds a cadastral parcel (by identifier, by precinct name + number, or at a point) and returns its boundary.
 *   KIEG — the national front of the county land registers; a WMS whose GetFeatureInfo gives the registered area
 *          and the land use / soil class contours of the parcel under a point.
 * Both are free and need no key. The browser never calls them: lookups go through here so that results are cached,
 * our use of ULDK's per-IP limits is budgeted in one place, and failures turn into errors the app can explain.
 *
 * KIEG forbids harvesting (automatic collection of GetFeatureInfo answers). It is only asked about a parcel
 * a user is looking at or adding; do not add a job that refreshes parcels in bulk.
 */

const ULDK_URL = process.env.ULDK_URL || "https://uldk.gugik.gov.pl/";
const KIEG_URL = process.env.KIEG_URL || "https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow";
/** A name search fans out to every county that has a precinct of that name, so it gets more time. */
const ULDK_TIMEOUT_MS = 20_000;
/** The area from KIEG is nice to have; the boundary is not held up for it. */
const KIEG_TIMEOUT_MS = 8_000;
const MAX_CANDIDATES = 100;

const PARCEL_FIELDS = "teryt,parcel,region,commune,county,voivodeship";

export const notFoundParcel = () => new HttpError(404, "parcel_not_found", "No parcel found");
const unavailable = (detail: string) => new HttpError(502, "geoportal_unavailable", `Geoportal did not answer: ${detail}`);
const busy = () => new HttpError(429, "geoportal_busy", "Too many Geoportal lookups right now");

// ---- Cache -----------------------------------------------------------------

/** Small in-memory cache: entries expire after `ttlMs`, the least recently used go first when it is full. */
class TtlCache<V> {
  private entries = new Map<string, { value: V; expires: number }>();
  constructor(
    private max: number,
    private ttlMs: number,
  ) {}
  get(key: string): V | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    this.entries.delete(key);
    if (hit.expires < Date.now()) return undefined;
    this.entries.set(key, hit);
    return hit.value;
  }
  set(key: string, value: V) {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + this.ttlMs });
    if (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!);
  }
  clear() {
    this.entries.clear();
  }
}

interface Boundary extends ParcelRefDto {
  geometry: AreaGeometry;
}
interface RegistryData {
  areaHa: number | null;
  soilClasses: string[];
}

const HOUR = 3_600_000;
// Sized for a small server: a boundary is a few kilobytes.
const searchCache = new TtlCache<ParcelRefDto[]>(200, HOUR);
const boundaryCache = new TtlCache<Boundary>(300, 24 * HOUR);
const registryCache = new TtlCache<RegistryData>(300, 24 * HOUR);

// ---- Budget ----------------------------------------------------------------

/**
 * ULDK allows 200 requests a minute between 6:00 and 18:00, 40 a minute otherwise and 10 000 a day, per IP.
 * We stop short of each so one busy farm cannot get the whole server blocked. GUGiK lifts the limits for an IP
 * on its whitelist; ULDK_REQUESTS_PER_MINUTE then sets our own ceiling instead.
 */
const fixedPerMinute = Number(process.env.ULDK_REQUESTS_PER_MINUTE) || 0;
const budget = {
  minute: [] as number[],
  day: { date: "", count: 0 },
  perMinute(now: Date) {
    if (fixedPerMinute) return fixedPerMinute;
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "numeric", hourCycle: "h23" }).format(now));
    return hour >= 6 && hour < 18 ? 150 : 30;
  },
  take() {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (this.day.date !== today) this.day = { date: today, count: 0 };
    this.minute = this.minute.filter((t) => t > now.getTime() - 60_000);
    if (this.minute.length >= this.perMinute(now) || (!fixedPerMinute && this.day.count >= 8000)) throw busy();
    this.minute.push(now.getTime());
    this.day.count++;
  },
};

/** Forget cached answers and used-up budget (tests). */
export function resetGeoportal() {
  searchCache.clear();
  boundaryCache.clear();
  registryCache.clear();
  budget.minute = [];
  budget.day = { date: "", count: 0 };
}

// ---- Transport -------------------------------------------------------------

async function get(base: string, params: Record<string, string | number>, timeoutMs: number): Promise<string> {
  const url = new URL(base);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "Sierra farm management (server)" } });
  } catch (err) {
    throw unavailable(err instanceof Error ? err.name : "network error");
  }
  if (!res.ok) throw unavailable(`HTTP ${res.status}`);
  return res.text();
}

// ---- ULDK ------------------------------------------------------------------

const cell = (value: string | undefined) => value?.trim() || null;

/** Some county registers answer in capitals ("KOSARZEW DOLNY-KOLONIA"); show those like the rest ("Kosarzew Dolny-Kolonia"). */
export function tidyName(value: string | undefined): string | null {
  const text = cell(value);
  if (!text || text !== text.toLocaleUpperCase("pl") || text === text.toLocaleLowerCase("pl")) return text;
  return text.toLocaleLowerCase("pl").replace(/(^|[\s(.-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase("pl"));
}

function refFromRow(cells: string[]): ParcelRefDto | null {
  const teryt = cell(cells[0]);
  if (!teryt) return null;
  return { teryt, number: cell(cells[1]) ?? teryt.slice(teryt.lastIndexOf(".") + 1), precinct: tidyName(cells[2]), commune: tidyName(cells[3]), county: cell(cells[4]), voivodeship: cell(cells[5]) };
}

/**
 * ULDK answers in plain text, always with HTTP 200. The first line is a status — `0` for the single-object
 * requests, the number of rows for a name search, `-1 …` when nothing was found — and the rows follow,
 * with fields separated by `|` in the order they were asked for.
 */
export function parseUldk(text: string): string[][] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const status = lines[0] ?? "";
  if (/^-1\b/.test(status)) return [];
  if (!/^\d+$/.test(status)) throw unavailable("unexpected ULDK answer");
  // A row is `id|…`; a failing county can add a line of prose, which is not one.
  return lines.slice(1).filter((l) => l.includes("|")).map((l) => l.split("|"));
}

function boundaryFromRow(cells: string[]): Boundary {
  const ref = refFromRow(cells);
  const wkt = cells[6];
  if (!ref || !wkt) throw unavailable("incomplete ULDK answer");
  let geometry: AreaGeometry;
  try {
    geometry = parseWkt(wkt);
  } catch {
    throw unavailable("unreadable parcel boundary");
  }
  return { ...ref, geometry };
}

async function uldk(params: Record<string, string>) {
  budget.take();
  return parseUldk(await get(ULDK_URL, params, ULDK_TIMEOUT_MS));
}

async function boundaryById(teryt: string, fresh = false): Promise<Boundary> {
  const cached = fresh ? undefined : boundaryCache.get(teryt);
  if (cached) return cached;
  const rows = await uldk({ request: "GetParcelById", id: teryt, result: `${PARCEL_FIELDS},geom_wkt`, srid: "4326" });
  if (!rows.length) throw notFoundParcel();
  const boundary = boundaryFromRow(rows[0]);
  // ULDK may answer with a fuller identifier than it was asked for (it adds the map sheet, `AR_3`).
  boundaryCache.set(teryt, boundary);
  boundaryCache.set(boundary.teryt, boundary);
  return boundary;
}

/**
 * Parcels matching what the farmer typed. A precinct name is not unique in Poland ("Dąbrowa 12" gives 61 parcels),
 * so the answer is a list for the user to pick from, with commune and county to tell them apart.
 * ULDK matches the whole precinct name, ignoring case but not Polish letters.
 */
export async function searchParcels(input: { precinct: string | null; number: string }): Promise<ParcelRefDto[]> {
  if (!input.precinct) {
    // `number` is a full identifier.
    try {
      const { geometry: _, ...ref } = await boundaryById(input.number);
      return [ref];
    } catch (err) {
      if (err instanceof HttpError && err.code === "parcel_not_found") return [];
      throw err;
    }
  }
  const query = `${input.precinct.replace(/\s+/g, " ")} ${input.number}`;
  const key = query.toLowerCase();
  const cached = searchCache.get(key);
  if (cached) return cached;
  const rows = await uldk({ request: "GetParcelByIdOrNr", id: query, result: PARCEL_FIELDS, srid: "4326" });
  const found = rows
    .map(refFromRow)
    .filter((r): r is ParcelRefDto => !!r)
    .slice(0, MAX_CANDIDATES);
  searchCache.set(key, found);
  return found;
}

// ---- KIEG ------------------------------------------------------------------

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** `<Attribute Name="…">value</Attribute>` pairs of a GetFeatureInfo answer. */
export function parseKieg(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of xml.matchAll(/<Attribute\s+Name="([^"]*)"\s*(?:\/>|>([\s\S]*?)<\/Attribute>)/g)) out.set(unescapeXml(m[1]), unescapeXml(m[2] ?? "").trim());
  return out;
}

/**
 * What the land register says about the parcel, or null when it has nothing for it.
 * Counties differ: some publish area and contours, some only the parcel (blank area), a few nothing.
 * The contour attribute lists every land use / soil class on the parcel ("RIIIb,RIVa,W"), not the one under the point.
 */
export function registryFromKieg(xml: string, teryt: string): RegistryData | null {
  const attrs = parseKieg(xml);
  if (attrs.get("Identyfikator działki") !== teryt) return null;
  const area = Number((attrs.get("Pole pow. w ewidencji gruntów (ha)") ?? "").replace(",", "."));
  const soilClasses = [...new Set((attrs.get("Oznaczenie konturu") ?? "").split(",").map((c) => c.trim()).filter(Boolean))];
  return { areaHa: Number.isFinite(area) && area > 0 ? area : null, soilClasses };
}

async function registryData(boundary: Boundary, fresh = false): Promise<RegistryData | "unavailable"> {
  const cached = fresh ? undefined : registryCache.get(boundary.teryt);
  if (cached) return cached;
  const [lon, lat] = interiorPoint(boundary.geometry);
  const d = 0.0002;
  let xml: string;
  try {
    xml = await get(
      KIEG_URL,
      {
        SERVICE: "WMS",
        VERSION: "1.3.0",
        REQUEST: "GetFeatureInfo",
        // WMS 1.3.0 with EPSG:4326 takes latitude first.
        CRS: "EPSG:4326",
        BBOX: `${lat - d},${lon - d},${lat + d},${lon + d}`,
        WIDTH: 101,
        HEIGHT: 101,
        I: 50,
        J: 50,
        LAYERS: "dzialki",
        QUERY_LAYERS: "dzialki",
        INFO_FORMAT: "text/xml",
      },
      KIEG_TIMEOUT_MS,
    );
  } catch {
    return "unavailable";
  }
  const data = registryFromKieg(xml, boundary.teryt) ?? { areaHa: null, soilClasses: [] };
  registryCache.set(boundary.teryt, data);
  return data;
}

// ---- Lookups ---------------------------------------------------------------

async function withRegistry(boundary: Boundary, fresh = false): Promise<ParcelLookupDto> {
  const registry = await registryData(boundary, fresh);
  const computedAreaHa = areaHa(boundary.geometry);
  const official = registry === "unavailable" ? null : registry.areaHa;
  return {
    ...boundary,
    areaHa: official ?? computedAreaHa,
    areaSource: official ? "registry" : "computed",
    computedAreaHa,
    soilClasses: registry === "unavailable" ? [] : registry.soilClasses,
    registry: registry === "unavailable" ? "unavailable" : official ? "ok" : "no_data",
  };
}

/** Boundary, area and soil classes of one parcel. `fresh` skips the cache (the user asked to refresh). */
export async function lookupParcel(teryt: string, options: { fresh?: boolean } = {}): Promise<ParcelLookupDto> {
  return withRegistry(await boundaryById(teryt, options.fresh), options.fresh);
}

/** The parcel under a point on the map (WGS84). */
export async function lookupParcelAt(lon: number, lat: number): Promise<ParcelLookupDto> {
  const rows = await uldk({ request: "GetParcelByXY", xy: `${lon},${lat},4326`, result: `${PARCEL_FIELDS},geom_wkt`, srid: "4326" });
  if (!rows.length) throw notFoundParcel();
  const boundary = boundaryFromRow(rows[0]);
  boundaryCache.set(boundary.teryt, boundary);
  return withRegistry(boundary);
}
