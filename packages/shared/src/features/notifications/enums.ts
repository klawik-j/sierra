

export const notificationTypes = ["assigned", "comment", "mention", "status", "absence"] as const;

export type NotificationType = (typeof notificationTypes)[number];
