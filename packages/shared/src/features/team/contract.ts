import type { OkDto } from "../../core/types";
import type { AcceptInviteInput, InvitationInput, MemberCreateInput, MemberPasswordInput, MemberUpdateInput } from "./schemas";
import type { InvitationDto, InvitationInfoDto } from "./types";

/** Endpoints outside a farm; the key holds the whole path. */
export interface TeamRootRoutes {
  "GET /api/invitations/:token": { res: InvitationInfoDto };
  /** Signed in: no body needed. Not signed in: the new account. */
  "POST /api/invitations/:token/accept": { body: AcceptInviteInput | Record<string, never>; res: { orgId: string } };
}

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface TeamRoutes {
  "POST /members": { body: MemberCreateInput; res: { userId: string } };
  "PATCH /members/:id": { body: Partial<MemberUpdateInput>; res: OkDto };
  "POST /members/:id/password": { body: MemberPasswordInput; res: OkDto };
  "GET /invitations": { res: InvitationDto[] };
  "POST /invitations": { body: InvitationInput; res: { id: string; token: string } };
  "DELETE /invitations/:id": { res: OkDto };
}
