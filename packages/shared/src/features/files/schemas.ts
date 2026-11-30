import { z } from "zod";
import { fileTags } from "./enums";
import { opt } from "../../core/schemas";

export const fileUpdateInput = z.object({ tag: z.enum(fileTags), caption: opt(300) });

export type FileUpdateInput = z.input<typeof fileUpdateInput>;
