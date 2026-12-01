import { and, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { canEditFieldRecord } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, crops } from "../../db/schema.js";
import { actorOf } from "../../core/context.js";
import { badRequest, forbidden, notFound } from "../../core/errors.js";
import { findAsset } from "../assets/index.js";
import { activeMemberIds } from "../team/index.js";

/** A live field of the farm; new records can only go on one. */
export async function findField(orgId: string, id: string) {
  const row = await findAsset(orgId, id);
  if (row.kind !== "field") throw notFound("Field");
  return row;
}

/** The crop must be on the record's field; its season is the record's season. */
export async function cropFor(orgId: string, fieldId: string, cropId: string | null) {
  if (!cropId) return null;
  const [row] = await db
    .select()
    .from(crops)
    .where(and(eq(crops.orgId, orgId), eq(crops.id, cropId)));
  if (!row || row.fieldId !== fieldId) throw badRequest("invalid_reference", "The crop is not on this field");
  return row;
}

export async function assertMachines(orgId: string, ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return wanted;
  const rows = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.orgId, orgId), inArray(assets.id, wanted), eq(assets.kind, "machine"), isNull(assets.deletedAt)));
  if (rows.length !== wanted.length) throw badRequest("invalid_reference", "Unknown machine");
  return wanted;
}

export async function assertMember(orgId: string, userId: string | null) {
  if (userId && !(await activeMemberIds(orgId)).has(userId)) throw badRequest("invalid_reference", "Unknown or inactive member");
}

export function assertCanEdit(req: FastifyRequest, createdBy: string | null) {
  if (!canEditFieldRecord(actorOf(req), createdBy)) throw forbidden();
}

/** `season=2027` from a query string; absent stays absent. */
export function seasonQuery(value: string | undefined) {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1990 || n > 2100) throw badRequest("validation", "season: a harvest year is expected");
  return n;
}
