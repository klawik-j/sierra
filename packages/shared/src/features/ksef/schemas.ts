import { z } from "zod";
import { day, id, text } from "../../core/schemas";
import { costCategories } from "../economics";
import { productUnits } from "../products";
import { ksefEnvironments } from "./enums";

const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

/** Whether ten digits are a NIP: the last one is the checksum of the first nine. */
export function isNip(digits: string) {
  if (!/^\d{10}$/.test(digits)) return false;
  const sum = NIP_WEIGHTS.reduce((s, w, i) => s + w * Number(digits[i]), 0) % 11;
  return sum !== 10 && sum === Number(digits[9]);
}

/** A NIP as people write it ("123-456-32-18", "PL 1234563218") -> its ten digits; refused when the checksum is wrong. */
export const nip = text()
  .transform((v) => v.replace(/^\s*PL/i, "").replace(/[\s-]/g, ""))
  .refine(isNip, { message: "Not a valid NIP" });

/**
 * A KSeF token as the ministry's app shows it: "<reference number>|nip-<NIP>|exp-<yyyyMMdd>|<secret>" (tokens made before
 * the 2027 token rules have no "exp-" part). Kept whole: KSeF wants it back exactly. Whitespace (a copy from a PDF or an
 * e-mail breaking it over lines) is dropped.
 */
export const ksefToken = text()
  .transform((v) => v.replace(/\s+/g, ""))
  .pipe(z.string().min(20).max(1000).regex(/^[^|]+(\|[^|]+){2,3}$/));

/** The NIP a token was made for, when it says ("nip-1234563218"); null for another kind of context. */
export const tokenNip = (token: string) => /^[^|]+\|nip-(\d{10})\|/.exec(token)?.[1] ?? null;

/** The last day a token works, when it says ("exp-20271203" -> "2027-12-03"). */
export function tokenExpiry(token: string) {
  const m = /\|exp-(\d{4})(\d{2})(\d{2})\|/.exec(token);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** The token's own reference number, under which KSeF lists it (and can say when it expires). */
export const tokenReference = (token: string) => token.split("|")[0]!;

export const ksefConnectInput = z.object({
  nip,
  token: ksefToken,
  environment: z.enum(ksefEnvironments).default("prod"),
  /** Invoices stored in KSeF from this day are downloaded at the first sync. */
  from: day,
});

const lineId = id;

/** What one invoice line becomes. Every line of the invoice (of a correction: every new item) needs one. */
export const ksefLineDecision = z.discriminatedUnion("action", [
  z.object({
    lineId,
    action: z.literal("product"),
    productId: id,
    /** For a line in pieces or packs: how much of the product one of them holds (5 for a 5 l canister). */
    packSize: z.number().gt(0).max(1e6).nullish().transform((v) => v ?? null),
    packUnit: z.enum(productUnits).nullish().transform((v) => v ?? null),
  }),
  z.object({ lineId, action: z.literal("cost"), category: z.enum(costCategories) }),
  z.object({ lineId, action: z.literal("ignore") }),
]);

export const ksefApproveInput = z.object({
  lines: z.array(ksefLineDecision).max(10_000),
  /** The seller in the farm's contacts, when it is one. */
  contactId: id.nullish().transform((v) => v || null),
  /** Remember each line's decision for this seller's next invoices (default). */
  remember: z.boolean().default(true),
});

export type KsefConnectInput = z.input<typeof ksefConnectInput>;

export type KsefLineDecision = z.input<typeof ksefLineDecision>;

export type KsefApproveInput = z.input<typeof ksefApproveInput>;
