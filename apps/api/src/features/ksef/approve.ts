import { randomUUID } from "node:crypto";
import { and, count, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  changedAmounts,
  changedCost,
  ksefApproveInput,
  ksefCorrectionKinds,
  lineKey,
  planCorrection,
  purchaseQuantity,
  workSeason,
  type KsefInvoiceKind,
  type ProductUnit,
} from "@sierra/shared";
import { db } from "../../db/client.js";
import { costs, ksefInvoiceLines, ksefInvoices, ksefMappings, products, purchaseLines, purchases } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { badRequest, HttpError } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { assertContactIds } from "../contacts/index.js";
import { findInvoice, lineRows } from "./invoices.js";

/*
 * Turning an invoice into the farm's records. Approving makes one purchase (`source` "ksef", `sourceRef` the KSeF
 * number) of the lines that are products, a cost per line that is a cost, and remembers each decision for the seller's
 * next invoices. A correction changes what its original became instead. Reopening takes it all back.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type LineRow = typeof ksefInvoiceLines.$inferSelect;
type InvoiceRow = typeof ksefInvoices.$inferSelect;
type Decision = ReturnType<typeof ksefApproveInput.parse>["lines"][number];

/** The day a purchase or cost of the invoice is recorded on: the delivery day when the invoice gives one, else its issue day. */
const documentDay = (inv: InvoiceRow) => inv.deliveryDate ?? inv.issueDate;

/** Products named by decisions, of the farm and live, with their units. */
async function productUnits(orgId: string, decisions: Decision[]) {
  const ids = [...new Set(decisions.flatMap((d) => (d.action === "product" ? [d.productId] : [])))];
  const rows = ids.length ? await db.select({ id: products.id, unit: products.unit, deletedAt: products.deletedAt }).from(products).where(and(eq(products.orgId, orgId), inArray(products.id, ids))) : [];
  if (rows.length !== ids.length || rows.some((r) => r.deletedAt)) throw badRequest("invalid_reference", "Unknown product");
  return new Map(rows.map((r) => [r.id, r.unit as ProductUnit]));
}

interface Planned {
  line: { id: string; description: string; quantity: number | null; unit: string | null; netAmount: number; grossAmount: number; vatRate: string | null };
  decision: Decision;
  quantity?: { quantity: number; unit: ProductUnit };
}

/** Checks each decision against its line: a product line needs a quantity it can be counted in; nothing below zero. */
function plan(lines: Planned["line"][], decisions: Decision[], units: Map<string, ProductUnit>): Planned[] {
  return lines.map((line) => {
    const decision = decisions.find((d) => d.lineId === line.id)!;
    if (decision.action === "ignore") return { line, decision };
    if (line.netAmount < 0 || line.grossAmount < 0) throw badRequest("ksef_line_negative", `Line "${line.description}" takes money off; it can only be left out`);
    if (decision.action === "cost") return { line, decision };
    const pack = decision.packSize && decision.packUnit ? { size: decision.packSize, unit: decision.packUnit } : null;
    const quantity = purchaseQuantity(line, units.get(decision.productId)!, pack);
    if (!quantity) throw badRequest("ksef_line_quantity", `Line "${line.description}" needs a pack size in the product's unit`);
    return { line, decision, quantity };
  });
}

/** Writes the planned lines: purchase lines into `purchaseId` (made when missing), costs; returns where each line went. */
async function record(tx: Tx, orgId: string, userId: string, inv: InvoiceRow, contactId: string | null, planned: Planned[], purchaseId: string | null) {
  const products = planned.filter((p) => p.decision.action === "product");
  if (products.length && !purchaseId) {
    purchaseId = randomUUID();
    await tx.insert(purchases).values({ id: purchaseId, orgId, date: documentDay(inv), counterparty: inv.sellerName, contactId, documentNo: inv.number, source: "ksef", sourceRef: inv.ksefNumber, createdBy: userId });
  }
  const [{ n: had } = { n: 0 }] = purchaseId ? await tx.select({ n: count() }).from(purchaseLines).where(eq(purchaseLines.purchaseId, purchaseId)) : [];
  const out = new Map<string, { purchaseLineId: string | null; costId: string | null }>();
  for (const [k, p] of products.entries()) {
    const id = randomUUID();
    await tx.insert(purchaseLines).values({
      id,
      orgId,
      purchaseId: purchaseId!,
      position: had + k,
      productId: (p.decision as Extract<Decision, { action: "product" }>).productId,
      description: p.line.description.slice(0, 300) || null,
      quantity: p.quantity!.quantity,
      unit: p.quantity!.unit,
      netAmount: p.line.netAmount,
      vatRate: p.line.vatRate,
      grossAmount: p.line.grossAmount,
    });
    out.set(p.line.id, { purchaseLineId: id, costId: null });
  }
  for (const p of planned) {
    if (p.decision.action !== "cost") continue;
    const id = randomUUID();
    const day = documentDay(inv);
    await tx.insert(costs).values({
      id,
      orgId,
      category: p.decision.category,
      date: day,
      season: workSeason(day),
      description: p.line.description.slice(0, 300) || null,
      counterparty: inv.sellerName,
      contactId,
      documentNo: inv.number,
      netAmount: p.line.netAmount,
      vatRate: p.line.vatRate,
      grossAmount: p.line.grossAmount,
      notes: `KSeF ${inv.ksefNumber}`,
      createdBy: userId,
    });
    out.set(p.line.id, { purchaseLineId: null, costId: id });
  }
  for (const p of planned) {
    const d = p.decision;
    await tx
      .update(ksefInvoiceLines)
      .set({
        action: d.action,
        productId: d.action === "product" ? d.productId : null,
        packSize: d.action === "product" ? d.packSize : null,
        packUnit: d.action === "product" ? d.packUnit : null,
        costCategory: d.action === "cost" ? d.category : null,
        ...(out.get(p.line.id) ?? { purchaseLineId: null, costId: null }),
      })
      .where(eq(ksefInvoiceLines.id, p.line.id));
  }
  return purchaseId;
}

async function remember(tx: Tx, orgId: string, inv: InvoiceRow, planned: Planned[]) {
  for (const { line, decision: d } of planned) {
    const key = lineKey(line.description);
    if (!key) continue;
    const values = {
      action: d.action,
      productId: d.action === "product" ? d.productId : null,
      packSize: d.action === "product" ? d.packSize : null,
      packUnit: d.action === "product" ? d.packUnit : null,
      costCategory: d.action === "cost" ? d.category : null,
      updatedAt: new Date(),
    };
    await tx
      .insert(ksefMappings)
      .values({ orgId, sellerNip: inv.sellerNip ?? "", lineKey: key, ...values })
      .onConflictDoUpdate({ target: [ksefMappings.orgId, ksefMappings.sellerNip, ksefMappings.lineKey], set: values });
  }
}

const isCorrection = (inv: InvoiceRow) => ksefCorrectionKinds.includes(inv.kind as KsefInvoiceKind);

/** Applies a correction to what its original became, and records its new items (`planned`). */
async function applyCorrection(tx: Tx, orgId: string, userId: string, inv: InvoiceRow, original: InvoiceRow, originalLines: LineRow[], changes: Map<string, { quantity: number; netAmount: number; grossAmount: number }>, contactId: string | null, planned: Planned[]) {
  try {
    for (const [lineId, change] of changes) {
      const line = originalLines.find((l) => l.id === lineId)!;
      if (line.action === "product" && line.purchaseLineId) {
        const [pl] = await tx.select().from(purchaseLines).where(eq(purchaseLines.id, line.purchaseLineId));
        if (!pl) continue;
        const next = changedAmounts(pl, line.quantity, change);
        if (next) await tx.update(purchaseLines).set(next).where(eq(purchaseLines.id, pl.id));
        else await tx.delete(purchaseLines).where(eq(purchaseLines.id, pl.id));
      } else if (line.action === "cost" && line.costId) {
        const [cost] = await tx.select().from(costs).where(eq(costs.id, line.costId));
        if (!cost) continue;
        const next = changedCost(cost, change);
        if (next) await tx.update(costs).set({ ...next, updatedAt: new Date() }).where(eq(costs.id, cost.id));
        else await tx.delete(costs).where(eq(costs.id, cost.id));
      }
    }
  } catch (err) {
    if (err instanceof RangeError) throw new HttpError(409, "ksef_correction_invalid", err.message);
    throw err;
  }
  const purchaseId = await record(tx, orgId, userId, inv, contactId, planned, original.purchaseId);
  if (!purchaseId) return null;
  const [left] = await tx.select({ n: count() }).from(purchaseLines).where(eq(purchaseLines.purchaseId, purchaseId));
  // A correction that takes everything back leaves no purchase.
  if (!left?.n) {
    await tx.delete(purchases).where(eq(purchases.id, purchaseId));
    return null;
  }
  await tx.update(purchases).set({ updatedAt: new Date() }).where(eq(purchases.id, purchaseId));
  return purchaseId;
}

export async function approveRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /ksef/invoices/:id/approve", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const inv = await findInvoice(orgId, req.params.id);
    if (inv.status !== "new") throw new HttpError(409, "ksef_already_decided", "The invoice was decided on already");
    if (inv.readError) throw new HttpError(409, "ksef_unreadable", "The invoice cannot be read; it can only be left out");
    if (inv.currency !== "PLN") throw new HttpError(409, "ksef_currency", "Only invoices in złoty can be approved");
    const body = ksefApproveInput.parse(req.body);
    if (body.contactId) await assertContactIds(orgId, [body.contactId]);
    const lines = await lineRows(orgId, [inv.id]);
    const units = await productUnits(orgId, body.lines);

    let original: InvoiceRow | undefined;
    let originalLines: LineRow[] = [];
    let changes = new Map<string, { quantity: number; netAmount: number; grossAmount: number }>();
    // The lines to decide on: every line of an invoice; of a correction, the items that match no line of its original.
    let toDecide: Planned["line"][] = lines;
    if (isCorrection(inv)) {
      [original] = inv.corrects
        ? await db
            .select()
            .from(ksefInvoices)
            .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.ksefNumber, inv.corrects)))
        : [];
      if (original?.status !== "approved") throw new HttpError(409, "ksef_original_not_approved", "Approve the corrected invoice first");
      originalLines = await lineRows(orgId, [original.id]);
      const correction = planCorrection(originalLines, lines);
      changes = correction.changes;
      toDecide = correction.unmatched.map((g) => {
        const lead = lines.find((l) => l.id === g.rowId)!;
        return { id: g.rowId, description: g.description, quantity: g.quantity, unit: lead.unit, netAmount: g.netAmount, grossAmount: g.grossAmount, vatRate: lead.vatRate };
      });
    }
    const wanted = new Set(toDecide.map((l) => l.id));
    if (body.lines.some((d) => !wanted.has(d.lineId))) throw badRequest("invalid_reference", "Unknown line");
    if (toDecide.some((l) => !body.lines.some((d) => d.lineId === l.id))) throw badRequest("ksef_line_undecided", "Every line needs a decision");
    const planned = plan(toDecide, body.lines, units);

    await db.transaction(async (tx) => {
      const purchaseId = original
        ? await applyCorrection(tx, orgId, req.user.id, inv, original, originalLines, changes, body.contactId, planned)
        : await record(tx, orgId, req.user.id, inv, body.contactId, planned, null);
      await tx
        .update(ksefInvoices)
        .set({ status: "approved", purchaseId, decidedBy: req.user.id, decidedAt: new Date() })
        .where(eq(ksefInvoices.id, inv.id));
      if (original && purchaseId !== original.purchaseId) await tx.update(ksefInvoices).set({ purchaseId }).where(eq(ksefInvoices.id, original.id));
      if (body.remember) await remember(tx, orgId, inv, planned);
    });
    return { ok: true as const };
  });

  orgRoute(app, "POST /ksef/invoices/:id/ignore", async (req) => {
    requireCap(req, "economics.manage");
    const inv = await findInvoice(req.org.id, req.params.id);
    if (inv.status !== "new") throw new HttpError(409, "ksef_already_decided", "The invoice was decided on already");
    await db.update(ksefInvoices).set({ status: "ignored", decidedBy: req.user.id, decidedAt: new Date() }).where(eq(ksefInvoices.id, inv.id));
    return { ok: true as const };
  });

  orgRoute(app, "POST /ksef/invoices/:id/reopen", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const inv = await findInvoice(orgId, req.params.id);
    if (inv.status === "approved") {
      if (isCorrection(inv)) throw new HttpError(409, "ksef_correction_final", "An approved correction cannot be taken back");
      const [corrected] = await db
        .select({ n: count() })
        .from(ksefInvoices)
        .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.corrects, inv.ksefNumber), eq(ksefInvoices.status, "approved")));
      if (corrected?.n) throw new HttpError(409, "ksef_corrected", "A correction of this invoice was approved");
    }
    const lines = await lineRows(orgId, [inv.id]);
    await db.transaction(async (tx) => {
      const costIds = lines.flatMap((l) => (l.costId ? [l.costId] : []));
      if (costIds.length) await tx.delete(costs).where(and(eq(costs.orgId, orgId), inArray(costs.id, costIds)));
      if (inv.purchaseId) await tx.delete(purchases).where(and(eq(purchases.orgId, orgId), eq(purchases.id, inv.purchaseId)));
      await tx
        .update(ksefInvoiceLines)
        .set({ action: null, productId: null, packSize: null, packUnit: null, costCategory: null, purchaseLineId: null, costId: null })
        .where(eq(ksefInvoiceLines.invoiceId, inv.id));
      await tx.update(ksefInvoices).set({ status: "new", purchaseId: null, decidedBy: null, decidedAt: null }).where(eq(ksefInvoices.id, inv.id));
    });
    return { ok: true as const };
  });
}
