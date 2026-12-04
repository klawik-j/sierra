import { and, eq, inArray } from "drizzle-orm";
import type { RecordLpisDto } from "@sierra/shared";
import { db } from "../../db/client.js";
import { lpisParcels } from "../../db/schema.js";

/**
 * The declared agricultural parcels of fields (deleted ones too: their records keep their location), of one season or
 * of all, by field, in designation order.
 */
export async function lpisByField(orgId: string, fieldIds: string[], season?: number): Promise<Map<string, RecordLpisDto[]>> {
  const out = new Map<string, RecordLpisDto[]>();
  if (!fieldIds.length) return out;
  const rows = await db
    .select({ fieldId: lpisParcels.fieldId, season: lpisParcels.season, designation: lpisParcels.designation, cropName: lpisParcels.cropName, cropCode: lpisParcels.cropCode, declaredAreaHa: lpisParcels.declaredAreaHa })
    .from(lpisParcels)
    .where(and(eq(lpisParcels.orgId, orgId), inArray(lpisParcels.fieldId, fieldIds), season === undefined ? undefined : eq(lpisParcels.season, season)));
  rows.sort((a, b) => a.season - b.season || a.designation.localeCompare(b.designation, "pl", { numeric: true }));
  for (const { fieldId, ...r } of rows) {
    const list = out.get(fieldId) ?? [];
    list.push(r);
    out.set(fieldId, list);
  }
  return out;
}
