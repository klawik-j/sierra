import { z } from "zod";
import { opt, req } from "../../core/schemas";
import { productKinds, productUnits } from "./enums";

export const productInput = z.object({
  /** As the farm calls it, e.g. "Roundup 360 Plus" or "Saletra amonowa 34%". */
  name: req(120),
  kind: z.enum(productKinds),
  unit: z.enum(productUnits),
  /** Plant protection products: the authorisation number (numer zezwolenia), which the treatment record names. */
  registrationNo: opt(40),
  activeSubstance: opt(300),
  notes: opt(2000),
  /** The entry of the official register the product is (id of `GET /register/products/:id`); null: not linked. */
  registerId: opt(64),
});

export type ProductInput = z.input<typeof productInput>;
