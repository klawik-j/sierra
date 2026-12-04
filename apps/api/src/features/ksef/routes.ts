import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  foldText,
  ksefConnectInput,
  ksefCorrectionKinds,
  ksefInvoiceStatuses,
  planCorrection,
  suggestLine,
  tokenExpiry,
  tokenNip,
  tokenReference,
  type CostCategory,
  type KsefConnectionState,
  type KsefEnvironment,
  type KsefInvoiceDto,
  type KsefInvoiceKind,
  type KsefInvoiceStatus,
  type KsefInvoiceSummaryDto,
  type KsefLineAction,
  type KsefMapping,
  type KsefStatusDto,
  type ProductUnit,
} from "@sierra/shared";
import { db } from "../../db/client.js";
import { contacts, ksefConnections, ksefInvoiceLines, ksefInvoices, ksefMappings, products } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { HttpError } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { secretsReady } from "../../core/secrets.js";
import { registerInLines } from "../products/index.js";
import { approveRoutes } from "./approve.js";
import { ksefConfig, testAllowed } from "./config.js";
import { KsefError, signIn, signOut, TOKEN_ERRORS, tokenValidTo } from "./client.js";
import { findInvoice, lineRows } from "./invoices.js";
import { baseOf, enqueueSync, isSyncing, sealToken } from "./sync.js";

type InvoiceRow = typeof ksefInvoices.$inferSelect;

export async function statusDto(orgId: string): Promise<KsefStatusDto> {
  const [[conn], [inbox]] = await Promise.all([
    db.select().from(ksefConnections).where(eq(ksefConnections.orgId, orgId)),
    db
      .select({ n: count() })
      .from(ksefInvoices)
      .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.status, "new"))),
  ]);
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  const next = conn?.lastSyncAt ? new Date(conn.lastSyncAt.getTime() + ksefConfig().minIntervalMs) : null;
  return {
    connected: !!conn,
    secretsReady: secretsReady(),
    testAllowed: testAllowed(orgId),
    nip: conn?.nip ?? null,
    environment: (conn?.environment ?? "prod") as KsefEnvironment,
    state: (conn?.state ?? null) as KsefConnectionState | null,
    error: conn?.error ?? null,
    errorDetail: conn?.errorDetail ?? null,
    tokenValidTo: iso(conn?.tokenValidTo),
    syncFrom: conn?.syncFrom ?? null,
    syncedTo: iso(conn?.hwm),
    lastSyncAt: iso(conn?.lastSyncAt),
    lastSyncCount: conn?.lastSyncCount ?? null,
    syncing: isSyncing(orgId),
    nextSyncAt: next && next.getTime() > Date.now() ? next.toISOString() : null,
    connectedAt: iso(conn?.connectedAt),
    inbox: inbox?.n ?? 0,
  };
}

/** A refusal from KSeF as an answer to the browser: the token's fault is 400, KSeF's own trouble 502. */
function ksefHttpError(err: KsefError) {
  const status = TOKEN_ERRORS.has(err.code) ? 400 : err.code === "ksef_rate_limited" ? 429 : 502;
  return new HttpError(status, err.code, err.detail ? `${err.message}: ${err.detail}` : err.message);
}

const summaryDto = (r: InvoiceRow, lineCount: number): KsefInvoiceSummaryDto => ({
  id: r.id,
  ksefNumber: r.ksefNumber,
  environment: r.environment as KsefEnvironment,
  kind: r.kind as KsefInvoiceKind,
  number: r.number,
  issueDate: r.issueDate,
  sellerNip: r.sellerNip,
  sellerName: r.sellerName,
  currency: r.currency,
  netAmount: r.netAmount,
  vatAmount: r.vatAmount,
  grossAmount: r.grossAmount,
  status: r.status as KsefInvoiceStatus,
  lineCount,
  corrects: r.corrects,
  purchaseId: r.purchaseId,
  importedAt: r.importedAt.toISOString(),
  decidedAt: r.decidedAt?.toISOString() ?? null,
  readable: !r.readError,
});

async function mappingsOf(orgId: string): Promise<KsefMapping[]> {
  const rows = await db.select().from(ksefMappings).where(eq(ksefMappings.orgId, orgId));
  return rows.map((m) => ({
    sellerNip: m.sellerNip,
    lineKey: m.lineKey,
    action: m.action as KsefLineAction,
    productId: m.productId,
    packSize: m.packSize,
    packUnit: m.packUnit as ProductUnit | null,
    costCategory: m.costCategory as CostCategory | null,
    updatedAt: m.updatedAt.toISOString(),
  }));
}

/** The seller among the farm's contacts: a live contact whose name or company is the seller's name. */
async function sellerContact(orgId: string, sellerName: string | null) {
  if (!sellerName) return null;
  const want = foldText(sellerName).replace(/\s+/g, " ").trim();
  const rows = await db
    .select({ id: contacts.id, name: contacts.name, company: contacts.company })
    .from(contacts)
    .where(and(eq(contacts.orgId, orgId), isNull(contacts.deletedAt)));
  return rows.find((c) => [c.name, c.company].some((n) => n && foldText(n).replace(/\s+/g, " ").trim() === want))?.id ?? null;
}

async function invoiceDto(orgId: string, inv: InvoiceRow): Promise<KsefInvoiceDto> {
  const lines = await lineRows(orgId, [inv.id]);
  const isNew = inv.status === "new";
  const farmProducts = await db
    .select({ id: products.id, name: products.name, unit: products.unit, deletedAt: products.deletedAt })
    .from(products)
    .where(eq(products.orgId, orgId));
  const live = farmProducts.filter((p) => !p.deletedAt).map((p) => ({ id: p.id, name: p.name, unit: p.unit as ProductUnit }));
  const mappings = isNew ? await mappingsOf(orgId) : [];
  const register = isNew ? await registerInLines(lines.filter((l) => !l.before).map((l) => l.description)) : new Map();

  let correction: KsefInvoiceDto["correction"] = null;
  if (ksefCorrectionKinds.includes(inv.kind as KsefInvoiceKind)) {
    const [original] = inv.corrects
      ? await db
          .select()
          .from(ksefInvoices)
          .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.ksefNumber, inv.corrects)))
      : [];
    const originalLines = original ? await lineRows(orgId, [original.id]) : [];
    const plan = planCorrection(originalLines, lines);
    correction = {
      original: original ? { id: original.id, number: original.number, status: original.status as KsefInvoiceStatus } : null,
      changes: [...plan.changes].map(([lineId, c]) => {
        const l = originalLines.find((o) => o.id === lineId)!;
        return { lineId, description: l.description, action: l.action as KsefLineAction | null, unit: l.unit, ...c };
      }),
      unmatched: plan.unmatched.map((g) => ({ lineId: g.rowId, description: g.description, quantity: g.quantity, netAmount: g.netAmount, grossAmount: g.grossAmount })),
    };
  }
  const correctedBy = await db
    .select({ id: ksefInvoices.id, number: ksefInvoices.number, status: ksefInvoices.status })
    .from(ksefInvoices)
    .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.corrects, inv.ksefNumber)))
    .orderBy(asc(ksefInvoices.issueDate));
  const name = (id: string | null) => farmProducts.find((p) => p.id === id)?.name ?? null;
  return {
    ...summaryDto(inv, lines.length),
    deliveryDate: inv.deliveryDate,
    buyerNip: inv.buyerNip,
    buyerName: inv.buyerName,
    correctionReason: inv.correctionReason,
    readError: inv.readError,
    contactId: await sellerContact(orgId, inv.sellerName),
    lines: lines.map((l) => {
      // A correction's rows that change lines decided before need no decision; only its new items do.
      const decidable = correction ? correction.unmatched.some((u) => u.lineId === l.id) : !l.before;
      const suggestion = isNew && decidable && inv.currency === "PLN" ? suggestLine(l, inv.sellerNip, mappings, live, register.get(l.description) ?? null) : null;
      return {
        id: l.id,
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
        action: l.action as KsefLineAction | null,
        productId: l.productId,
        productName: name(l.productId),
        packSize: l.packSize,
        packUnit: l.packUnit as ProductUnit | null,
        costCategory: l.costCategory as CostCategory | null,
        costId: l.costId,
        suggestion: suggestion && { ...suggestion, register: suggestion.registerId ? (register.get(l.description) ?? null) : null },
      };
    }),
    correction,
    correctedBy: correctedBy.map((c) => ({ ...c, status: c.status as KsefInvoiceStatus })),
    costIds: lines.flatMap((l) => (l.costId ? [l.costId] : [])),
  };
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function connect(req: FastifyRequest) {
  requireCap(req, "org.manage");
  const orgId = req.org.id;
  const body = ksefConnectInput.parse(req.body);
  if (body.environment === "test" && !testAllowed(orgId)) throw new HttpError(403, "ksef_test_not_allowed", "This farm may not use the KSeF test environment");
  const fromToken = tokenNip(body.token);
  if (fromToken && fromToken !== body.nip) throw new HttpError(400, "ksef_token_wrong_nip", "The token was made for another NIP");
  if (body.from > today()) throw new HttpError(400, "ksef_from_future", "The first day cannot be in the future");
  if (!secretsReady()) throw new HttpError(503, "ksef_secrets_unavailable", "The server has no key to keep the token with");
  let validTo: Date | null;
  try {
    const session = await signIn(baseOf(body.environment), body.nip, body.token);
    const expiry = tokenExpiry(body.token);
    validTo = (await tokenValidTo(session, tokenReference(body.token))) ?? (expiry ? new Date(`${expiry}T23:59:59`) : null);
    await signOut(session);
  } catch (err) {
    if (err instanceof KsefError) throw ksefHttpError(err);
    throw err;
  }
  const [before] = await db.select().from(ksefConnections).where(eq(ksefConnections.orgId, orgId));
  // Reconnecting the same NIP goes on from where the last sync stopped, unless earlier invoices are asked for.
  const keep = before && before.nip === body.nip && before.environment === body.environment && body.from >= before.syncFrom;
  const values = {
    nip: body.nip,
    environment: body.environment,
    ...sealToken(orgId, body.token),
    tokenRef: tokenReference(body.token),
    tokenValidTo: validTo,
    syncFrom: keep ? before.syncFrom : body.from,
    hwm: keep ? before.hwm : null,
    state: "ok",
    error: null,
    errorDetail: null,
    lastSyncAt: null,
    connectedBy: req.user.id,
    connectedAt: new Date(),
    updatedAt: new Date(),
  };
  await db
    .insert(ksefConnections)
    .values({ orgId, ...values })
    .onConflictDoUpdate({ target: ksefConnections.orgId, set: values });
  enqueueSync(orgId);
  return statusDto(orgId);
}

export async function ksefRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /ksef", async (req) => {
    requireCap(req, "economics.manage");
    return statusDto(req.org.id);
  });

  // Each attempt signs in to KSeF.
  orgRoute(app, "PUT /ksef", { config: { rateLimit: { max: Number(process.env.KSEF_RATE_LIMIT || 10), timeWindow: "1 minute" } } }, connect);

  orgRoute(app, "DELETE /ksef", async (req) => {
    requireCap(req, "org.manage");
    const orgId = req.org.id;
    await db.transaction(async (tx) => {
      await tx.delete(ksefConnections).where(eq(ksefConnections.orgId, orgId));
      if (req.query.invoices === "all") {
        await tx.delete(ksefInvoices).where(eq(ksefInvoices.orgId, orgId));
        await tx.delete(ksefMappings).where(eq(ksefMappings.orgId, orgId));
      }
    });
    return { ok: true as const };
  });

  orgRoute(app, "POST /ksef/sync", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const [conn] = await db.select().from(ksefConnections).where(eq(ksefConnections.orgId, orgId));
    if (!conn) throw new HttpError(409, "ksef_not_connected", "KSeF is not connected");
    if (conn.state === "reconnect") throw new HttpError(409, "ksef_reconnect", "KSeF refused the token; connect again");
    if (!isSyncing(orgId) && conn.lastSyncAt && Date.now() - conn.lastSyncAt.getTime() < ksefConfig().minIntervalMs) throw new HttpError(429, "ksef_sync_too_soon", "KSeF asks for 15 minutes between downloads");
    enqueueSync(orgId);
    return statusDto(orgId);
  });

  orgRoute(app, "GET /ksef/invoices", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const status = (ksefInvoiceStatuses as readonly string[]).includes(req.query.status ?? "") ? req.query.status! : null;
    const rows = await db
      .select()
      .from(ksefInvoices)
      .where(and(eq(ksefInvoices.orgId, orgId), status ? eq(ksefInvoices.status, status) : undefined))
      .orderBy(desc(ksefInvoices.issueDate), desc(ksefInvoices.importedAt));
    const counts = rows.length
      ? await db
          .select({ id: ksefInvoiceLines.invoiceId, n: count() })
          .from(ksefInvoiceLines)
          .where(
            and(
              eq(ksefInvoiceLines.orgId, orgId),
              inArray(
                ksefInvoiceLines.invoiceId,
                rows.map((r) => r.id),
              ),
            ),
          )
          .groupBy(ksefInvoiceLines.invoiceId)
      : [];
    const n = new Map(counts.map((c) => [c.id, c.n]));
    return rows.map((r) => summaryDto(r, n.get(r.id) ?? 0));
  });

  orgRoute(app, "GET /ksef/invoices/:id", async (req) => {
    requireCap(req, "economics.manage");
    return invoiceDto(req.org.id, await findInvoice(req.org.id, req.params.id));
  });

  orgRoute(app, "GET /ksef/invoices/:id/xml", async (req) => {
    requireCap(req, "economics.manage");
    const inv = await findInvoice(req.org.id, req.params.id);
    return { fileName: `${inv.ksefNumber}.xml`, xml: inv.xml };
  });

  await approveRoutes(app);
}
