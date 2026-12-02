// A stand-in for the Earth Search catalogue and the Sentinel-2 image bucket for the browser tests, so they never reach
// the internet. It answers with the catalogue entries and image windows the API tests use (apps/api/test/satellite-fixtures).
import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/api/test/satellite-fixtures");
const items = JSON.parse(readFileSync(path.join(fixtures, "stac-items.json"), "utf8"));

/** Starts the stand-in and returns the address to give the API as STAC_URL. */
export async function startSatellite() {
  let base = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/stac/search") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const [from, to] = JSON.parse(body).datetime.split("/");
        const features = items
          .filter((i) => i.properties.datetime >= from && i.properties.datetime <= to)
          .map((i) => ({ ...i, assets: Object.fromEntries(Object.entries(i.assets).map(([band, a]) => [band, { ...a, href: `${base}/cogs/${i.id}/${path.basename(a.href)}` }])) }));
        res.writeHead(200, { "content-type": "application/geo+json" });
        res.end(JSON.stringify({ type: "FeatureCollection", features, links: [] }));
      });
      return;
    }
    const m = /^\/cogs\/([A-Z0-9_]+)\/([A-Z0-9]+\.tif)$/.exec(url.pathname);
    const file = m && path.join(fixtures, `${m[1]}-${m[2]}`);
    if (!file || !existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    const data = readFileSync(file);
    const range = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? "");
    if (!range) {
      res.writeHead(200, { "content-length": data.length }).end(data);
      return;
    }
    const start = Number(range[1]);
    const end = Math.min(Number(range[2]), data.length - 1);
    res.writeHead(206, { "content-range": `bytes ${start}-${end}/${data.length}`, "content-length": end - start + 1 }).end(data.subarray(start, end + 1));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
  return { STAC_URL: `${base}/stac` };
}
