import type { IdDto, OkDto } from "../../core/types";
import type { ExclusionInput, FieldBoundaryInput, FieldMergeInput, FieldSplitInput, ParcelTerytInput } from "./schemas";
import type { FieldDetailDto, FieldDto, ParcelLookupDto, ParcelRefDto } from "./types";

/**
 * Endpoints of one farm; paths are relative to `/api/o/:orgId`. A field itself is an asset (`/assets`);
 * these are its land data and the Geoportal lookups that fill it.
 */
export interface FieldsRoutes {
  "GET /fields": { res: FieldDto[] };
  "GET /fields/:id": { res: FieldDetailDto };
  "POST /fields/:id/parcels": { body: ParcelTerytInput; res: IdDto };
  "POST /fields/:id/parcels/:parcelId/refresh": { body: {}; res: OkDto & { registry: ParcelLookupDto["registry"] } };
  "DELETE /fields/:id/parcels/:parcelId": { res: OkDto };
  /** An outline drawn or edited by hand; the boundary source becomes `manual`. */
  "PUT /fields/:id/boundary": { body: FieldBoundaryInput; res: OkDto };
  /** Back to the merged outline of the parcels. */
  "DELETE /fields/:id/boundary": { res: OkDto };
  /** Cuts the field along a line; answers the fields the pieces became, in the order of `names`. */
  "POST /fields/:id/split": { body: FieldSplitInput; res: { ids: string[] } };
  /** Joins neighbouring fields into the first one. */
  "POST /fields/merge": { body: FieldMergeInput; res: IdDto };
  "POST /fields/:id/exclusions": { body: ExclusionInput; res: IdDto };
  "PUT /fields/:id/exclusions/:exclusionId": { body: ExclusionInput; res: OkDto };
  "DELETE /fields/:id/exclusions/:exclusionId": { res: OkDto };
  /** Parcels matching a precinct name and parcel number, or a full identifier given as `number`. */
  "GET /geoportal/parcels": { query: { precinct?: string; number: string }; res: ParcelRefDto[] };
  "GET /geoportal/parcel": { query: { teryt: string }; res: ParcelLookupDto };
  /** The parcel under a point, WGS84. */
  "GET /geoportal/parcel-at": { query: { lon: string; lat: string }; res: ParcelLookupDto };
}
