import type { FieldCardDto, ProtectionRecordDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. Read by every member: the records carry no prices. */
export interface RecordsRoutes {
  /** The plant protection record of done treatments from `from` to `to` (days, inclusive), or of a `season`; without either, this calendar year. */
  "GET /records/protection": { query: { from?: string; to?: string; season?: string }; res: ProtectionRecordDto };
  /** A field's card for a `season` (harvest year); a deleted field's too. */
  "GET /records/fields/:id": { query: { season: string }; res: FieldCardDto };
}
