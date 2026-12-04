import type { ProductKind, ProductUnit, RegisterDoseUnit } from "./enums";

/** A product of the official plant protection register (MRiRW), as the latest monthly file Sierra loaded has it. */
export interface RegisterProductDto {
  /** The register's own id (id_sor), stable from month to month. */
  id: string;
  name: string;
  /** Numer zezwolenia, e.g. "R-16/2024 h.r." */
  registrationNo: string;
  /** The register's word for it, in Polish: "Chwastobójczy", "Fungicyd", "Regulator wzrostu", ... */
  kind: string;
  /** Producer (producent). */
  holder: string | null;
  /** Active substances with their content, as the register writes them: "chlorek chlormekwatu - 750 g". */
  substances: string | null;
  /** The authorisation is valid until this day. */
  authorisedUntil: string | null;
  /** Stock may be sold until this day. */
  saleUntil: string | null;
  /** Stock may be used until this day. */
  useUntil: string | null;
  /** The first register (its date) the product was missing from; null while it is listed. */
  withdrawnOn: string | null;
  /** The unit its labels give doses in, for a new product of the farm. */
  unit: ProductUnit;
  /** The ministry's page with the labels. */
  labelUrl: string | null;
}

/** One use on the label: crops, pests, dose, timing. */
export interface RegisterUseDto {
  /** As the register writes them, comma separated: "pszenica ozima, pszenżyto ozime". */
  crops: string;
  pests: string | null;
  /** The label's dose text. */
  dose: string | null;
  /** The highest dose per hectare for one application, when the text gives it plainly; else null. */
  maxDose: number | null;
  doseUnit: RegisterDoseUnit | null;
  /** When to apply (termin). */
  timing: string | null;
  /** How (metody stosowania): "opryskiwanie drobnokropliste", "zaprawianie", ... */
  method: string | null;
  /** 1 agricultural crops, 2 orchards, 3 vegetables, 4 ornamental, 5 herbs, 6 forestry, 7 other. */
  group: number | null;
  /** A minor use (małoobszarowe): authorised on the applicant's risk of efficacy. */
  minorUse: boolean;
  /** Mixes with other products the label allows. */
  combined: string | null;
}

export interface RegisterEntryDto extends RegisterProductDto {
  uses: RegisterUseDto[];
}

/** Which register Sierra holds. */
export interface RegisterInfoDto {
  /** The day the register describes (its "stan na"); null until one is loaded. */
  dataDate: string | null;
  loadedAt: string | null;
  products: number;
  uses: number;
}

export interface ProductDto {
  id: string;
  name: string;
  kind: ProductKind;
  unit: ProductUnit;
  registrationNo: string | null;
  activeSubstance: string | null;
  notes: string | null;
  /** Removed from the list but kept, because treatments name it. Not offered for new treatments. */
  archived: boolean;
  /** Treatments that used it. A used product keeps its unit, so recorded quantities keep their meaning. */
  useCount: number;
  createdAt: string;
  /** The register entry it is linked to (null: not linked, or the entry is unknown). */
  register: RegisterProductDto | null;
  /** A plant protection product not linked yet: the entry with the same authorisation number or name, to offer linking. */
  registerSuggestion: RegisterProductDto | null;
}
