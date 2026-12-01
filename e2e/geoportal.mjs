// A stand-in for GUGiK's parcel services (ULDK and KIEG) for the browser tests, so they never reach the internet.
// It answers with the responses recorded from the live services that the API tests use (apps/api/test/fields-fixtures).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/api/test/fields-fixtures");
const fixture = (name) => readFileSync(path.join(fixtures, name), "utf8");

/** Outer ring of the WKT polygon in a ULDK answer, as [lon, lat] pairs. */
const ringOf = (answer) => {
  const wkt = answer.split("\n")[1].split("|")[6];
  return wkt
    .slice(wkt.indexOf("((") + 2, wkt.indexOf(")"))
    .split(",")
    .map((p) => p.trim().split(/\s+/).map(Number));
};

const inside = (ring, [x, y]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

const parcels = [
  ["300303_2.0006.64", "goslinowo-64"],
  ["300303_2.0006.69", "goslinowo-69"],
  ["120612_5.0009.500", "muniakowice-500"],
].map(([teryt, name]) => ({ teryt, name, ring: ringOf(fixture(`uldk-${name}.txt`)) }));

const searches = { "goślinowo 64": "uldk-search-goslinowo-64.txt", "stara wieś 756": "uldk-search-stara-wies-756.txt" };

function answer(url) {
  const q = url.searchParams;
  if (url.pathname.startsWith("/uldk")) {
    const request = q.get("request");
    if (request === "GetParcelById") {
      const hit = parcels.find((p) => p.teryt === q.get("id"));
      return hit ? fixture(`uldk-${hit.name}.txt`) : fixture("uldk-not-found.txt");
    }
    if (request === "GetParcelByXY") {
      const [lon, lat] = q.get("xy").split(",").map(Number);
      const hit = parcels.find((p) => inside(p.ring, [lon, lat]));
      return hit ? fixture(`uldk-${hit.name}.txt`) : fixture("uldk-not-found.txt");
    }
    if (request === "GetParcelByIdOrNr") {
      const file = searches[q.get("id").toLowerCase()];
      return file ? fixture(file) : "-1 brak wyników\n";
    }
  }
  if (url.pathname.startsWith("/kieg")) {
    // WMS 1.3.0 in EPSG:4326: south, west, north, east.
    const [south, west, north, east] = q.get("BBOX").split(",").map(Number);
    const hit = parcels.find((p) => inside(p.ring, [(west + east) / 2, (south + north) / 2]));
    return hit ? fixture(`kieg-${hit.name}.xml`) : fixture("kieg-nothing.xml");
  }
  return null;
}

/** Starts the stand-in and returns the addresses to give the API as ULDK_URL and KIEG_URL. */
export async function startGeoportal() {
  const server = createServer((req, res) => {
    const body = answer(new URL(req.url, "http://localhost"));
    res.writeHead(body === null ? 404 : 200, { "content-type": "text/plain; charset=utf-8" });
    res.end(body ?? "not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  const base = `http://127.0.0.1:${server.address().port}`;
  return { ULDK_URL: `${base}/uldk/`, KIEG_URL: `${base}/kieg` };
}
