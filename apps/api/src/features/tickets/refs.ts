import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { categories } from "../../db/schema.js";
import { badRequest } from "../../core/errors.js";
import { activeMemberIds } from "../team/index.js";

export async function assertMembers(orgId: string, userIds: string[]) {
  if (!userIds.length) return;
  const active = await activeMemberIds(orgId);
  if (userIds.some((u) => !active.has(u))) throw badRequest("invalid_reference", "Unknown or inactive member");
}

export async function assertCategory(orgId: string, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.orgId, orgId)));
  if (!row) throw badRequest("invalid_reference", "Unknown category");
}
