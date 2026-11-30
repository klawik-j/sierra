import type { NotificationType } from "./enums";

export interface ActivityDto {
  id: string;
  entityType: "ticket" | "asset";
  entityId: string;
  /** Display label of the entity at the time of the event (ticket key + title, asset name). */
  entityLabel: string;
  actorId: string | null;
  action: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  ticketId: string | null;
  ticketKey: string | null;
  ticketTitle: string | null;
  actorId: string | null;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}
