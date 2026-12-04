import { and, eq, inArray, isNull } from "drizzle-orm";
import type { AssetKind } from "@sierra/shared";
import { db, type Tx } from "../../db/client.js";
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

type DeleteStep = (tx: Tx, orgId: string, assetId: string) => Promise<void>;
const deleteSteps = new Map<AssetKind, DeleteStep>();

/**
 * Lets a feature keep what it needs of an asset of this kind, in the transaction that deletes it, before it is marked
 * deleted. Called by that feature when its routes are registered.
 */
export function onAssetDelete(kind: AssetKind, step: DeleteStep) {
  deleteSteps.set(kind, step);
}

export const assetDeleteStep = (kind: string) => deleteSteps.get(kind as AssetKind);

type UpdateStep = (tx: Tx, orgId: string, assetId: string, patch: Record<string, unknown>) => Promise<void>;
const updateSteps = new Map<AssetKind, UpdateStep>();

/**
 * Lets a feature act on an edit of an asset of this kind, in the transaction that saves it, before the asset changes
 * (the fields feature keeps past seasons' areas when the usable area is edited). `patch` holds what the client sent.
 */
export function onAssetUpdate(kind: AssetKind, step: UpdateStep) {
  updateSteps.set(kind, step);
}

export const assetUpdateStep = (kind: string) => updateSteps.get(kind as AssetKind);
