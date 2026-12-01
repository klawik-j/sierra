import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { containsPoint, parseWkt } from "../src/features/fields/geo.js";

/*
 * Stands in for ULDK and KIEG in tests by answering `fetch` with responses recorded from the live services
 * (test/fields-fixtures, captured 2026-11-30). Nothing here goes to the network.
 */

export const fixture = (name: string) => readFileSync(new URL(`./fields-fixtures/${name}`, import.meta.url), "utf8");

export const GOSLINOWO_64 = "300303_2.0006.64";
export const GOSLINOWO_69 = "300303_2.0006.69";
/** A parcel in a county whose land register publishes no area or class contours. */
export const MUNIAKOWICE_500 = "120612_5.0009.500";
/** A point inside Goślinowo 64. */
export const POINT_IN_64 = { lon: 17.62, lat: 52.57 };

const parcels = [
  { teryt: GOSLINOWO_64, name: "goslinowo-64" },
  { teryt: GOSLINOWO_69, name: "goslinowo-69" },
  { teryt: MUNIAKOWICE_500, name: "muniakowice-500" },
].map((p) => ({ ...p, geometry: parseWkt(fixture(`uldk-${p.name}.txt`).split("\n")[1].split("|")[6]) }));

const realFetch = globalThis.fetch;

export function fakeGeoportal() {
  const state = {
    /** Every request made, oldest first. */
    calls: [] as URL[],
    uldkDown: false,
    kiegDown: false,
    count: (host: "uldk" | "integracja") => state.calls.filter((u) => u.hostname.startsWith(host)).length,
  };
  mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    state.calls.push(url);
    const q = url.searchParams;
    const text = (body: string) => new Response(body, { status: 200 });
    if (url.hostname === "uldk.gugik.gov.pl") {
      if (state.uldkDown) throw new TypeError("fetch failed");
      const request = q.get("request");
      if (request === "GetParcelById") {
        const hit = parcels.find((p) => p.teryt === q.get("id"));
        return text(hit ? fixture(`uldk-${hit.name}.txt`) : fixture("uldk-not-found.txt"));
      }
      if (request === "GetParcelByXY") {
        const [lon, lat] = q.get("xy")!.split(",").map(Number);
        const hit = parcels.find((p) => containsPoint(p.geometry, [lon, lat]));
        return text(hit ? fixture(`uldk-${hit.name}.txt`) : fixture("uldk-not-found.txt"));
      }
      if (request === "GetParcelByIdOrNr") {
        const id = q.get("id")!.toLowerCase();
        if (id === "stara wieś 756") return text(fixture("uldk-search-stara-wies-756.txt"));
        if (id === "goślinowo 64") return text(fixture("uldk-search-goslinowo-64.txt"));
        return text("-1 brak wyników\n\n");
      }
    }
    if (url.hostname === "integracja.gugik.gov.pl") {
      if (state.kiegDown) return new Response("Bad gateway", { status: 502 });
      // WMS 1.3.0 + EPSG:4326: the box is south, west, north, east.
      const [south, west, north, east] = q.get("BBOX")!.split(",").map(Number);
      const hit = parcels.find((p) => containsPoint(p.geometry, [(west + east) / 2, (south + north) / 2]));
      return text(hit ? fixture(`kieg-${hit.name}.xml`) : fixture("kieg-nothing.xml"));
    }
    // Local services the test harness runs (the S3 stand-in) still answer; nothing goes out to the internet.
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return realFetch(input);
    throw new Error(`Unexpected request in a test: ${url}`);
  });
  return state;
}
