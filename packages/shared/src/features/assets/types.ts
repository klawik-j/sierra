import type { AssetKind, AssetStatus, MeterKind } from "./enums";
import type { AssetDetails } from "./schemas";
import { type FileDto } from "../files";

export interface AssetDto {
  id: string;
  kind: AssetKind;
  parentId: string | null;
  name: string;
  type: string;
  status: AssetStatus;
  notes: string | null;
  details: AssetDetails;
  coverFileId: string | null;
  /** Latest readings, if any. */
  hours: number | null;
  km: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeterReadingDto {
  id: string;
  kind: MeterKind;
  value: number;
  recordedAt: string;
  recordedBy: string | null;
  note: string | null;
}

export interface AssetContactDto {
  contactId: string;
  role: string | null;
}

export interface AssetDetailDto extends AssetDto {
  files: FileDto[];
  readings: MeterReadingDto[];
  contacts: AssetContactDto[];
}
