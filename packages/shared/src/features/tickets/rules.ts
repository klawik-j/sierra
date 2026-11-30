import { can, type Actor } from "../../core/permissions";

export interface TicketAccessInfo {
  reporterId: string | null;
  assigneeIds: readonly string[];
}

const involved = (a: Actor, t: TicketAccessInfo) => t.reporterId === a.userId || t.assigneeIds.includes(a.userId);

/** May see the ticket at all (and comment on it). */
export const canViewTicket = (a: Actor, t: TicketAccessInfo) => can(a.role, "tickets.viewAll", a.settings) || involved(a, t);

/** May change status, tick the checklist, add photos and log time. */
export const canWorkOnTicket = (a: Actor, t: TicketAccessInfo) => can(a.role, "tickets.editAny", a.settings) || involved(a, t);

/** May edit the ticket's definition (title, description, priority, due date, links). */
export const canEditTicket = (a: Actor, t: TicketAccessInfo) => can(a.role, "tickets.editAny", a.settings) || t.reporterId === a.userId;
