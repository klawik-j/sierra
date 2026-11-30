import { z } from "zod";
import { locales } from "../../core/enums";
import { req, opt, email, password } from "../../core/schemas";

export const registerInput = z.object({ email, password, name: req(120), orgName: req(120) });

export const loginInput = z.object({ email, password: z.string().min(1).max(200) });

export const profileInput = z.object({ name: req(120), phone: opt(40), locale: z.enum(locales) });

export const passwordInput = z.object({ current: z.string().min(1).max(200), next: password });

/** What a client sends: the shape each schema accepts, before defaults and trimming are applied. */
export type RegisterInput = z.input<typeof registerInput>;

export type LoginInput = z.input<typeof loginInput>;

export type ProfileInput = z.input<typeof profileInput>;

export type PasswordInput = z.input<typeof passwordInput>;
