import type { FileOwnerType, FileTag } from "./enums";

export interface FileDto {
  id: string;
  ownerType: FileOwnerType;
  ownerId: string;
  tag: FileTag;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  caption: string | null;
  isImage: boolean;
  uploadedBy: string | null;
  createdAt: string;
}
