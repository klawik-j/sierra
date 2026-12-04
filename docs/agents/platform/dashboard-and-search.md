# Dashboard and global search

Two read-only views over data the web app has already loaded. Neither has an endpoint of its own.

## Code

Feature folders: `dashboard` and `search`, in the web app only.

| Where | Holds |
|---|---|
| `apps/web/src/features/dashboard/DashboardPage.tsx` | `/`: greeting, counters, ticket sections, `HoursCard`, `AwaySection`, machines needing attention, recent activity |
| `apps/web/src/features/search/Search.tsx` | `CommandPalette`: search over tickets, machines, buildings, contacts, notes |
| `apps/web/src/app/Layout.tsx` | Opens the palette (search button, `Ctrl/⌘ K`) |
| `apps/web/src/features/tickets/TicketRow.tsx` | `TicketList`, `smartSort()` used by the dashboard |
| `apps/web/src/features/worktime/AwayList.tsx` | `useAway()`, `AwayList` |
| `apps/web/src/features/assets/badges.tsx`, `apps/web/src/features/notifications/activity.ts` | `assetDeadlines()`, `activityText()` |

## Dashboard

Everything is computed in the browser from `useTickets()`, `useAssets()`, `useActivity(12)`, `useWorkTime()` and the planned treatments. Because those lists are already filtered by the server for the caller, the dashboard needs no permission logic beyond choosing sections.

| Section | Shown to | Source |
|---|---|---|
| Counters: mine, overdue, urgent or high, open | everyone | Open tickets; each links to `/tickets` with matching query parameters |
| My tickets | everyone | Open tickets assigned to the user |
| Overdue (other people's) and Unassigned | `tickets.editAny` | Open tickets |
| Planned treatments (`PlannedTreatments` of `fieldwork`) | everyone, when there are any | `GET /treatments?status=planned`: count, the soonest five (a treatment on several fields as one), late ones marked; each opens its season's log |
| Today's hours (`HoursCard`) | everyone | Own `work_days`; the button opens the day dialog |
| Who is away (`AwaySection`) | everyone | `useAway(30)`; privacy is already applied by the API |
| Needs attention | everyone | Assets with status `attention` or `out_of_service`, and machines with a deadline overdue or within 30 days |
| Recent activity | everyone | `GET /activity?limit=12` |

A counter that links to the ticket list must use parameters that `TicketsPage` understands (`scope`, `due`, `sort`, ...; see [../task-management/tickets.md](../task-management/tickets.md)).

## Global search

- `CommandPalette` filters `useTickets()`, `useAssets()`, `useContacts()` and `useNotes()` in the browser; there is no search endpoint. It sees exactly what the user may see.
- Matching ignores case and diacritics (`norm()`, including `ł` to `l`). At most 40 hits, grouped by kind.
- Fields searched: tickets by key, title, labels; assets by name, make, model, plate, VIN; contacts by name, company, phones, e-mail, address; notes by title and body.
- Picking a hit: a ticket opens the drawer, an asset goes to `/assets/:id`, a contact goes to `/contacts?q=<name>`, a note opens the note dialog.
- To make a new kind of record searchable, add a loop over its query hook in `hits` with a `run` action.

## Tests

In the browser: `e2e/shell.spec.ts` (dashboard counters and their links, search across tickets, machines and contacts).

## Not built

Searching team members, comments or ticket descriptions (the ticket list does not carry them); server-side search; a configurable dashboard; reports and charts.
