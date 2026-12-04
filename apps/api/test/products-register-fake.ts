import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "products-fixtures");

/**
 * A stand-in for dane.gov.pl: the resource list of dataset 550 and the files it points at, small cuts of the real
 * register (`products-fixtures/`: eight products of November 2026 with all their uses; December drops Mepcy and
 * extends Tebu 250 EW). `month` says which register is the newest; `broken` makes every request fail.
 */
export async function startRegisterFake() {
  const state = { month: "2026-11" as "2026-11" | "2026-12" | "bad", broken: false, requests: 0 };
  let base = "";
  const titles = { "2026-11": "30.11.2026", "2026-12": "31.12.2026", bad: "31.01.2027" };
  const server = createServer((req, res) => {
    state.requests++;
    const url = new URL(req.url ?? "/", "http://fake");
    if (state.broken) return void res.writeHead(503).end("down");
    if (url.pathname === "/1.4/datasets/550/resources") {
      const month = state.month;
      // A bad month lists the uses file as the basic one: its columns are wrong.
      const basic = month === "bad" ? "rejestr-zastosowan-2026-12.xlsx" : `rejestr-podstawowy-${month}.xlsx`;
      const uses = month === "bad" ? "rejestr-zastosowan-2026-12.xlsx" : `rejestr-zastosowan-${month}.xlsx`;
      const data = [
        { id: "1", attributes: { title: `słownik uprawy - ${titles[month]} r.`, file_url: `${base}/media/Slownik_Uprawy.csv`, data_date: "2026-12-01" } },
        { id: "2", attributes: { title: `rejestr podstawowy - ${titles[month]} r.`, file_url: `${base}/media/${basic}`, data_date: "2026-12-01" } },
        { id: "3", attributes: { title: `rejestr zastosowań - ${titles[month]} r.`, file_url: `${base}/media/${uses}`, data_date: "2026-12-01" } },
        // An older month, which must not win.
        { id: "4", attributes: { title: "rejestr podstawowy - 30.10.2026 r.", file_url: `${base}/media/missing.xlsx`, data_date: "2026-11-04" } },
      ];
      res.writeHead(200, { "content-type": "application/vnd.api+json" }).end(JSON.stringify({ data }));
      return;
    }
    const m = /^\/media\/([a-z0-9-]+\.xlsx)$/.exec(url.pathname);
    try {
      const body = m ? readFileSync(path.join(fixtures, m[1]!)) : null;
      if (!body) throw new Error("not found");
      res.writeHead(200, { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-length": body.length }).end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { state, url: `${base}/1.4` };
}
