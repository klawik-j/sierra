import { z } from "zod";
import { text, opt, id } from "../../core/schemas";

export const noteInput = z.object({
  title: opt(200),
  body: text().trim().max(20000).default(""),
  shared: z.boolean().default(false),
  ticketId: id.nullish().transform((v) => v || null),
  assetId: id.nullish().transform((v) => v || null),
  contactId: id.nullish().transform((v) => v || null),
});

export type NoteInput = z.input<typeof noteInput>;
