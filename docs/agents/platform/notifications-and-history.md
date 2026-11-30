# Notifications and change history

Two cross-cutting records written by other features: **notifications** tell a person that something concerns them; **activity** is the audit trail of what happened to a ticket or an asset. Both are written through two helpers in `apps/api/src/core/activity.ts`.

## Code

| Layer | File | Holds |
|---|---|---|
| API | `apps/api/src/core/activity.ts` | `notify()`, `logActivity()` |
| API | `apps/api/src/routes/orgs.ts` | `GET /notifications`, `POST /notifications/read` |
| API | `apps/api/src/routes/tickets.ts` | `GET /activity`; most callers of both helpers |
| Shared | `packages/shared/src/enums.ts` | `notificationTypes` |
| Shared | `packages/shared/src/types.ts` | `NotificationDto`, `ActivityDto` |
| Web | `apps/web/src/features/notifications/NotificationsPage.tsx` | `/notifications`: icon, text and target per type |
| Web | `apps/web/src/app/Layout.tsx`, `apps/web/src/app/MorePage.tsx` | Unread badge |
| Web | `apps/web/src/features/tickets/badges.tsx` | `activityText()`: one sentence per history entry |
| Web | `apps/web/src/features/tickets/TicketDrawer.tsx`, `apps/web/src/features/dashboard/DashboardPage.tsx` | Where history is shown |
| Web | `apps/web/src/core/queries.ts` | `useNotifications()`, `useActivity(limit)` |

## Notifications

Table `notifications`: `userId` (recipient), `type`, `ticketId` (optional), `actorId`, `data` (JSON), `readAt`.

| Type | Written when | Recipients | `data` |
|---|---|---|---|
| `assigned` | A ticket is created with assignees, or assignees are added | The newly assigned | |
| `status` | A ticket's status changes | Reporter and assignees | `from`, `to` |
| `mention` | A comment contains `@Full Name` | The mentioned members | |
| `comment` | A comment is added | Reporter and assignees who were not mentioned | |
| `absence` | Leave is saved | Members with `worktime.manage`, and the person concerned | `kind`, `userId`, `from`, `to`, `days` |

`notify()` never notifies the actor and writes at most one row per recipient per call.

| Method and path | Notes |
|---|---|
| `GET /api/o/:orgId/notifications` | The caller's latest 50 in this farm, with the ticket key and title joined in |
| `POST /api/o/:orgId/notifications/read` | Body `{ id }` marks one as read; an empty body marks all |

The web app polls every 60 seconds (`useNotifications`). Opening a notification marks it read and goes to the ticket drawer, or for `absence` to `/worktime` on the right person and date.

**Adding a type:** add it to `notificationTypes`; call `notify()` where the change is written (ticket handlers do it inside their transaction); in `NotificationsPage.tsx` add the icon (a `Record` over the type, so TypeScript will insist), the text, and where opening it leads; add `notif.<type>` to both i18n files.

## Change history (activity)

Table `activity`: `entityType` (`ticket` or `asset`), `entityId`, `entityLabel`, `actorId`, `action`, `data` (JSON). `entityLabel` is a snapshot ("GZD-12 Title" or the asset name) so the feed stays readable after a rename or deletion.

| Entity | `action` and `data` |
|---|---|
| Ticket | `created` (`fromNote` when converted from a note), `status` (`from`, `to`), `assigned` (`added`, `removed`), `priority` (`from`, `to`), `due` (`from`, `to`), `edited` (`fields`), `commented`, `photo` (`tag`), `file` (`tag`), `time` (`minutes`), `deleted` |
| Asset | `created`, `status` (`from`, `to`), `edited` |

Not logged: checklist changes, deleting a comment or time entry, deleting an asset, meter readings, contacts, notes, working hours and leave.

| Method and path | Notes |
|---|---|
| `GET /api/o/:orgId/activity?limit&assetId` | Latest entries of the farm, `limit` 1 to 100 (default 30); `assetId` narrows to one asset. A member without `tickets.viewAll` only gets ticket entries for tickets they may see |
| `GET /api/o/:orgId/tickets/:id` | Includes the ticket's own `activity` (latest 200) |

`activityText()` turns an entry into a sentence using the i18n keys `activity.*`; an action it does not know is shown as the raw action name.

**Adding an action:** call `logActivity()` in the transaction that makes the change, add a `case` in `activityText()`, and add the `activity.<key>` texts to both i18n files.

## Tests

Suite `tickets` ("full lifecycle") in `apps/api/test/api.test.ts` asserts history and notifications; `vacation and sick leave` asserts `absence` notifications; `restricted ticket visibility` covers the filtered feed. `apps/api/test/notifications-activity.test.ts` covers the list, marking as read and the feed's `limit` and `assetId`. History wording: `apps/web/test/badges.test.ts`. In the browser: `e2e/shell.spec.ts`.

## Not built

E-mail and push delivery, due-soon and overdue notifications, notification preferences, deleting notifications, a history section for assets in the UI, history for anything other than tickets and assets.
