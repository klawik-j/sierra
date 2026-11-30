import type { Locale, Role } from "../../core/enums";

export interface UserDto {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  locale: Locale;
}

export interface MembershipDto {
  orgId: string;
  orgName: string;
  role: Role;
}

export interface MeDto {
  user: UserDto;
  memberships: MembershipDto[];
}
