import { eq, sql } from "drizzle-orm";
import type { Tx } from "../../db/client.js";
import { organizations } from "../../db/schema.js";

/**
 * The next ticket number of a farm (the 12 in "GZD-12"). Call it inside the transaction that inserts the ticket:
 * the row lock on the organization serialises numbering per tenant, so two tickets never get the same number.
 */
export async function nextTicketNumber(tx: Tx, orgId: string): Promise<number> {
  const [seq] = await tx
    .update(organizations)
    .set({ ticketSeq: sql`${organizations.ticketSeq} + 1` })
    .where(eq(organizations.id, orgId))
    .returning({ number: organizations.ticketSeq });
  return seq.number;
}
