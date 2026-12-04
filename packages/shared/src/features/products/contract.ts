import type { IdDto, OkDto } from "../../core/types";
import type { ProductInput } from "./schemas";
import type { ProductDto, RegisterEntryDto, RegisterInfoDto, RegisterProductDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface ProductsRoutes {
  /** Every product, archived ones included (they are still named by old treatments). */
  "GET /products": { res: ProductDto[] };
  "POST /products": { body: ProductInput; res: IdDto };
  "PUT /products/:id": { body: ProductInput; res: OkDto };
  /** Deletes an unused product; a used one is archived instead. */
  "DELETE /products/:id": { res: OkDto & { archived: boolean } };
  /** The official register is the same for every farm; these read it. */
  "GET /register": { res: RegisterInfoDto };
  /** Products whose name, authorisation number or active substance contain every word of `q`; best matches first, at most 30. */
  "GET /register/products": { query: { q: string }; res: RegisterProductDto[] };
  "GET /register/products/:id": { res: RegisterEntryDto };
}
