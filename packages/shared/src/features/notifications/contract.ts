import type { OkDto } from "../../core/types";
import type { ActivityDto, NotificationDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface NotificationsRoutes {
  "GET /notifications": { res: NotificationDto[] };
  /** One notification, or all of them when `id` is left out. */
  "POST /notifications/read": { body: { id?: string }; res: OkDto };
  "GET /activity": { query: { limit?: number; assetId?: string }; res: ActivityDto[] };
}
