# Tickets

A ticket is a unit of work: a repair, a chore, an inspection. In Polish a ticket is called "zadanie". This is the core feature; it covers the ticket itself, assignment, the status workflow, the list and board, and what happens inside a ticket: checklist, comments with mentions, time spent, history. Ticket categories are covered here too.

Photos and documents on a ticket: [../platform/files-and-photos.md](../platform/files-and-photos.md). Notifications and the history log: [../platform/notifications-and-history.md](../platform/notifications-and-history.md).

## Code

| Layer | File | Holds |
|---|---|---|
| Shared | `packages/shared/src/enums.ts` | `ticketStatuses`, `openStatuses`, `isOpenStatus()`, `priorities` |
| Shared | `packages/shared/src/permissions.ts` | `canViewTicket()`, `canWorkOnTicket()`, `canEditTicket()` |
| Shared | `packages/shared/src/schemas.ts` | `ticketInput`, `ticketCreateInput`, `commentInput`, `checklistItemInput`, `checklistItemUpdate`, `timeLogInput`, `categoryInput` |
| Shared | `packages/shared/src/types.ts` | `TicketDto` (list), `TicketDetailDto` (one ticket) |
| API | `apps/api/src/routes/tickets.ts` | All ticket endpoints and `GET /activity` |
| API | `apps/api/src/features/tickets/access.ts` | `loadTicket()`, `touchTicket()` |
| API | `apps/api/src/routes/orgs.ts` | Category endpoints |
| Web | `apps/web/src/features/tickets/TicketsPage.tsx` | `/tickets`: list, board, filters |
| Web | `apps/web/src/features/tickets/TicketDrawer.tsx` | One ticket: status, people, checklist, photos, time, comments, history |
| Web | `apps/web/src/features/tickets/TicketForm.tsx` | Create and edit dialog |
| Web | `apps/web/src/features/tickets/TicketRow.tsx` | `TicketRow`, `TicketList`, `TicketCounters`, `smartSort()` |
| Web | `apps/web/src/features/tickets/drawer.tsx` | `useTicketDrawer()`, `TicketLink` |
| Web | `apps/web/src/features/tickets/badges.tsx` | `StatusBadge`, `statusMeta`, `PriorityMark`, `DueBadge`, `CategoryTag`, `AvatarStack` |
| Web | `apps/web/src/features/settings/SettingsPage.tsx` | `Categories` panel |

## Data

| Table | Notes |
|---|---|
| `tickets` | `number` (unique per farm), `title`, `description`, `status`, `priority`, `categoryId`, `reporterId`, `dueDate` (day), `estimateMinutes`, `labels` (JSON array), `completedAt`, `deletedAt` |
| `ticket_assignees`, `ticket_assets`, `ticket_contacts` | Link tables to users, machines or buildings, contacts |
| `checklist_items` | `text`, `done`, `position` |
| `comments` | `authorId`, `body` |
| `time_logs` | `userId`, `minutes`, `date` (day), `note` |
| `categories` | `name`, `color` (`#rrggbb`), `sortOrder`; per farm |

Statuses: `todo`, `in_progress`, `blocked`, `done`, `cancelled`. The first three are "open". Priorities: `low`, `normal`, `high`, `urgent`.

The key shown to users (`GZD-12`) is not stored: it is `ticketPrefix-number`, built on read.

## Who may do what

Three helpers decide everything; "involved" means reporter or assignee.

| Helper | True when | Gates |
|---|---|---|
| `canViewTicket` | `tickets.viewAll` or involved | Seeing the ticket, commenting |
| `canWorkOnTicket` | `tickets.editAny` or involved | Status, checklist, photos and documents, logging time |
| `canEditTicket` | `tickets.editAny` or reporter | Title, description, priority, category, due date, estimate, labels, linked assets and contacts |

Further: creating needs `tickets.create`; deleting needs `tickets.delete`; changing assignees needs `tickets.assign`, except that anyone who can see a ticket may add or remove themselves ("take" a ticket). A comment or time entry can be deleted by its author or with `tickets.editAny`.

`loadTicket(req, id)` applies `canViewTicket` and answers 404 for a ticket the caller may not see. Use it at the start of every handler that takes a ticket id.

## API

All under `/api/o/:orgId`.

| Method and path | Notes |
|---|---|
| `GET /tickets` | Every ticket the caller may see, newest first, as `TicketDto` with counters (`spentMinutes`, `commentCount`, `photoCount`, `checklistDone`, `checklistTotal`). No paging, no server-side filters |
| `GET /tickets/:id` | `TicketDetailDto`: adds `description`, `checklist`, `comments`, `timeLogs`, `files`, `activity` (latest 200) |
| `POST /tickets` | `ticketCreateInput` (includes `checklist: string[]`). Returns `{ id, key }` |
| `PATCH /tickets/:id` | Partial `ticketInput`. Each group of fields is checked against its own rule above |
| `DELETE /tickets/:id` | Soft delete |
| `POST /tickets/:id/comments`, `DELETE /tickets/:id/comments/:subId` | |
| `POST /tickets/:id/checklist`, `PATCH` and `DELETE /tickets/:id/checklist/:subId` | PATCH takes `text` and/or `done` |
| `POST /tickets/:id/time`, `DELETE /tickets/:id/time/:subId` | `timeLogInput`: 1 to 1440 minutes, a day, optional note |
| `POST /categories`, `PATCH /categories/:id`, `DELETE /categories/:id` | `categories.manage`. Categories are read from `GET /bootstrap` |

## Rules

- **Numbering.** `POST /tickets` increments `organizations.ticketSeq` and inserts the ticket in one transaction; the row lock on the farm keeps numbers unique per farm. Anything else that creates tickets must do the same (`POST /notes/:id/convert` does).
- **References.** `assigneeIds` must be active members, `assetIds` and `contactIds` live rows of the same farm, `categoryId` a category of the farm; otherwise 400 `invalid_reference`.
- **PATCH semantics.** `assetIds` and `contactIds` replace the whole set. `assigneeIds` is diffed against the current assignees. Only keys present in the body are touched. An id listed twice in any of the three counts once, on create and on edit.
- **Status.** Any status can follow any other. `completedAt` is set when the status becomes `done` and cleared otherwise.
- **Reporter** is always the creator and cannot be changed.
- **Time on a ticket** is always logged for the caller (`userId` is not accepted from the client) and its date is not restricted. It is independent of the daily working hours in [../workforce-time/work-time.md](../workforce-time/work-time.md), which only display it.
- **Mentions.** A comment mentions a member when it contains `@` followed by the member's full name, matched as plain text against active members.
- **Side effects of a write.** Status, assignee, priority, due date and other edits each write a history entry; comments, time entries and uploads do too. Checklist changes and deletions of comments or time entries write no history. Who is notified is listed in the notifications file.
- **Deleting a category** sets `categoryId` to null on its tickets (foreign key).
- **Deleted tickets** stay in the database with their comments, time and files; no screen shows them and there is no restore.

## Web

- `/tickets` keeps its whole state in the URL: `view` (`list` or `board`, also remembered in `localStorage` key `sierra.ticketsView`), `scope` (`open`, `mine`, `all`), `sort` (`smart`, `newest`, `updated`, `priority`), `q`, `assignee` (a user id or `none`), `priority`, `category`, `asset`, `due=overdue`. Filtering, searching and sorting run in the browser over `useTickets()`.
- The board has four columns (`todo`, `in_progress`, `blocked`, `done`); cancelled tickets only appear in the list with scope `all`. The done column shows the last 14 days unless the scope is `all`. Dragging a card to another column changes the status; a card is draggable only when `canWorkOnTicket`.
- A ticket opens in `TicketDrawer`, mounted once in `Layout` and driven by the `?t=<ticketId>` query parameter, so it works on top of any screen and as a deep link. Open one with `useTicketDrawer().open(id)` or render a `TicketLink`.
- The drawer footer offers the one obvious next step for the current status (start, done, resume, reopen), "blocked" while in progress, and a photo button that tags the photo "before" on a to-do ticket and "after" otherwise.
- `TicketForm` is opened with `useForms().open({ kind: "ticket", ticket?, preset? })`. When editing it sends only the fields that changed: the history stays meaningful, and an untouched field (assignees, for example) is not checked against a permission the user may lack. After creating, it opens the new ticket in the drawer.
- `smartSort` is the default order everywhere tickets are listed: open first, then due date, priority, status, newest.

## Tests

Suites `tickets`, `restricted ticket visibility` and `roles` ("employee ticket permissions") in `apps/api/test/api.test.ts`; `apps/api/test/tickets-more.test.ts` (categories, ticket fields, deleting comments, checklist items and time). List ordering: `apps/web/test/tickets-row.test.ts`. In the browser: `e2e/tickets.spec.ts`.

## Not built

Calendar view, saved filters, trash with restore, custom workflows or renamed statuses, recurring tickets, due-soon and overdue notifications (the dashboard shows them instead), a timer, editing a comment.
