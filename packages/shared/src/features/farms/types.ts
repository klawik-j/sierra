import type { Role } from "../../core/enums";
import type { OrgSettings } from "../../core/permissions";
import { type CategoryDto } from "../tickets";
import { type MemberDto } from "../team";

export interface OrgDto {
  id: string;
  name: string;
  ticketPrefix: string;
  address: string | null;
  phone: string | null;
  settings: OrgSettings;
}

/** Reference data loaded once per organization. */
export interface BootstrapDto {
  org: OrgDto;
  role: Role;
  members: MemberDto[];
  categories: CategoryDto[];
}
