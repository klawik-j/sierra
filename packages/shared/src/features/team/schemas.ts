import { z } from "zod";
import { roles } from "../../core/enums";
import { req, opt, email, password } from "../../core/schemas";

export const memberCreateInput = z.object({ email, name: req(120), password, role: z.enum(roles), phone: opt(40) });

export const memberPasswordInput = z.object({ password });

export const memberUpdateInput = z.object({ role: z.enum(roles), active: z.boolean() });

export const invitationInput = z.object({ role: z.enum(roles), email: email.nullish().transform((v) => v || null) });

export const acceptInviteInput = z.object({ email, name: req(120), password });

export type MemberCreateInput = z.input<typeof memberCreateInput>;

export type MemberPasswordInput = z.input<typeof memberPasswordInput>;

export type MemberUpdateInput = z.input<typeof memberUpdateInput>;

export type InvitationInput = z.input<typeof invitationInput>;

export type AcceptInviteInput = z.input<typeof acceptInviteInput>;
