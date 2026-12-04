import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { KsefParseError, parseFa, type FaInvoice } from "@sierra/shared";
import { db } from "../../db/client.js";
import { ksefConnections, ksefInvoiceLines, ksefInvoices } from "../../db/schema.js";
import { needsReseal, seal, SecretsError, unseal } from "../../core/secrets.js";
import { ksefConfig } from "./config.js";
import { exportPurchases, KsefError, signIn, signOut, TOKEN_ERRORS, tokenValidTo, type ExportPackage, type Session } from "./client.js";
import { downloadPackage, zipFileEntries } from "./package.js";

/*
 * Downloading a farm's purchase invoices: one farm at a time (a queue in this process), each sync signing in with the
 * farm's token, exporting what KSeF stored since the farm's High Water Mark in windows of at most a month, and keeping
 * each invoice once (by KSeF number). The daily run puts every connected farm in the queue.
 */

type Log = { info: (msg: string) => void; warn: (msg: string) => void; error: (msg: string) => void };
type Connection = typeof ksefConnections.$inferSelect;

const queue: string[] = [];
let running: Promise<void> | null = null;
let log: Log = { info: () => undefined, warn: () => undefined, error: () => undefined };

let current: string | null = null;

/** Whether a farm's sync runs or waits its turn. */
export const isSyncing = (orgId: string) => queue.includes(orgId) || current === orgId;

/** Puts a farm in the queue (once) and starts the worker if it is idle. */
export function enqueueSync(orgId: string) {
  if (!isSyncing(orgId)) queue.push(orgId);
  running ??= (async () => {
    while (queue.length) {
      current = queue.shift()!;
      try {
        await syncFarm(current);
      } catch (err) {
        log.error(`KSeF sync of ${current} failed: ${(err as Error).message}`);
      }
      current = null;
    }
    running = null;
  })();
}

/** Resolves when the queue is empty (tests wait for it). */
export const syncIdle = async () => {
  while (running) await running;
};

export const sealToken = (orgId: string, token: string) => {
  const sealed = seal(token, `ksef:${orgId}`);
  return { tokenCipher: sealed.cipher, tokenNonce: sealed.nonce, tokenKeyId: sealed.keyId };
};

const openToken = (c: Connection) => unseal({ cipher: c.tokenCipher, nonce: c.tokenNonce, keyId: c.tokenKeyId }, `ksef:${c.orgId}`);

export const baseOf = (environment: string) => ksefConfig().urls[environment === "test" ? "test" : "prod"];

async function update(orgId: string, values: Partial<Connection>) {
  await db
    .update(ksefConnections)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(ksefConnections.orgId, orgId));
}

const MONTH = 31 * 864e5;

/** The start of a farm's first day in the server's time zone (the farm's). */
const startOf = (day: string) => new Date(`${day}T00:00:00`);

export interface SyncResult {
  result: "synced" | "not_connected" | "failed";
  imported: number;
  error?: string;
}

/** One sync of one farm, now. Every outcome is written to the connection; only unexpected errors throw. */
export async function syncFarm(orgId: string): Promise<SyncResult> {
  const [conn] = await db.select().from(ksefConnections).where(eq(ksefConnections.orgId, orgId));
  if (!conn) return { result: "not_connected", imported: 0 };
  await update(orgId, { lastSyncAt: new Date() });
  let session: Session | null = null;
  let imported = 0;
  try {
    let token: string;
    try {
      token = openToken(conn);
    } catch (err) {
      if (err instanceof SecretsError) throw new KsefError("ksef_secrets_lost", "The token cannot be opened any more");
      throw err;
    }
    session = await signIn(baseOf(conn.environment), conn.nip, token);
    if (needsReseal({ keyId: conn.tokenKeyId })) await update(orgId, sealToken(orgId, token));
    if (!conn.tokenValidTo) {
      const validTo = await tokenValidTo(session, conn.tokenRef);
      if (validTo) await update(orgId, { tokenValidTo: validTo });
    }
    const { maxExports, maxPackageBytes } = ksefConfig();
    let from = conn.hwm ?? startOf(conn.syncFrom);
    for (let n = 0; n < maxExports; n++) {
      // A backfill goes a month at a time, so no package is large; the last window runs up to KSeF's High Water Mark.
      const to = Date.now() - from.getTime() > MONTH ? new Date(from.getTime() + MONTH) : null;
      const exported = await exportPurchases(session, from, to);
      if (!exported.package) break;
      imported += await importPackage(orgId, conn.environment, exported.package, exported.key, exported.iv, maxPackageBytes);
      const pkg = exported.package;
      const hwm = pkg.permanentStorageHwmDate ? new Date(pkg.permanentStorageHwmDate) : null;
      // Where the next export starts: after a cut package, its last invoice; after a whole month below the High Water
      // Mark, the month's end; otherwise the High Water Mark, and the sync is done.
      let next: Date;
      if (pkg.isTruncated && pkg.lastPermanentStorageDate) next = new Date(pkg.lastPermanentStorageDate);
      else if (to && (!hwm || to <= hwm)) next = to;
      else next = hwm ?? from;
      const more = pkg.isTruncated || (to !== null && next.getTime() === to.getTime());
      if (next > from) {
        from = next;
        await update(orgId, { hwm: from });
      }
      if (!more) break;
    }
    await update(orgId, { state: "ok", error: null, errorDetail: null, lastSyncCount: imported });
    log.info(`KSeF sync of ${orgId}: ${imported} new invoice(s)`);
    return { result: "synced", imported };
  } catch (err) {
    if (!(err instanceof KsefError)) throw err;
    await update(orgId, { state: TOKEN_ERRORS.has(err.code) || err.code === "ksef_secrets_lost" ? "reconnect" : "error", error: err.code, errorDetail: err.detail ?? err.message.slice(0, 500), lastSyncCount: imported || null });
    log.warn(`KSeF sync of ${orgId} failed: ${err.code} ${err.message}`);
    return { result: "failed", imported, error: err.code };
  } finally {
    if (session) await signOut(session);
  }
}

interface Metadata {
  ksefNumber: string;
  invoiceNumber?: string;
  issueDate?: string;
  permanentStorageDate?: string;
  seller?: { nip?: string; name?: string };
  buyer?: { identifier?: { value?: string }; name?: string };
  netAmount?: number;
  vatAmount?: number;
  grossAmount?: number;
  currency?: string;
}

const toGrosze = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) : 0);

/** Reads a package entry by entry and keeps every invoice the farm does not have yet; returns how many were new. */
async function importPackage(orgId: string, environment: string, pkg: ExportPackage, key: Buffer, iv: Buffer, maxBytes: number) {
  // An export with nothing in it has no parts at all.
  if (!pkg.parts.length) return 0;
  const { file, dispose } = await downloadPackage(pkg, key, iv, maxBytes);
  try {
    const { entries, close } = await zipFileEntries(file);
    try {
      const metaEntry = entries.find((e) => e.name === "_metadata.json");
      const metadata = new Map<string, Metadata>();
      if (metaEntry) {
        const parsed = JSON.parse((await metaEntry.read()).toString("utf8")) as { invoices?: Metadata[] };
        for (const m of parsed.invoices ?? []) metadata.set(m.ksefNumber, m);
      }
      const files = entries.filter((e) => e.name.toLowerCase().endsWith(".xml"));
      const numbers = files.map((e) => e.name.replace(/\.xml$/i, ""));
      const known = new Set<string>();
      for (let i = 0; i < numbers.length; i += 500) {
        const rows = await db
          .select({ n: ksefInvoices.ksefNumber })
          .from(ksefInvoices)
          .where(and(eq(ksefInvoices.orgId, orgId), inArray(ksefInvoices.ksefNumber, numbers.slice(i, i + 500))));
        for (const r of rows) known.add(r.n);
      }
      let added = 0;
      for (const entry of files) {
        const ksefNumber = entry.name.replace(/\.xml$/i, "");
        if (known.has(ksefNumber)) continue;
        known.add(ksefNumber);
        const xml = (await entry.read()).toString("utf8");
        if (await saveInvoice(orgId, environment, ksefNumber, xml, metadata.get(ksefNumber))) added++;
      }
      return added;
    } finally {
      await close();
    }
  } finally {
    await dispose();
  }
}

async function saveInvoice(orgId: string, environment: string, ksefNumber: string, xml: string, meta: Metadata | undefined) {
  let fa: FaInvoice | null = null;
  let readError: string | null = null;
  try {
    fa = parseFa(xml);
  } catch (err) {
    if (!(err instanceof KsefParseError)) throw err;
    readError = err.message.slice(0, 300);
  }
  const id = randomUUID();
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(ksefInvoices)
      .values({
        id,
        orgId,
        ksefNumber,
        environment,
        kind: fa?.kind ?? "other",
        number: fa?.number ?? meta?.invoiceNumber ?? ksefNumber,
        issueDate: fa?.issueDate ?? meta?.issueDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
        deliveryDate: fa?.deliveryDate ?? null,
        sellerNip: fa?.seller.nip ?? meta?.seller?.nip ?? null,
        sellerName: fa?.seller.name ?? meta?.seller?.name ?? null,
        buyerNip: fa?.buyer.nip ?? meta?.buyer?.identifier?.value ?? null,
        buyerName: fa?.buyer.name ?? meta?.buyer?.name ?? null,
        currency: fa?.currency ?? meta?.currency ?? "PLN",
        netAmount: fa ? fa.netTotal : toGrosze(meta?.netAmount),
        vatAmount: fa ? fa.vatTotal : toGrosze(meta?.vatAmount),
        grossAmount: fa ? fa.grossTotal : toGrosze(meta?.grossAmount),
        corrects: fa?.corrects[0]?.ksefNumber ?? null,
        correctionReason: fa?.correctionReason ?? null,
        readError,
        permanentStorageAt: meta?.permanentStorageDate ? new Date(meta.permanentStorageDate) : null,
        xml,
      })
      .onConflictDoNothing()
      .returning({ id: ksefInvoices.id });
    if (!inserted.length) return false;
    if (fa?.lines.length) {
      await tx.insert(ksefInvoiceLines).values(
        fa.lines.map((l) => ({
          id: randomUUID(),
          orgId,
          invoiceId: id,
          position: l.position,
          description: l.description,
          code: l.code,
          unit: l.unit,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          netAmount: l.netAmount,
          grossAmount: l.grossAmount,
          vatRate: l.vatRate,
          before: l.before,
        })),
      );
    }
    return true;
  });
}

/** Starts the daily sync: every hour, farms whose last sync is a day old join the queue, one at a time. */
export function startKsefSync(logger: Log) {
  log = logger;
  const { autoSync, syncEveryMs, syncDelayMs } = ksefConfig();
  if (!autoSync) return;
  const tick = async () => {
    try {
      const due = await db
        .select({ orgId: ksefConnections.orgId })
        .from(ksefConnections)
        .where(and(ne(ksefConnections.state, "reconnect"), or(isNull(ksefConnections.lastSyncAt), lt(ksefConnections.lastSyncAt, new Date(Date.now() - syncEveryMs)))));
      for (const d of due) enqueueSync(d.orgId);
    } catch (err) {
      log.error(`KSeF daily sync: ${(err as Error).message}`);
    }
  };
  setTimeout(() => void tick(), syncDelayMs).unref();
  setInterval(() => void tick(), 3_600_000).unref();
}
