import { existsSync, readFileSync } from "node:fs";
import { mock } from "node:test";

/*
 * Stands in for the Earth Search catalogue and the Sentinel-2 image bucket in tests, by answering `fetch` with the files
 * in test/satellite-fixtures (recorded 2026-12-02 by record.mjs there). Other requests go to whatever `fetch` was before,
 * so it can sit on top of fakeGeoportal(). Nothing here goes to the network.
 */

const dir = new URL("./satellite-fixtures/", import.meta.url);
const recorded = JSON.parse(readFileSync(new URL("stac-items.json", dir), "utf8")) as StacItem[];

interface StacItem {
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
  assets: Record<string, { href: string; "proj:transform"?: number[] }>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const august = recorded.find((i) => i.id === "S2B_33UXU_20260827_0_L2A")!;

/** Catalogue entries the app must leave out, next to the recorded ones. */
export const extraItems: StacItem[] = [
  // The same pass processed again with an older baseline: only the newest processing counts.
  { ...clone(august), id: "S2B_33UXU_20260827_1_L2A", properties: { ...august.properties, "s2:processing_baseline": "03.00" } },
  // An image that does not reach the field (the edge of a swath).
  { ...clone(august), id: "S2C_33UXU_20260830_0_L2A", properties: { ...august.properties, datetime: "2026-08-30T10:00:00Z" }, geometry: { type: "Polygon", coordinates: [[[18, 52], [18.5, 52], [18.5, 52.5], [18, 52.5], [18, 52]]] } },
  // One without its classification band.
  { ...clone(august), id: "S2A_33UXU_20260831_0_L2A", properties: { ...august.properties, datetime: "2026-08-31T10:00:00Z" }, assets: { red: august.assets.red! } },
];

/** Scenes as the fixtures have them, newest first. */
export const SCENES = {
  /** 2 Dec: two passes, 34% and 0% of the field clear (cirrus). */
  cirrus: "S2B_33UXU_20261202_0_L2A",
  cirrus2: "S2A_33UXU_20261202_1_L2A",
  /** 29 Nov: clear; late autumn, winter crop and bare soil. */
  november: "S2A_33UXU_20261129_0_L2A",
  /** 20 Nov: cloud over all of the field although only 25% of the tile is cloudy. */
  cloudy: "S2C_33UXU_20261120_0_L2A",
  /** 27 Aug: clear summer image. */
  august: "S2B_33UXU_20260827_0_L2A",
  /** 1 Aug: partly cloudy, 59% of the field clear. */
  partly: "S2A_33UXU_20260801_0_L2A",
} as const;

const PAGE = 3;

export function fakeSatellite() {
  const previous = globalThis.fetch;
  const state = {
    calls: [] as URL[],
    stacDown: false,
    imagesDown: false,
    /** Requests that went to the catalogue / to image files. */
    count: (what: "stac" | "images") => state.calls.filter((u) => (what === "stac" ? u.hostname.startsWith("earth-search") : u.hostname.startsWith("sentinel-cogs"))).length,
  };
  mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "earth-search.aws.element84.com") {
      state.calls.push(url);
      if (state.stacDown) throw new TypeError("fetch failed");
      const body = JSON.parse(String(init?.body)) as { datetime: string; next?: number };
      const [from, to] = body.datetime.split("/");
      const all = [...recorded, ...extraItems]
        .filter((i) => String(i.properties.datetime) >= from! && String(i.properties.datetime) <= to!)
        .sort((a, b) => (a.properties.datetime! < b.properties.datetime! ? 1 : -1));
      const start = body.next ?? 0;
      const links = start + PAGE < all.length ? [{ rel: "next", method: "POST", body: { ...body, next: start + PAGE } }] : [];
      return Response.json({ type: "FeatureCollection", features: all.slice(start, start + PAGE), links });
    }
    if (url.hostname === "sentinel-cogs.s3.us-west-2.amazonaws.com") {
      state.calls.push(url);
      if (state.imagesDown) return new Response("Service unavailable", { status: 503 });
      const [scene, file] = url.pathname.split("/").slice(-2);
      const path = new URL(`${scene}-${file}`, dir);
      if (!existsSync(path)) return new Response("Not found", { status: 404 });
      const data = readFileSync(path);
      const range = new Headers(init?.headers).get("range");
      const m = range && /bytes=(\d+)-(\d+)/.exec(range);
      if (!m) return new Response(data, { status: 200, headers: { "content-length": String(data.length) } });
      const start = Number(m[1]);
      const end = Math.min(Number(m[2]), data.length - 1);
      return new Response(data.subarray(start, end + 1), { status: 206, headers: { "content-range": `bytes ${start}-${end}/${data.length}`, "content-length": String(end - start + 1) } });
    }
    return previous(input, init);
  });
  return state;
}
