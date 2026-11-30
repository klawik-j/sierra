

export const ticketStatuses = ["todo", "in_progress", "blocked", "done", "cancelled"] as const;

export type TicketStatus = (typeof ticketStatuses)[number];

export const openStatuses: readonly TicketStatus[] = ["todo", "in_progress", "blocked"];

export const isOpenStatus = (s: TicketStatus) => openStatuses.includes(s);

export const priorities = ["low", "normal", "high", "urgent"] as const;

export type Priority = (typeof priorities)[number];
