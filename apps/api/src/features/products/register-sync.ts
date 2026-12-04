import { eq, inArray, isNull, and, notInArray, sql } from "drizzle-orm";
import { foldText, parseLabelDose, registerUnit, registrationKey, type RegisterDoseUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { registerProducts, registerState, registerUses } from "../../db/schema.js";
import { cellDay, xlsxRows, type Cell } from "./xlsx.js";

/**
 * Keeps the official plant protection register current. The ministry publishes it monthly on dane.gov.pl (dataset 550,
 * "Wyszukiwarka środków ochrony roślin"): "rejestr podstawowy" (one row per product) and "rejestr zastosowań" (one row
 * per use on the label), joined by id_sor. The server asks the open data API for the newest pair a while after it
 * starts and then every few hours; only a newer register is downloaded (two files of about 1.5 MB), read row by row
 * and swapped in with one transaction. A failed check leaves the loaded register as it is and tries again later.
 */

const API = () => (process.env.SOR_API_URL || "https://api.dane.gov.pl/1.4").replace(/\/$/, "");
const MAX_BYTES = 40 * 1024 * 1024;
const STATE_ID = 1;

interface Log {
  info: (msg: string) => void;
  warn: (msg: string) => void;
}
const silent: Log = { info: () => undefined, warn: () => undefined };

async function download(url: string, as: "json" | "buffer") {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { accept: as === "json" ? "application/json" : "*/*" } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error(`${url} is too large`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) throw new Error(`${url} is too large`);
  return as === "json" ? (JSON.parse(body.toString("utf8")) as unknown) : body;
}

interface Resource {
  attributes?: { title?: string; file_url?: string | null; link?: string | null; data_date?: string | null };
}

/** The newest month that has both files: the day the register describes (from the title, "30.11.2026 r.") and the files. */
export async function latestRegister() {
  const answer = (await download(`${API()}/datasets/550/resources?sort=-data_date&per_page=50`, "json")) as { data?: Resource[] };
  const months = new Map<string, { basic?: string; uses?: string }>();
  for (const r of answer.data ?? []) {
    const a = r.attributes ?? {};
    const title = foldText(a.title ?? "");
    const kind = title.startsWith("rejestr podstawowy") ? "basic" : title.startsWith("rejestr zastosowan") ? "uses" : null;
    const url = a.file_url || a.link;
    const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(title);
    const date = m ? `${m[3]}-${m[2]}-${m[1]}` : (a.data_date ?? "").slice(0, 10);
    if (!kind || !url || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const month = months.get(date) ?? {};
    month[kind] ??= url;
    months.set(date, month);
  }
  const date = [...months.keys()].sort().reverse().find((d) => months.get(d)!.basic && months.get(d)!.uses);
  if (!date) throw new Error("dane.gov.pl lists no register");
  const files = months.get(date)!;
  return { dataDate: date, basicUrl: files.basic!, usesUrl: files.uses! };
}

/** Rows of a sheet as objects keyed by its header; throws when a column the import needs is missing. */
async function* records(zip: Buffer, needed: readonly string[]) {
  let header: string[] | null = null;
  for await (const row of xlsxRows(zip)) {
    if (!header) {
      header = row.map((c) => String(c ?? "").trim());
      const missing = needed.filter((n) => !header!.includes(n));
      if (missing.length) throw new Error(`The register file has no column ${missing.join(", ")}`);
      continue;
    }
    const rec: Record<string, Cell> = {};
    header.forEach((h, i) => (rec[h] = row[i] ?? null));
    yield rec;
  }
}

const str = (c: Cell) => (c === null ? null : String(c).trim() || null);
/** "{D0578987-12EF-...}" -> "d0578987-12ef-...". */
const sorId = (c: Cell) => str(c)?.replace(/[{}]/g, "").toLowerCase() ?? null;

const BASIC = ["id_sor", "nazwa", "producent_prosty", "NrZezw", "Rodzaj", "Zawartosc_SBCZ_prosty", "TerminZezw", "TerminDopSprzedazy", "TerminDopuszczenia", "etykieta"] as const;
const USES = ["id_sor", "uprawa", "agrofag", "dawka", "termin", "grupa", "maloobszarowe", "metody_stosowania", "laczne_stosowanie"] as const;

async function insertInBatches<T>(rows: AsyncIterable<T> | Iterable<T>, size: number, write: (batch: T[]) => Promise<unknown>) {
  let batch: T[] = [];
  let n = 0;
  for await (const row of rows) {
    batch.push(row);
    if (batch.length >= size) {
      await write(batch);
      n += batch.length;
      batch = [];
    }
  }
  if (batch.length) await write(batch);
  return n + batch.length;
}

/** Replaces the register with the files of `dataDate`, in one transaction. Products missing from them are kept as withdrawn. */
export async function importRegister(dataDate: string, basic: Buffer, uses: Buffer) {
  // First pass over the uses: the unit each product's labels dose in, which its row needs.
  const units = new Map<string, (RegisterDoseUnit | null)[]>();
  for await (const u of records(uses, USES)) {
    const id = sorId(u.id_sor);
    if (!id) continue;
    const list = units.get(id) ?? [];
    list.push(parseLabelDose(str(u.dawka))?.unit ?? null);
    units.set(id, list);
  }
  const products: (typeof registerProducts.$inferInsert)[] = [];
  const seen = new Set<string>();
  for await (const r of records(basic, BASIC)) {
    const id = sorId(r.id_sor);
    const name = str(r.nazwa);
    const registrationNo = str(r.NrZezw);
    if (!id || !name || !registrationNo || seen.has(id)) continue;
    seen.add(id);
    const substances = str(r.Zawartosc_SBCZ_prosty);
    products.push({
      id,
      name,
      registrationNo,
      registrationKey: registrationKey(registrationNo),
      kind: str(r.Rodzaj) ?? "",
      holder: str(r.producent_prosty),
      substances,
      authorisedUntil: cellDay(r.TerminZezw),
      saleUntil: cellDay(r.TerminDopSprzedazy),
      useUntil: cellDay(r.TerminDopuszczenia),
      withdrawnOn: null,
      unit: registerUnit(units.get(id) ?? []),
      labelUrl: str(r.etykieta),
      search: foldText([name, registrationNo, substances ?? ""].join(" ")),
    });
  }
  const [current] = await db.select().from(registerState).where(eq(registerState.id, STATE_ID));
  // A broken or cut-short file must not mark most of the register withdrawn.
  if (!products.length || (current && products.length < current.products / 2)) throw new Error(`The register of ${dataDate} lists only ${products.length} products`);
  const ids = products.map((p) => p.id);

  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i += 1000) await tx.delete(registerUses).where(inArray(registerUses.productId, ids.slice(i, i + 1000)));
    await insertInBatches(products, 200, (batch) =>
      tx
        .insert(registerProducts)
        .values(batch)
        .onConflictDoUpdate({
          target: registerProducts.id,
          set: Object.fromEntries(["name", "registrationNo", "registrationKey", "kind", "holder", "substances", "authorisedUntil", "saleUntil", "useUntil", "withdrawnOn", "unit", "labelUrl", "search"].map((k) => [k, sql.raw(`excluded.${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`)])),
        }),
    );
    await tx
      .update(registerProducts)
      .set({ withdrawnOn: dataDate })
      .where(and(isNull(registerProducts.withdrawnOn), notInArray(registerProducts.id, ids)));
    const positions = new Map<string, number>();
    async function* useRows() {
      for await (const u of records(uses, USES)) {
        const id = sorId(u.id_sor);
        const crops = str(u.uprawa);
        if (!id || !crops || !seen.has(id)) continue;
        const position = positions.get(id) ?? 0;
        positions.set(id, position + 1);
        const dose = str(u.dawka);
        const parsed = parseLabelDose(dose);
        const group = Number(u.grupa);
        yield {
          productId: id,
          position,
          crops,
          pests: str(u.agrofag),
          dose,
          maxDose: parsed?.maxDose ?? null,
          doseUnit: parsed?.unit ?? null,
          timing: str(u.termin),
          method: str(u.metody_stosowania),
          grp: Number.isInteger(group) && group > 0 ? group : null,
          minorUse: Number(u.maloobszarowe) === 1 || foldText(String(u.maloobszarowe ?? "")) === "tak",
          combined: str(u.laczne_stosowanie),
        } satisfies typeof registerUses.$inferInsert;
      }
    }
    const useCount = await insertInBatches(useRows(), 500, (batch) => tx.insert(registerUses).values(batch));
    const state = { dataDate, loadedAt: new Date(), checkedAt: new Date(), error: null, products: products.length, uses: useCount };
    await tx
      .insert(registerState)
      .values({ id: STATE_ID, ...state })
      .onConflictDoUpdate({ target: registerState.id, set: state });
  });
  return { products: products.length };
}

let running: Promise<unknown> | null = null;

/**
 * Checks dane.gov.pl for a newer register and loads it. Answers what happened; never throws (a failure is recorded in
 * `register_state.error` and logged). Calls made while one runs wait for it.
 */
export function syncRegister(log: Log = silent): Promise<{ result: "loaded" | "current" | "failed"; dataDate: string | null }> {
  running ??= (async () => {
    const [state] = await db.select().from(registerState).where(eq(registerState.id, STATE_ID));
    try {
      const latest = await latestRegister();
      if (state?.dataDate && state.dataDate >= latest.dataDate) {
        await db.update(registerState).set({ checkedAt: new Date(), error: null }).where(eq(registerState.id, STATE_ID));
        return { result: "current" as const, dataDate: state.dataDate };
      }
      const basic = (await download(latest.basicUrl, "buffer")) as Buffer;
      const uses = (await download(latest.usesUrl, "buffer")) as Buffer;
      const { products } = await importRegister(latest.dataDate, basic, uses);
      log.info(`Plant protection register of ${latest.dataDate} loaded: ${products} products`);
      return { result: "loaded" as const, dataDate: latest.dataDate };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      log.warn(`Plant protection register not updated: ${error}`);
      await db
        .insert(registerState)
        .values({ id: STATE_ID, checkedAt: new Date(), error })
        .onConflictDoUpdate({ target: registerState.id, set: { checkedAt: new Date(), error } });
      return { result: "failed" as const, dataDate: state?.dataDate ?? null };
    }
  })().finally(() => (running = null));
  return running as ReturnType<typeof syncRegister>;
}

/**
 * Starts the checks: `SOR_SYNC_DELAY_MS` after start (default 30 s, so start-up is not slowed), then every
 * `SOR_SYNC_HOURS` (default 6). `SOR_SYNC=off` turns them off.
 */
export function startRegisterSync(log: Log) {
  if (process.env.SOR_SYNC === "off") return;
  const delay = Number(process.env.SOR_SYNC_DELAY_MS ?? 30_000);
  const every = Number(process.env.SOR_SYNC_HOURS ?? 6) * 3_600_000;
  setTimeout(() => void syncRegister(log), Number.isFinite(delay) ? delay : 30_000).unref();
  setInterval(() => void syncRegister(log), Number.isFinite(every) && every > 0 ? every : 6 * 3_600_000).unref();
}
