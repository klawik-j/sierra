import { and, eq, inArray, lt } from "drizzle-orm";
import { workSeason } from "@sierra/shared";
import type { DB, Tx } from "../../db/client.js";
import { costs, crops, fieldSeasonAreas, revenues, treatments, yields } from "../../db/schema.js";

type Conn = DB | Tx;

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The season work is done for now (autumn work counts for next year's harvest); the ones before it are history. */
export const currentSeason = () => workSeason(localDay());

/**
 * Before a field's land changes (outline redrawn or reset, parcels added, removed or refreshed, usable area edited,
 * split, merged), saves the area to calculate with it has now for every past season it has records in and that has
 * none saved yet, so that those seasons' figures do not move. A season saved once keeps its area for good; the
 * current season and the ones ahead follow the change. A field without an area saves nothing: a past season that had
 * no area takes the first one the field gets.
 *
 * `areaNow` gives the field's area to calculate with as it is before the change.
 */
export async function freezePastAreas(conn: Conn, orgId: string, fieldIds: string[], areaNow: (fieldId: string) => Promise<number | null>) {
  if (!fieldIds.length) return;
  const current = currentSeason();
  const seasonsOf = async (table: typeof crops | typeof treatments | typeof yields | typeof costs | typeof revenues) =>
    conn
      .selectDistinct({ fieldId: table.fieldId, season: table.season })
      .from(table)
      .where(and(eq(table.orgId, orgId), inArray(table.fieldId, fieldIds), lt(table.season, current)));
  const found = (await Promise.all([crops, treatments, yields, costs, revenues].map(seasonsOf))).flat();
  const byField = new Map<string, Set<number>>();
  for (const f of found) if (f.fieldId) byField.set(f.fieldId, (byField.get(f.fieldId) ?? new Set()).add(f.season));
  for (const [fieldId, seasons] of byField) {
    const areaHa = await areaNow(fieldId);
    if (areaHa === null) continue;
    await conn
      .insert(fieldSeasonAreas)
      .values([...seasons].map((season) => ({ orgId, fieldId, season, areaHa })))
      .onConflictDoNothing();
  }
}

/** The areas past seasons keep, per field. */
export async function pastAreasOf(conn: Conn, orgId: string, fieldIds?: string[]) {
  if (fieldIds && !fieldIds.length) return new Map<string, { season: number; areaHa: number }[]>();
  const rows = await conn
    .select({ fieldId: fieldSeasonAreas.fieldId, season: fieldSeasonAreas.season, areaHa: fieldSeasonAreas.areaHa })
    .from(fieldSeasonAreas)
    .where(and(eq(fieldSeasonAreas.orgId, orgId), fieldIds ? inArray(fieldSeasonAreas.fieldId, fieldIds) : undefined))
    .orderBy(fieldSeasonAreas.season);
  const out = new Map<string, { season: number; areaHa: number }[]>();
  for (const r of rows) out.set(r.fieldId, [...(out.get(r.fieldId) ?? []), { season: r.season, areaHa: r.areaHa }]);
  return out;
}
