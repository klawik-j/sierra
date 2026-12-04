import type { CropCode } from "../fieldwork";
import type { AreaGeometry, GeometryProblem } from "../fields";
import type { LpisChange, LpisStatus } from "./enums";
import type { GmlWarning } from "./gml";
import type { LpisOverlap } from "./matching";

/** A declared agricultural parcel (działka rolna) of the farm's area-aid application, as imported and linked to a field. */
export interface LpisParcelDto {
  id: string;
  /** The application year, which is the harvest year. */
  season: number;
  /** Oznaczenie działki rolnej: A, B, … */
  designation: string;
  /** The declared crop in ARiMR's words, and its code when the file had one. */
  cropName: string | null;
  cropCode: string | null;
  /** The declared crop in Sierra's list, as confirmed on import; null when it has no counterpart. */
  crop: CropCode | null;
  /** Hectares as declared. */
  declaredAreaHa: number | null;
  /** The outline from the file (WGS84), kept to compare with the field's. */
  geometry: AreaGeometry | null;
  /** Hectares measured from that outline. */
  areaHa: number | null;
  fieldId: string;
  payments: string[];
  ecoSchemes: string[];
  /** When the import that last changed it was made. */
  importedAt: string;
}

/** A season's application as last imported. */
export interface LpisImportDto {
  season: number;
  /** "ewniosekplus-gml": the source. */
  source: string;
  fileName: string;
  importedAt: string;
  importedBy: string | null;
  importedByName: string | null;
  parcelCount: number;
  /** Designations left out of the import, so a corrected file does not offer them as new. */
  skipped: string[];
  farmNumber: string | null;
}

/** One parcel of an uploaded file, read, matched against the farm's fields and compared with what was imported before. */
export interface LpisPreviewParcelDto {
  designation: string;
  cropName: string | null;
  cropCode: string | null;
  /** The crop in Sierra's list Sierra reads from the declared one; null when it cannot tell. */
  crop: CropCode | null;
  declaredAreaHa: number | null;
  geometry: AreaGeometry | null;
  areaHa: number | null;
  /** Why the outline cannot become a field of its own (it can still be linked to one). */
  problem: GeometryProblem | null;
  payments: string[];
  ecoSchemes: string[];
  /** Live fields it lies on, most shared land first (at most five). */
  overlaps: LpisOverlap[];
  /** What the screen should start with. */
  suggested: { action: "field"; fieldId: string } | { action: "create" } | { action: "skip" };
  status: LpisStatus;
  changes: LpisChange[];
  /** The parcel as imported before, for a changed or unchanged one. */
  before: Pick<LpisParcelDto, "id" | "fieldId" | "cropName" | "cropCode" | "crop" | "declaredAreaHa" | "areaHa"> | null;
}

export interface LpisPreviewDto {
  season: number;
  fileName: string;
  crs: "EPSG:2180" | "EPSG:4326";
  farmNumber: string | null;
  /** The application year the file's name suggests, when it does. */
  yearHint: number | null;
  warnings: GmlWarning[];
  parcels: LpisPreviewParcelDto[];
  /** Parcels imported before that the file no longer has: they will be removed. */
  removed: LpisParcelDto[];
  previous: LpisImportDto | null;
}

export interface LpisImportResultDto {
  season: number;
  /** Parcels saved (linked to a field). */
  imported: number;
  /** New fields made of parcels, in the file's order. */
  createdFieldIds: string[];
  /** Fields whose season got its main crop from the application. */
  cropsSet: number;
  /** Parcels of an earlier import removed (gone from the file, or left out now). */
  removed: number;
}
