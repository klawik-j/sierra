import { notFound } from "../../core/errors.js";
import { findAsset } from "../assets/index.js";

/** A live field of the farm; 404 for anything else. */
export async function findField(orgId: string, id: string) {
  const row = await findAsset(orgId, id);
  if (row.kind !== "field") throw notFound("Field");
  return row;
}
