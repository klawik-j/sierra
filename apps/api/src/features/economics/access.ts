import { eq } from "drizzle-orm";
import type { CostBasis } from "@sierra/shared";
import { db } from "../../db/client.js";
import { economicsSettings } from "../../db/schema.js";
import { assertContactIds } from "../contacts/index.js";
import { cropFor, findField } from "../fieldwork/index.js";

export async function assertContact(orgId: string, contactId: string | null) {
  if (contactId) await assertContactIds(orgId, [contactId]);
}

/** How the farm counts money. Until the farm chooses, gross: most Polish farms are flat-rate farmers who cannot reclaim VAT. */
export async function loadSettings(orgId: string): Promise<{ costBasis: CostBasis; chosen: boolean }> {
  const [row] = await db.select().from(economicsSettings).where(eq(economicsSettings.orgId, orgId));
  return row ? { costBasis: row.costBasis as CostBasis, chosen: true } : { costBasis: "gross", chosen: false };
}

interface Target {
  fieldId: string | null;
  cropId: string | null;
  crop: string | null;
  cropName: string | null;
  season: number;
}

/**
 * Checks what a cost or revenue belongs to. A new field must be live; an entry keeps a field that was deleted since.
 * With a crop, the crop's season is the entry's season (as for treatments). A crop across fields keeps its name only for `other`.
 */
export async function resolveTarget(orgId: string, body: Target, before?: { fieldId: string | null }) {
  if (body.fieldId && body.fieldId !== before?.fieldId) await findField(orgId, body.fieldId);
  const crop = body.fieldId ? await cropFor(orgId, body.fieldId, body.cropId) : null;
  return {
    fieldId: body.fieldId,
    cropId: crop?.id ?? null,
    crop: body.fieldId ? null : body.crop,
    cropName: body.crop === "other" && !body.fieldId ? body.cropName : null,
    season: crop?.season ?? body.season,
  };
}
