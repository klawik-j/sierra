import type { ProductKind, ProductUnit } from "./enums";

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
}
