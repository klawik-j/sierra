import { useOrgQuery } from "../../core/queries";

/** Seasons with an imported area-aid application, newest first. */
export const useLpisImports = () => useOrgQuery("/lpis/imports", []);

/** Declared agricultural parcels of the farm's live fields, of a season or a field. */
export const useLpisParcels = (f: { season?: number; fieldId?: string } = {}) => useOrgQuery("/lpis/parcels", [{ season: f.season === undefined ? undefined : String(f.season), fieldId: f.fieldId }]);
