import { z } from "zod";
import { req, opt } from "../../core/schemas";

export const orgSettingsInput = z.object({ employeesSeeAllTickets: z.boolean(), employeesCreateTickets: z.boolean() });

export const orgInput = z.object({
  name: req(120),
  ticketPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,5}$/),
  address: opt(300),
  phone: opt(40),
  settings: orgSettingsInput,
});

export const orgCreateInput = z.object({ name: req(120) });

export type OrgInput = z.input<typeof orgInput>;

export type OrgCreateInput = z.input<typeof orgCreateInput>;
