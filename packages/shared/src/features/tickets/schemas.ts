import { z } from "zod";
import { priorities, ticketStatuses } from "./enums";
import { req, opt, day, isoDate, id, idList } from "../../core/schemas";

export const categoryInput = z.object({ name: req(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) });

export const ticketInput = z.object({
  title: req(200),
  description: opt(20000),
  status: z.enum(ticketStatuses).default("todo"),
  priority: z.enum(priorities).default("normal"),
  categoryId: id.nullish().transform((v) => v || null),
  assigneeIds: idList,
  assetIds: idList,
  contactIds: idList,
  dueDate: isoDate,
  estimateMinutes: z.number().int().min(0).max(100000).nullish().transform((v) => v ?? null),
  labels: z.array(req(30)).max(10).default([]),
});

export const ticketCreateInput = ticketInput.extend({ checklist: z.array(req(300)).max(50).default([]) });

export const commentInput = z.object({ body: req(10000) });

export const checklistItemInput = z.object({ text: req(300) });

export const checklistItemUpdate = z.object({ text: req(300), done: z.boolean() });

export const timeLogInput = z.object({
  minutes: z.number().int().min(1).max(24 * 60),
  date: day,
  note: opt(300),
});

export type CategoryInput = z.input<typeof categoryInput>;

export type TicketInput = z.input<typeof ticketInput>;

export type TicketCreateInput = z.input<typeof ticketCreateInput>;

export type CommentInput = z.input<typeof commentInput>;

export type ChecklistItemInput = z.input<typeof checklistItemInput>;

export type ChecklistItemUpdate = z.input<typeof checklistItemUpdate>;

export type TimeLogInput = z.input<typeof timeLogInput>;
