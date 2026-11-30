import type { Role } from "../../core/enums";

export interface MemberDto {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  active: boolean;
}

export interface InvitationDto {
  id: string;
  token: string;
  email: string | null;
  role: Role;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationInfoDto {
  orgName: string;
  role: Role;
  email: string | null;
  invitedBy: string | null;
}
