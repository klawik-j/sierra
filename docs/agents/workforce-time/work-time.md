# Working hours

Each person records one total of hours per calendar day, as the basis for pay. Managers see and correct everyone's hours and export them. Sierra counts hours only; it does not calculate pay.

A day is one of three kinds: `work` (hours), `vacation` or `sick`. All three live in the same table and the same dialog. This file covers hours and the shared model; leave rules are in [leave.md](leave.md).

## Code

Feature folder: `worktime` (hours and leave together).

| Where | Holds |
|---|---|
| `packages/shared/src/features/worktime/` | `enums.ts` (`dayKinds`, `absenceKinds`, `ABSENCE_MAX_DAYS_AHEAD`), `rules.ts` (`canEditWorkDay()`, `workDayWindowStart()`), `schemas.ts` (`workDayInput`, `absenceInput`), `types.ts` (`WorkTimeDto`, `WorkDayDto`, `WorkTicketTimeDto`, `AbsenceDto`), `contract.ts` |
| `apps/api/src/features/worktime/routes.ts` | All endpoints; `assertEditable()`, `localDay()` |
| `apps/web/src/features/worktime/` | `WorkTimePage.tsx` (`/worktime`), `PersonMonth.tsx` (one person's month), `TeamOverview.tsx` (the team by day, week or month; CSV export), `overviewParts.tsx`, `WorkDayForm.tsx` (the dialog for one day: hours, or leave) with `WorkDayTickets.tsx` (time on tickets that day), `queries.ts` (`useWorkTime(from, to, userId?)`) |
| `apps/web/src/features/dashboard/DashboardPage.tsx` | `HoursCard`: today's hours |
| `apps/web/src/core/format.ts` | `parseHours()`, `todayStr()`, `dayStr()`, `useFmt().hours()` |

## Data

`work_days`: primary key (`orgId`, `userId`, `date`), so at most one row per person and day. Columns: `kind` (`work`, `vacation`, `sick`), `minutes` (0 for leave), `note`, `updatedBy`, `updatedAt`.

Time logged on tickets is a different table (`time_logs`, see [../task-management/tickets.md](../task-management/tickets.md)). The two are independent and do not have to add up; this feature only shows ticket time next to the day.

## API

All under `/api/o/:orgId`.

| Method and path | Notes |
|---|---|
| `GET /worktime?from&to[&userId]` | `WorkTimeDto` for a range of at most 400 days: `days` (full rows), `ticketTime` (minutes per person, day and ticket), `absences` (who is away, see leave) |
| `PUT /worktime/:userId/:date` | `workDayInput`. Sets the day, replacing whatever was recorded. `kind: "work"` needs 1 to 1440 minutes |
| `DELETE /worktime/:userId/:date` | Removes the day's record |

## Rules

- **Who sees what.** With `worktime.manage` (owner, admin): everyone's rows, optionally narrowed by `userId`. Without it: `days` and `ticketTime` contain only the caller's own data, and the `userId` parameter is ignored.
- **Who may write.** `canEditWorkDay(actor, userId, date, today)`: a manager any day of any member; anyone else only their own days from the 1st of the previous month onwards (`workDayWindowStart`). An older day answers 403 `worktime_locked`. Writing someone else's day without `worktime.manage` answers 404.
- **No hours in the future.** A `work` day later than tomorrow on the server's clock answers 400 `future_date`. The one day of tolerance is for clients ahead of the server's time zone; the web form itself stops at today.
- **"Today" is the server process's local date** (`localDay()`), which is why production runs with `TZ=Europe/Warsaw`. The web app uses the browser's local date.
- **Former members stay correctable.** The target only needs a membership row, active or not, because past months still matter for payroll.
- **Corrections are visible.** `updatedBy` differs from `userId` when a manager changed the entry; the UI shows who.
- Saving the same day again replaces the entry (upsert). There is no history of changes to hours.

## Web

- `/worktime` state is in the URL: `tab=mine` (managers default to the team view), `user=<id>` (a manager drilled into one person), `period` (`day`, `week`, `month`; default week; a single person is always shown by month), `date` (anchor day, default today). Weeks start on Monday.
- `PersonMonth` lists every past day of the month, newest first, plus future days that have leave. It also loads the whole calendar year to count vacation and sick days.
- `Team` shows a day list, or a people by days grid for week and month. A cell opens that person's day; a name opens that person's month. People listed: active members plus anyone with a record in the period.
- The CSV export is built in the browser from the grid (`exportCsv` in `Team`): `;` and decimal comma for Polish, `,` and a dot for English, with a BOM. Leave is written as a letter code (i18n keys `absence.code.vacation`, `absence.code.sick`) so the sheet still sums hours; the last columns count vacation and sick days.
- The day dialog is opened with `useForms().open({ kind: "workday", userId?, date?, dayKind? })` from the page, the dashboard card, the quick-add menu and the "who is away" list.
- Hours are typed freely and parsed by `parseHours`: `8`, `7,5`, `7.5`, `7:30`, `8h`. The API only takes minutes.
- In the dialog a person can also add time to a ticket for that day. This calls `POST /tickets/:id/time` and is offered only on one's own day, since ticket time is always logged for the caller.

## Tests

`apps/api/test/worktime.test.ts`. The edit window: `packages/shared/test/permissions.test.ts`; input rules: `packages/shared/test/worktime-schemas.test.ts`; parsing and formatting hours: `apps/web/test/format.test.ts`. In the browser: `e2e/worktime.spec.ts` (logging and correcting hours, time on a ticket from the day's dialog, the team overview, the payroll sheet).

## Not built

Hourly rates and pay, overtime and weekend rules, monthly approval and locking, start and end times or a clock-in button, reminders to people who have not logged the day, a server-side export.
