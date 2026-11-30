import { type FileDto } from "../files";

export interface NoteDto {
  id: string;
  authorId: string | null;
  title: string | null;
  body: string;
  shared: boolean;
  ticketId: string | null;
  assetId: string | null;
  contactId: string | null;
  files: FileDto[];
  createdAt: string;
  updatedAt: string;
}
