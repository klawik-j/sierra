import { z } from "zod";
import { contactCategories } from "./enums";
import { req, opt, email } from "../../core/schemas";

export const contactInput = z.object({
  name: req(120),
  company: opt(120),
  category: z.enum(contactCategories).default("other"),
  phone: opt(40),
  phone2: opt(40),
  email: email.or(z.literal("")).nullish().transform((v) => v || null),
  address: opt(300),
  website: opt(300),
  notes: opt(5000),
});

export type ContactInput = z.input<typeof contactInput>;
