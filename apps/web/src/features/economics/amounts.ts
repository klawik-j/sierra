import { grossOf, moneyInput, netOf, parseMoney, type CostBasis } from "@sierra/shared";

/**
 * One amount on a form, typed as net or gross with a VAT rate; the other is worked out. A stored amount the user does not
 * touch is sent back exactly as it was, so opening and saving a document never re-rounds it.
 */
export interface AmountState {
  text: string;
  vatRate: string;
  stored: { netAmount: number; grossAmount: number } | null;
  dirty: boolean;
}

export const amountState = (from: { netAmount: number; grossAmount: number; vatRate: string | null } | null | undefined, vatRate = ""): AmountState => ({
  text: "",
  vatRate: from ? (from.vatRate ?? "") : vatRate,
  stored: from ? { netAmount: from.netAmount, grossAmount: from.grossAmount } : null,
  dirty: !from,
});

/** Grosze as typed in this language: "1234,56" or "1234.56". */
export const inputMoney = (grosze: number, locale: string) => (locale === "pl" ? moneyInput(grosze).replace(".", ",") : moneyInput(grosze));

/** What the amount input shows. */
export const amountText = (s: AmountState, mode: CostBasis, locale: string) => (s.dirty || !s.stored ? s.text : inputMoney(mode === "net" ? s.stored.netAmount : s.stored.grossAmount, locale));

/** Net and gross to send, or null when the typed amount is not an amount. */
export function amountValues(s: AmountState, mode: CostBasis): { netAmount: number; grossAmount: number; vatRate: string | null } | null {
  const vatRate = s.vatRate || null;
  if (!s.dirty && s.stored) return { ...s.stored, vatRate };
  const value = parseMoney(s.text);
  if (value === null || value < 0) return null;
  return mode === "net" ? { netAmount: value, grossAmount: grossOf(value, vatRate), vatRate } : { netAmount: netOf(value, vatRate), grossAmount: value, vatRate };
}

/** The amount typed changes; the other one follows. */
export const typed = (s: AmountState, text: string): AmountState => ({ ...s, text, dirty: true });

/** A new VAT rate keeps the amount shown and works out the other one from it. */
export const withVat = (s: AmountState, vatRate: string, mode: CostBasis, locale: string): AmountState => ({ ...s, text: amountText(s, mode, locale), vatRate, dirty: true });
