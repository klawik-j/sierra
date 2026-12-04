import type { FastifyInstance } from "fastify";
import { cropRoutes } from "./crops.js";
import { treatmentGroupRoutes } from "./treatment-groups.js";
import { treatmentRoutes } from "./treatments.js";
import { yieldRoutes } from "./yields.js";

/** Seasons and crops per field, the treatment log and yield records. */
export async function fieldworkRoutes(app: FastifyInstance) {
  await cropRoutes(app);
  await treatmentRoutes(app);
  await treatmentGroupRoutes(app);
  await yieldRoutes(app);
}
