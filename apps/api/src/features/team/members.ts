import { and, asc, eq } from "drizzle-orm";
import type { MemberDto, Role } from "@sierra/shared";
import { db } from "../../db/client.js";
import { memberships, users } from "../../db/schema.js";

export async function listMembers(orgId: string): Promise<MemberDto[]> {
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email, phone: users.phone, role: memberships.role, active: memberships.active })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, orgId))
    .orderBy(asc(users.name));
  return rows.map((r) => ({ ...r, role: r.role as Role }));
}

/** User ids of all active members of the organization. */
export async function activeMemberIds(orgId: string) {
  const rows = await db.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.active, true)));
  return new Set(rows.map((r) => r.userId));
}
