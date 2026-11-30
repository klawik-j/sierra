import { z } from "zod";
import { absenceKinds, assetKinds, assetStatuses, contactCategories, dayKinds, fileTags, locales, meterKinds, priorities, roles, ticketStatuses } from "./enums";

/**
 * A string that ends up in the database. PostgreSQL cannot store the NUL character in text, so it is refused here
 * as invalid input instead of failing in the query. Passwords are hashed, not stored, and do not need it.
 */
const text = () => z.string().regex(/^[^\0]*$/);
const req = (max: number) => text().trim().min(1).max(max);
/** Optional text: empty string / undefined / null all normalise to null. */
const opt = (max: number) =>
  text()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
/** A calendar day written as YYYY-MM-DD. The day has to exist: 31 February and month 13 are refused, 29 February only passes in a leap year. */
const day = z.iso.date();
/** Whether `value` is a day that `day` accepts; for days that arrive outside a request body (URL, query string). */
export const isCalendarDay = (value: unknown): value is string => day.safeParse(value).success;
const isoDate = day.nullish().transform((v) => v || null);
const id = text().min(1).max(64);
const idList = z.array(id).max(50).default([]);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(200));
const password = z.string().min(8).max(200);

export const registerInput = z.object({ email, password, name: req(120), orgName: req(120) });
export const loginInput = z.object({ email, password: z.string().min(1).max(200) });
export const profileInput = z.object({ name: req(120), phone: opt(40), locale: z.enum(locales) });
export const passwordInput = z.object({ current: z.string().min(1).max(200), next: password });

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

export const memberCreateInput = z.object({ email, name: req(120), password, role: z.enum(roles), phone: opt(40) });
export const memberPasswordInput = z.object({ password });
export const memberUpdateInput = z.object({ role: z.enum(roles), active: z.boolean() });
export const invitationInput = z.object({ role: z.enum(roles), email: email.nullish().transform((v) => v || null) });
export const acceptInviteInput = z.object({ email, name: req(120), password });

export const categoryInput = z.object({ name: req(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) });

export const assetDetailsInput = z.object({
  make: opt(80),
  model: opt(80),
  year: z.number().int().min(1900).max(2100).nullish().transform((v) => v ?? null),
  plate: opt(20),
  vin: opt(40),
  inspectionDue: isoDate,
  insuranceDue: isoDate,
  serviceDue: isoDate,
  address: opt(300),
  areaM2: z.number().min(0).max(1e7).nullish().transform((v) => v ?? null),
});
export const assetInput = z.object({
  kind: z.enum(assetKinds),
  name: req(120),
  type: req(40),
  status: z.enum(assetStatuses).default("operational"),
  parentId: id.nullish().transform((v) => v || null),
  notes: opt(5000),
  details: assetDetailsInput.default(() => assetDetailsInput.parse({})),
});
export const meterReadingInput = z.object({
  kind: z.enum(meterKinds),
  value: z.number().min(0).max(1e8),
  recordedAt: day,
  note: opt(300),
});
export const assetContactInput = z.object({ contactId: id, role: opt(80) });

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

/** One day: hours worked (independent of time logged on tickets), or a day of vacation / sick leave (no hours). */
export const workDayInput = z
  .object({ kind: z.enum(dayKinds).default("work"), minutes: z.number().int().min(0).max(24 * 60).default(0), note: opt(300) })
  .superRefine((value, ctx) => {
    if (value.kind === "work" && value.minutes < 1) ctx.addIssue({ code: "too_small", origin: "number", minimum: 1, inclusive: true, path: ["minutes"], message: "Hours are required for a working day" });
  })
  .transform((value) => (value.kind === "work" ? value : { ...value, minutes: 0 }));

/** Vacation or sick leave over a range of days. */
export const absenceInput = z.object({
  userId: id,
  kind: z.enum(absenceKinds),
  from: day,
  to: day,
  /** Skip Saturdays and Sundays inside the range. */
  weekdaysOnly: z.boolean().default(true),
  note: opt(300),
});

export const noteInput = z.object({
  title: opt(200),
  body: text().trim().max(20000).default(""),
  shared: z.boolean().default(false),
  ticketId: id.nullish().transform((v) => v || null),
  assetId: id.nullish().transform((v) => v || null),
  contactId: id.nullish().transform((v) => v || null),
});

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

export const fileUpdateInput = z.object({ tag: z.enum(fileTags), caption: opt(300) });

/** What a client sends: the shape each schema accepts, before defaults and trimming are applied. */
export type RegisterInput = z.input<typeof registerInput>;
export type LoginInput = z.input<typeof loginInput>;
export type ProfileInput = z.input<typeof profileInput>;
export type PasswordInput = z.input<typeof passwordInput>;
export type OrgInput = z.input<typeof orgInput>;
export type OrgCreateInput = z.input<typeof orgCreateInput>;
export type MemberCreateInput = z.input<typeof memberCreateInput>;
export type MemberPasswordInput = z.input<typeof memberPasswordInput>;
export type MemberUpdateInput = z.input<typeof memberUpdateInput>;
export type InvitationInput = z.input<typeof invitationInput>;
export type AcceptInviteInput = z.input<typeof acceptInviteInput>;
export type CategoryInput = z.input<typeof categoryInput>;
export type AssetInput = z.input<typeof assetInput>;
export type AssetDetails = z.output<typeof assetDetailsInput>;
export type MeterReadingInput = z.input<typeof meterReadingInput>;
export type AssetContactInput = z.input<typeof assetContactInput>;
export type TicketInput = z.input<typeof ticketInput>;
export type TicketCreateInput = z.input<typeof ticketCreateInput>;
export type CommentInput = z.input<typeof commentInput>;
export type ChecklistItemInput = z.input<typeof checklistItemInput>;
export type ChecklistItemUpdate = z.input<typeof checklistItemUpdate>;
export type TimeLogInput = z.input<typeof timeLogInput>;
export type WorkDayInput = z.input<typeof workDayInput>;
export type AbsenceInput = z.input<typeof absenceInput>;
export type NoteInput = z.input<typeof noteInput>;
export type ContactInput = z.input<typeof contactInput>;
export type FileUpdateInput = z.input<typeof fileUpdateInput>;
