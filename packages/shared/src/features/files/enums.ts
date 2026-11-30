

export const fileOwnerTypes = ["ticket", "asset", "note"] as const;

export type FileOwnerType = (typeof fileOwnerTypes)[number];

export const fileTags = ["before", "after", "other", "document"] as const;

export type FileTag = (typeof fileTags)[number];
