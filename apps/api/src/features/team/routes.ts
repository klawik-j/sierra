import { randomUUID } from "node:crypto";
import { and, count, desc, eq, gt, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { acceptInviteInput, invitationInput, manageableRoles, memberCreateInput, memberPasswordInput, memberUpdateInput, type Role } from "@sierra/shared";
import { db } from "../../db/client.js";
import { invitations, memberships, organizations, sessions, users } from "../../db/schema.js";
import { createSession, hashPassword, token, userFromRequest } from "../../core/session.js";
import { pickPresent, requireCap } from "../../core/context.js";
import { badRequest, forbidden, HttpError, notFound } from "../../core/errors.js";
import { createUser } from "../auth/index.js";
import { orgRoute, rootRoute } from "../../core/route.js";

const INVITE_DAYS = 14;

async function activeOwnerCount(orgId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, "owner"), eq(memberships.active, true)));
  return row?.n ?? 0;
}

async function liveInvitation(tokenValue: string) {
  const [row] = await db
    .select()
    .from(invitations)
    .where(and(eq(invitations.token, tokenValue), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())));
  if (!row) throw new HttpError(404, "invite_invalid", "This invitation is no longer valid");
  return row;
}

/** Who belongs to the farm and in which role. */
async function memberRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /members", async (req) => {
    requireCap(req, "members.manage");
    const body = memberCreateInput.parse(req.body);
    if (!manageableRoles(req.org.role).includes(body.role)) throw forbidden("You cannot grant this role");
    const orgId = req.org.id;
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email));
    if (existing) {
      const [member] = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, existing.id)));
      if (member) throw new HttpError(409, "already_member", "This person is already a member");
      // Existing account joins the farm; their own name and password stay untouched.
      await db.insert(memberships).values({ orgId, userId: existing.id, role: body.role });
      return { userId: existing.id };
    }
    const userId = await db.transaction(async (tx) => {
      const id = await createUser(tx, { ...body, locale: req.user.locale });
      await tx.insert(memberships).values({ orgId, userId: id, role: body.role });
      return id;
    });
    return { userId };
  });

  orgRoute(app, "PATCH /members/:id", async (req) => {
    requireCap(req, "members.manage");
    const patch = pickPresent(memberUpdateInput.partial().parse(req.body), req.body);
    const orgId = req.org.id;
    const [target] = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, req.params.id)));
    if (!target) throw notFound("Member");
    const grantable = manageableRoles(req.org.role);
    if (!grantable.includes(target.role as Role) || (patch.role && !grantable.includes(patch.role))) throw forbidden("You cannot change this member");
    const losesOwner = target.role === "owner" && target.active && ((patch.role && patch.role !== "owner") || patch.active === false);
    if (losesOwner && (await activeOwnerCount(orgId)) <= 1) throw badRequest("last_owner", "The farm must keep at least one owner");
    if (Object.keys(patch).length) {
      await db
        .update(memberships)
        .set(patch)
        .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, target.userId)));
    }
    return { ok: true };
  });

  /**
   * No e-mail delivery yet, so a manager can set a temporary password for someone who forgot theirs.
   * Refused for accounts that also belong to another farm: one tenant must never be able to take over
   * an identity that another tenant relies on.
   */
  orgRoute(app, "POST /members/:id/password", async (req) => {
    requireCap(req, "members.manage");
    const body = memberPasswordInput.parse(req.body);
    const orgId = req.org.id;
    const all = await db.select({ orgId: memberships.orgId, role: memberships.role }).from(memberships).where(eq(memberships.userId, req.params.id));
    const target = all.find((m) => m.orgId === orgId);
    if (!target) throw notFound("Member");
    if (!manageableRoles(req.org.role).includes(target.role as Role)) throw forbidden("You cannot change this member");
    if (req.params.id === req.user.id) throw badRequest("validation", "Change your own password in Settings");
    if (all.length > 1) throw new HttpError(409, "multi_farm_account", "This account also belongs to another farm; its owner must change the password themselves");
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: await hashPassword(body.password) }).where(eq(users.id, req.params.id));
      await tx.delete(sessions).where(eq(sessions.userId, req.params.id));
    });
    return { ok: true };
  });
}

/** Invitation links: managed inside the farm, opened and accepted from outside it. */
async function invitationRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /invitations", async (req) => {
    requireCap(req, "members.manage");
    const rows = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.orgId, req.org.id), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
      .orderBy(desc(invitations.createdAt));
    return rows.map((r) => ({ id: r.id, token: r.token, email: r.email, role: r.role as Role, expiresAt: r.expiresAt.toISOString(), createdAt: r.createdAt.toISOString() }));
  });

  orgRoute(app, "POST /invitations", async (req) => {
    requireCap(req, "members.manage");
    const body = invitationInput.parse(req.body);
    if (!manageableRoles(req.org.role).includes(body.role)) throw forbidden("You cannot grant this role");
    const row = { id: randomUUID(), orgId: req.org.id, token: token(24), email: body.email, role: body.role, invitedBy: req.user.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5) };
    await db.insert(invitations).values(row);
    return { id: row.id, token: row.token };
  });

  orgRoute(app, "DELETE /invitations/:id", async (req) => {
    requireCap(req, "members.manage");
    await db.delete(invitations).where(and(eq(invitations.id, req.params.id), eq(invitations.orgId, req.org.id)));
    return { ok: true };
  });

  // Public: the token itself is the secret.
  rootRoute(app, "GET /api/invitations/:token", async (req) => {
    const inv = await liveInvitation(req.params.token);
    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, inv.orgId));
    const [inviter] = inv.invitedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, inv.invitedBy)) : [];
    return { orgName: org.name, role: inv.role as Role, email: inv.email, invitedBy: inviter?.name ?? null };
  });

  const acceptLimit = { config: { rateLimit: { max: Number(process.env.AUTH_RATE_LIMIT || 20), timeWindow: "1 minute" } } };
  rootRoute(app, "POST /api/invitations/:token/accept", acceptLimit, async (req, reply) => {
    const inv = await liveInvitation(req.params.token);
    const current = await userFromRequest(req);
    let userId: string;
    if (current) {
      userId = current.id;
    } else {
      const body = acceptInviteInput.parse(req.body);
      const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email));
      if (taken) throw new HttpError(409, "email_taken", "An account with this e-mail already exists. Sign in first, then open the invitation link again.");
      userId = await createUser(db, body);
    }
    await db.transaction(async (tx) => {
      // A previously removed member who is invited again is simply re-activated.
      await tx
        .insert(memberships)
        .values({ orgId: inv.orgId, userId, role: inv.role })
        .onConflictDoUpdate({ target: [memberships.orgId, memberships.userId], set: { active: true } });
      await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, inv.id));
    });
    if (!current) await createSession(reply, userId);
    return { orgId: inv.orgId };
  });
}

/** Everything about who belongs to the farm. */
export async function teamRoutes(app: FastifyInstance) {
  await memberRoutes(app);
  await invitationRoutes(app);
}
