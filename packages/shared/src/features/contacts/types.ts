import type { ContactCategory } from "./enums";

export interface ContactDto {
  id: string;
  name: string;
  company: string | null;
  category: ContactCategory;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  notes: string | null;
  /** Assets this contact is linked to (dealer, service, insurer…). */
  assets: { assetId: string; role: string | null }[];
  createdAt: string;
  updatedAt: string;
}
