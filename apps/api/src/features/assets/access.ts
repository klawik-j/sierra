import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/client.js";
import { assets } from "../../db/schema.js";
import { badRequest, notFound } from "../../core/errors.js";

export async function findAsset(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.id, id), eq(assets.orgId, orgId), isNull(assets.deletedAt)));
  if (!row) throw notFound("Asset");
  return row;
}

/** Throws unless every id is a live asset of the organization. */
export async function assertAssetIds(orgId: string, ids: string[]) {
  if (!ids.length) return;
  const rows = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.orgId, orgId), inArray(assets.id, ids), isNull(assets.deletedAt)));
  if (rows.length !== new Set(ids).size) throw badRequest("invalid_reference", "Unknown machine, building or field");
}
