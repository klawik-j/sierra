import type { CropCode, CropDto, TreatmentDto, TreatmentKind, YieldDto } from "../fieldwork";
import type { FieldDto, ParcelDataDto } from "../fields";
import type { FileDto } from "../files";
import type { LpisParcelDto } from "../lpis";
import type { ProductUnit } from "../products";
import type { RecordGap } from "./enums";

/** A cadastral parcel as the records name it: identifier, precinct, area and soil classes, without the outline. */
export type RecordParcelDto = Omit<ParcelDataDto, "geometry" | "computedAreaHa">;

/** A declared agricultural parcel (działka rolna) of the area-aid application as the records name it. */
export type RecordLpisDto = Pick<LpisParcelDto, "season" | "designation" | "cropName" | "cropCode" | "declaredAreaHa">;

/**
 * One line of the plant protection record (ewidencja zabiegów środkami ochrony roślin): one plant protection product
 * used in one done treatment of one field. A done spraying without any plant protection product is a line too, with no
 * product and the gap `product`, so it is not lost. Planned treatments are never in the record.
 */
export interface ProtectionRowDto {
  treatmentId: string;
  /** Shared by the records of one treatment saved on several fields. */
  groupId: string | null;
  kind: TreatmentKind;
  date: string;
  /** "HH:MM". */
  startTime: string | null;
  season: number;
  fieldId: string;
  fieldName: string;
  /** The field was deleted later; its records stay. */
  fieldDeleted: boolean;
  /**
   * The location, as Implementing Reg. (EU) 2023/564 wants it: the field's agricultural parcels (działki rolne) of the
   * season's area-aid application, by designation, when it was imported; otherwise the cadastral parcels below.
   */
  lpis: string[];
  /** The field's cadastral parcels (TERYT identifiers), in identifier order. */
  parcels: Pick<RecordParcelDto, "teryt" | "number" | "precinct">[];
  cropId: string | null;
  crop: CropCode | null;
  /** The farm's own name of the crop (required for `other`). */
  cropName: string | null;
  eppoCode: string | null;
  bbch: number | null;
  productId: string | null;
  productName: string | null;
  /** Numer zezwolenia: the farm's product's, else its register entry's. */
  registrationNo: string | null;
  /** Per hectare, in `unit`. */
  dose: number | null;
  unit: ProductUnit | null;
  /** In total, in `unit`. */
  quantity: number | null;
  /** Treated area, hectares. */
  areaHa: number;
  /** Przyczyna zabiegu (art. 35 ust. 3 pkt 2 of the Polish act). */
  reason: string | null;
  performedBy: string | null;
  /** Who did it, kept readable after they leave the farm. */
  performedByName: string | null;
  /** Spray liquid, litres per hectare. */
  waterLPerHa: number | null;
  /** Who may correct the record (`canEditFieldRecord`). */
  createdBy: string | null;
  /** What the line lacks, in `recordGaps` order. */
  gaps: RecordGap[];
}

/** The plant protection record for a period (days, inclusive) or a season (harvest year), oldest line first. */
export interface ProtectionRecordDto {
  from: string | null;
  to: string | null;
  season: number | null;
  rows: ProtectionRowDto[];
}

/** A field's card (karta pola) for one season: the land, the crops, every done treatment, the yields and photos. No prices. */
export interface FieldCardDto {
  season: number;
  field: Omit<FieldDto, "boundary"> & {
    name: string;
    /** Asset type: arable, meadow, ... */
    type: string;
    notes: string | null;
    usableAreaHa: number | null;
    deleted: boolean;
  };
  parcels: RecordParcelDto[];
  /** The field's agricultural parcels of the season's area-aid application, when it was imported. */
  lpis: RecordLpisDto[];
  crops: CropDto[];
  /** Done treatments of the season, oldest first. */
  treatments: TreatmentDto[];
  yields: YieldDto[];
  /** Photos of the field taken in the season (1 August before the harvest year to 31 October of it), newest first, at most 12. */
  photos: FileDto[];
}
