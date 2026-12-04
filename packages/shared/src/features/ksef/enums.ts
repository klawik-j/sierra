/**
 * Which KSeF the farm's connection talks to. `prod` is the real one; `test` is the ministry's test environment (made-up
 * NIPs and invoices), offered only to farms the server allows (`KSEF_TEST_ORGS`, `KSEF_ALLOW_TEST`).
 */
export const ksefEnvironments = ["prod", "test"] as const;

export type KsefEnvironment = (typeof ksefEnvironments)[number];

/**
 * How the last contact with KSeF went:
 * - `ok`: the token works and the last sync finished;
 * - `error`: KSeF could not be reached or answered with an error; the next sync tries again;
 * - `reconnect`: KSeF refused the token (expired, revoked, no permission): the owner has to paste a new one.
 */
export const ksefConnectionStates = ["ok", "error", "reconnect"] as const;

export type KsefConnectionState = (typeof ksefConnectionStates)[number];

/** Where an imported invoice stands: waiting in the inbox, turned into a purchase and costs, or left out. */
export const ksefInvoiceStatuses = ["new", "approved", "ignored"] as const;

export type KsefInvoiceStatus = (typeof ksefInvoiceStatuses)[number];

/**
 * The kind of an FA invoice (`RodzajFaktury`): a basic invoice, a correction, an advance invoice and its settlement,
 * a simplified one, and corrections of advance and settlement invoices. `other` is anything Sierra does not read
 * (another form such as FA_RR or PEF), kept so it can be left out.
 */
export const ksefInvoiceKinds = ["VAT", "KOR", "ZAL", "ROZ", "UPR", "KOR_ZAL", "KOR_ROZ", "other"] as const;

export type KsefInvoiceKind = (typeof ksefInvoiceKinds)[number];

/** Corrections: they change an invoice approved before instead of making a purchase of their own. */
export const ksefCorrectionKinds: readonly KsefInvoiceKind[] = ["KOR", "KOR_ZAL", "KOR_ROZ"];

/** What an invoice line becomes: a purchase line of a product (priced and in stock), a cost of a category, or nothing. */
export const ksefLineActions = ["product", "cost", "ignore"] as const;

export type KsefLineAction = (typeof ksefLineActions)[number];

/**
 * Why a suggestion was made for a line: the farm decided the same line from the same seller before (`remembered`), or
 * the same text from another seller (`remembered_text`), a farm product's name is in the line (`product_name`), a
 * register product's name is (`register`: the product has to be added to the farm first), or words of the line point
 * at a cost category (`keywords`).
 */
export const ksefSuggestionSources = ["remembered", "remembered_text", "product_name", "register", "keywords"] as const;

export type KsefSuggestionSource = (typeof ksefSuggestionSources)[number];
