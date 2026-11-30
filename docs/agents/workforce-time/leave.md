# Vacation and sick leave

A day of leave is a `work_days` row with `kind` `vacation` or `sick` and 0 minutes. Leave is entered as a from-to range, may lie in the future, and is shown to the team with privacy rules. Read [work-time.md](work-time.md) first: the table, the day endpoints, the edit window and the screens are shared.

## Code

| Layer | File | Holds |
|---|---|---|
| API | `apps/api/src/features/worktime/routes.ts` | `POST /absences`, `DELETE /absences`, `notifyAbsence()`, the `absences` part of `GET /worktime` |
| Shared | `packages/shared/src/schemas.ts` | `absenceInput` |
| Shared | `packages/shared/src/types.ts` | `AbsenceDto`, `AbsenceResultDto` |
| Web | `apps/web/src/features/worktime/WorkDayForm.tsx` | Range entry, editing a whole period |
| Web | `apps/web/src/features/worktime/absences.ts` | `toPeriods()`, `countDays()`, `shiftDay()` |
| Web | `apps/web/src/features/worktime/AwayList.tsx` | `useAway(daysAhead)`, `AwayList`: "who is away" |
| Web | `apps/web/src/features/tickets/badges.tsx` | `AbsenceBadge`, `absenceMeta` |
| Web | `apps/web/src/features/worktime/WorkTimePage.tsx`, `apps/web/src/features/dashboard/DashboardPage.tsx` | Where leave is shown and counted |
| Web | `apps/web/src/features/notifications/NotificationsPage.tsx` | Text and target of `absence` notifications |

## API

All under `/api/o/:orgId`.

| Method and path | Notes |
|---|---|
| `POST /absences` | `absenceInput`: `userId`, `kind`, `from`, `to`, `weekdaysOnly` (default true), `note`. Returns `AbsenceResultDto`: `saved` days and `skipped` days. 400 `no_days` when the range contains no day to mark |
| `DELETE /absences?userId&from&to` | Removes leave rows in the range; returns `{ removed }` |
| `PUT /worktime/:userId/:date` with `kind: "vacation"` or `"sick"` | One explicit day |
| `GET /worktime` | `absences`: `{ userId, date, kind }` for the whole team, filtered by the privacy rules below |

## Rules

- **Hours are never overwritten by a range.** `POST /absences` skips days that already have a `work` row and reports them in `skipped`. It does overwrite leave of the other kind. `DELETE /absences` only removes rows whose kind is not `work`.
- **A single day is explicit.** `PUT /worktime/:userId/:date` replaces whatever the day held, including recorded hours. The web form uses it when the range is one day.
- **How far ahead.** Leave may end at most `ABSENCE_MAX_DAYS_AHEAD` (366) days after today, otherwise 400 `too_far_ahead`.
- **Who may enter.** Same rule as hours (`canEditWorkDay`), checked against the first day of the range: a person for themselves from the 1st of the previous month, with no upper limit other than the one above; a manager for anyone, any date.
- **Privacy.** Vacation dates are visible to every member. Sick leave is visible only to the person and to members with `worktime.manage`. Notes on leave travel only in `days`, which contains one's own rows or, for managers, everyone's. `AbsenceDto` has no note on purpose; do not add one.
- **Notifications.** When leave is saved, members with `worktime.manage` and the person concerned get an `absence` notification, except whoever made the change. A single-day `PUT` notifies only when the kind actually changes. Cancelling leave notifies nobody.
- **Weekends.** With `weekdaysOnly`, Saturdays and Sundays inside the range get no row. There is no holiday calendar.

## Web

- There is no "period" on the server, only days. `toPeriods()` groups consecutive leave days of one person and kind into a period; a weekend in between does not split it.
- Opening a leave day in `WorkDayForm` loads 45 days either side and shows the whole period. Saving an edited period posts the new range, then deletes whatever part of the original range now falls outside it. Deleting removes the original range.
- The dialog shows how many days the range will mark before saving (`countDays`), and reports skipped days in a toast afterwards.
- `useAway(daysAhead)` returns periods running now or starting within the horizon, built from `absences`, so it already respects privacy. `AwayList` lets a row be opened only by the person or a manager.
- Leave appears in: the "who is away" section on the dashboard and on `/worktime`, a person's month (future days are marked as planned), the team day list and grid, the per-person and per-year counts, and the CSV export.

## Tests

Suite `vacation and sick leave` in `apps/api/test/api.test.ts`. Grouping days into periods: `apps/web/test/worktime-absences.test.ts`. In the browser: `e2e/worktime.spec.ts`.

## Not built

Leave requests that need approval, entitlement and remaining balance, half days, other kinds (unpaid, on demand, childcare), public holidays, a warning when assigning a ticket to someone who is away, e-mail or push notification.
