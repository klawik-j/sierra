// A stand-in for dane.gov.pl for the browser tests, so they never reach the internet: the list of the register's files
// and the files themselves, the cut of the November 2026 register the API tests use (apps/api/test/products-fixtures).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/api/test/products-fixtures");

/** Starts the stand-in and returns what the API needs to load the register from it straight after start. */
export async function startRegister() {
  let base = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/1.4/datasets/550/resources") {
      const data = [
        { id: "1", attributes: { title: "rejestr podstawowy - 30.11.2026 r.", file_url: `${base}/media/rejestr-podstawowy-2026-11.xlsx` } },
        { id: "2", attributes: { title: "rejestr zastosowań - 30.11.2026 r.", file_url: `${base}/media/rejestr-zastosowan-2026-11.xlsx` } },
      ];
      res.writeHead(200, { "content-type": "application/vnd.api+json" }).end(JSON.stringify({ data }));
      return;
    }
    const m = /^\/media\/(rejestr-[a-z]+-2026-11\.xlsx)$/.exec(url.pathname);
    if (!m) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200).end(readFileSync(path.join(fixtures, m[1])));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
  return { SOR_API_URL: `${base}/1.4`, SOR_SYNC_DELAY_MS: "0" };
}
