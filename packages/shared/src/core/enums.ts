export const roles = ["owner", "admin", "employee"] as const;
export type Role = (typeof roles)[number];

export const locales = ["pl", "en"] as const;
export type Locale = (typeof locales)[number];
