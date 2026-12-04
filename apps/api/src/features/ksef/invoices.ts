import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/client.js";
import { ksefInvoiceLines, ksefInvoices } from "../../db/schema.js";
import { notFound } from "../../core/errors.js";

type LineRow = typeof ksefInvoiceLines.$inferSelect;

export async function findInvoice(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(ksefInvoices)
    .where(and(eq(ksefInvoices.orgId, orgId), eq(ksefInvoices.id, id)));
  if (!row) throw notFound("Invoice");
  return row;
}

export const lineRows = (orgId: string, invoiceIds: string[]) =>
  invoiceIds.length
    ? db
        .select()
        .from(ksefInvoiceLines)
        .where(and(eq(ksefInvoiceLines.orgId, orgId), inArray(ksefInvoiceLines.invoiceId, invoiceIds)))
        .orderBy(asc(ksefInvoiceLines.position), asc(ksefInvoiceLines.id))
    : Promise.resolve([] as LineRow[]);
