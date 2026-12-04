import { and, eq, inArray, isNotNull, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { economicsReport, economicsSettingsInput, priceTreatments, type CostBasis, type CropCode, type CropRole, type PriceCandidate, type ProductUnit, type YieldOutput, type YieldUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, crops, economicsSettings, purchaseLines, purchases, treatments, yields } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { badRequest } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { fieldAreas } from "../fields/index.js";
import { seasonQuery, treatmentDtos } from "../fieldwork/index.js";
import { loadSettings } from "./access.js";
import { costDtos, entryRoutes, revenueDtos } from "./entries.js";
import { purchaseRoutes } from "./purchases.js";

/** Purchase lines of these products, as prices. */
async function priceCandidates(orgId: string, productIds: string[]): Promise<PriceCandidate[]> {
  if (!productIds.length) return [];
  const rows = await db
    .select({ line: purchaseLines, date: purchases.date, createdAt: purchases.createdAt, counterparty: purchases.counterparty })
    .from(purchaseLines)
    .innerJoin(purchases, eq(purchases.id, purchaseLines.purchaseId))
    .where(and(eq(purchaseLines.orgId, orgId), isNotNull(purchaseLines.productId), inArray(purchaseLines.productId, [...new Set(productIds)])));
  return rows.map(({ line, date, createdAt, counterparty }) => ({
    purchaseId: line.purchaseId,
    productId: line.productId!,
    date,
    createdAt: `${createdAt.toISOString()}#${String(line.position).padStart(4, "0")}`,
    counterparty,
    quantity: line.quantity,
    unit: line.unit as ProductUnit,
    netAmount: line.netAmount,
    grossAmount: line.grossAmount,
  }));
}

/** Done treatments only: a planned one is not a cost yet, and its missing prices are not a gap. */
async function treatmentCosts(orgId: string, where: SQL | undefined, basis: CostBasis) {
  const list = await treatmentDtos(orgId, and(where, eq(treatments.status, "done")));
  return priceTreatments(
    list,
    await priceCandidates(
      orgId,
      list.flatMap((t) => t.products.map((p) => p.productId)),
    ),
    basis,
  );
}

/** Purchases, costs, revenues and the economics report. Owner and admin only: nothing here is shown to employees. */
export async function economicsRoutes(app: FastifyInstance) {
  await purchaseRoutes(app);
  await entryRoutes(app);

  orgRoute(app, "GET /economics/settings", async (req) => {
    requireCap(req, "economics.manage");
    return loadSettings(req.org.id);
  });

  orgRoute(app, "PUT /economics/settings", async (req) => {
    requireCap(req, "economics.manage");
    const body = economicsSettingsInput.parse(req.body);
    const values = { costBasis: body.costBasis, updatedBy: req.user.id, updatedAt: new Date() };
    await db
      .insert(economicsSettings)
      .values({ orgId: req.org.id, ...values })
      .onConflictDoUpdate({ target: economicsSettings.orgId, set: values });
    return { ok: true as const };
  });

  orgRoute(app, "GET /economics/treatment-costs", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const season = seasonQuery(req.query.season);
    const { fieldId } = req.query;
    const { costBasis } = await loadSettings(orgId);
    return treatmentCosts(orgId, and(season === undefined ? undefined : eq(treatments.season, season), fieldId ? eq(treatments.fieldId, fieldId) : undefined), costBasis);
  });

  orgRoute(app, "GET /economics/report", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const season = seasonQuery(req.query.season);
    if (season === undefined) throw badRequest("validation", "season: a harvest year is expected");
    const settings = await loadSettings(orgId);
    const [treated, cropRows, yieldRows, costList, revenueList] = await Promise.all([
      treatmentCosts(orgId, eq(treatments.season, season), settings.costBasis),
      db
        .select()
        .from(crops)
        .where(and(eq(crops.orgId, orgId), eq(crops.season, season))),
      db
        .select()
        .from(yields)
        .where(and(eq(yields.orgId, orgId), eq(yields.season, season))),
      costDtos(orgId, season),
      revenueDtos(orgId, season),
    ]);
    // Every field the season's records mention, deleted ones included, with the area it has in the season (kept when its land changed later, or when it was deleted).
    const ids = new Set([...cropRows.map((c) => c.fieldId), ...treated.map((t) => t.fieldId), ...yieldRows.map((y) => y.fieldId), ...costList.flatMap((c) => (c.fieldId ? [c.fieldId] : [])), ...revenueList.flatMap((r) => (r.fieldId ? [r.fieldId] : []))]);
    const [names, land] = await Promise.all([
      ids.size
        ? db
            .select({ id: assets.id, name: assets.name })
            .from(assets)
            .where(and(eq(assets.orgId, orgId), inArray(assets.id, [...ids])))
        : [],
      fieldAreas(orgId, [...ids], season),
    ]);
    return economicsReport(
      {
        season,
        costBasis: settings.costBasis,
        fields: names.map((n) => ({ id: n.id, name: n.name, areaHa: land.get(n.id)?.areaHa ?? null, deleted: land.get(n.id)?.deleted ?? false })),
        crops: cropRows.map((c) => ({ id: c.id, fieldId: c.fieldId, crop: c.crop as CropCode, name: c.name, role: c.role as CropRole, areaHa: c.areaHa })),
        treatments: treated,
        yields: yieldRows.map((y) => ({ fieldId: y.fieldId, cropId: y.cropId, quantity: y.quantity, unit: y.unit as YieldUnit, output: y.output as YieldOutput })),
        costs: costList,
        revenues: revenueList,
      },
      settings.chosen,
    );
  });
}
