

export const contactCategories = ["mechanic", "dealer", "supplier", "vet", "agronomist", "insurer", "buyer", "contractor", "office", "neighbour", "other"] as const;

export type ContactCategory = (typeof contactCategories)[number];
