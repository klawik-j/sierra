# Notes

Quick free-form notes, usually dictated on a phone. A note is private to its author unless it is shared with the farm. It can carry photos, be linked to a machine or building, and be turned into a ticket with one tap.

## Code

Feature folder: `notes`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/notes/` | `schemas.ts` (`noteInput`), `types.ts` (`NoteDto`), `contract.ts` |
| `apps/api/src/features/notes/routes.ts` | All endpoints; `visibleTo()`, `findOwnNote()`, `assertLinks()`; the note's file rules (`noteFiles`) |
| `apps/web/src/features/notes/` | `NotesPage.tsx` (`/notes`: `QuickNote` capture box, filter (all, mine, shared), cards), `NoteForm.tsx` (create and edit, photos, "turn into a ticket"), `queries.ts` (`useNotes()`) |
| `apps/web/src/core/ui/dictation.tsx` | `DictateButton`, `appendText()` |
| `apps/web/src/features/assets/AssetPage.tsx` | Notes linked to a machine or building |

## Data

`notes`: `authorId`, `title` (optional), `body`, `shared`, and three optional links: `ticketId`, `assetId`, `contactId`. Photos are `files` rows with `ownerType: "note"`.

## API

All under `/api/o/:orgId`.

| Method and path | Notes |
|---|---|
| `GET /notes` | The caller's own notes plus shared notes, latest change first, each with its `files` |
| `POST /notes` | `noteInput`. Any member |
| `PATCH /notes/:id` | Partial `noteInput`. Author only |
| `DELETE /notes/:id` | Author only. Deletes the row and its files from storage |
| `POST /notes/:id/convert` | Author only, needs `tickets.create`. Returns `{ id, key }` of the new ticket, or of the ticket the note already has |

## Rules

- **Visibility.** A member sees a note when they wrote it, or when it is `shared` and they have `notes.viewShared` (every role has it today). A note that is not visible answers 404.
- **Only the author changes a note.** Owners and admins cannot edit or delete someone else's note, shared or not; that answers 403.
- **Links are checked.** `assetId` and `contactId` must be live rows of the farm; `ticketId` must be a ticket the caller may see.
- **Convert.** The ticket title is the note title, else the first non-empty line of the body, else "Note" (cut to 200 characters). The body becomes the description, the linked asset is linked to the ticket, the note's photos are moved to the ticket (their `ownerType` and `ownerId` are rewritten), and the note keeps existing with `ticketId` set. The ticket gets a number the same way as `POST /tickets` and a history entry `created` with `fromNote: true`. The contact link is not carried over and nobody is notified.
- **Convert happens once.** A note with a `ticketId` (converted before, or linked to a ticket through the API) is not converted again: the call answers 200 with that ticket's `{ id, key }` and creates nothing, or 404 when the author may no longer see that ticket. The note row is locked for the check, so a double tap gives one ticket. A deleted ticket does not count: the note is converted into a new ticket and points at that one from then on (photos that went to the deleted ticket stay with it). The web app does not offer this last case: it hides the button for any note with a `ticketId`.
- Photo access follows the note: only the author may add or remove photos; readers of a shared note may view them.

## Web

- `QuickNote` on `/notes` is the shortest path: dictate or type, optionally share, save. It posts only `body` and `shared`.
- `NoteForm` is opened with `useForms().open({ kind: "note", note?, preset? })`. Photos picked before the note exists are uploaded right after it is created.
- The form only offers a link to a machine or building. `ticketId` and `contactId` can arrive through `preset`, but no screen passes them yet.
- "Turn into a ticket" is shown for a saved note without `ticketId` when the user has `tickets.create`; afterwards the new ticket opens in the drawer.
- Dictation: `DictateButton` uses the browser's Web Speech API in the UI language and is hidden where the browser lacks it. Any longer text field in the app can get one: `<Field action={<DictateButton onText={(text) => setValue((p) => appendText(p, text))} />}>`.

## Tests

`apps/api/test/notes.test.ts`. Input rules: `packages/shared/test/notes-schemas.test.ts`. In the browser: `e2e/notes.spec.ts`.

## Not built

Recorded voice memos with server-side transcription, AI clean-up of dictated text, notes linked to a ticket or contact from the UI, sharing with selected people.
