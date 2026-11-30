# Photos and documents

Uploads attached to a ticket, a machine or building, or a note. Images get a preview and a thumbnail; PDFs are stored as they are. A file has no access rules of its own: it inherits those of the thing it is attached to.

## Code

Feature folder: `files`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/files/` | `enums.ts` (`fileOwnerTypes`: `ticket`, `asset`, `note`; `fileTags`: `before`, `after`, `other`, `document`), `schemas.ts` (`fileUpdateInput`), `types.ts` (`FileDto`), `contract.ts` |
| `apps/api/src/features/files/` | `routes.ts` (upload, serve, update, delete; `fileDto()`, `removeOwnerFiles()`), `owners.ts` (`FileOwner`, `registerFileOwner()`) |
| `apps/api/src/features/tickets/routes.ts`, `apps/api/src/features/assets/routes.ts`, `apps/api/src/features/notes/routes.ts` | Each registers itself as a file owner: `ticketFiles`, `assetFiles`, `noteFiles` |
| `apps/api/src/core/storage.ts` | `storage`: local disk or S3 behind one interface |
| `apps/api/src/app.ts` | Multipart limits |
| `apps/web/src/features/files/Photos.tsx` | `AddFileButton`, `Gallery`, `BeforeAfter`, `Lightbox`, `DocumentList` |
| `apps/web/src/core/queries.ts` | `useOrgApi().upload()` and `.fileUrl()` |

## Data

`files`: `ownerType` and `ownerId` (polymorphic, no foreign key), `tag`, `name`, `mime`, `size`, `width`, `height`, `caption`, `storageKey`, `previewKey`, `thumbKey`, `uploadedBy`.

Stored objects: `<orgId>/<fileId>/original`, plus `preview.jpg` and `thumb.jpg` for images. `FileDto.isImage` means "has a preview".

## API

All under `/api/o/:orgId`.

| Method and path | Notes |
|---|---|
| `POST /files` | `multipart/form-data` with text fields `ownerType`, `ownerId`, optional `tag` and `caption`, then one `file` part. Returns `FileDto` |
| `GET /files/:id/:variant` | `thumb`, `preview`, `original` or `download` (original as an attachment). A PDF has no thumb or preview, so those variants return the original |
| `PATCH /files/:id` | `tag`, `caption` |
| `DELETE /files/:id` | Removes the row and the stored objects |

There is no list endpoint: files arrive inside `TicketDetailDto.files`, `AssetDetailDto.files` and `NoteDto.files`.

## Rules

- **Access is the owner's.** The files feature knows nothing about tickets, assets or notes. Each of them registers a `FileOwner` with `registerFileOwner(type, owner)` when its routes are set up, and every file endpoint asks `fileOwner(type).access(req, ownerId, write)` first: 404 when the caller may not see the owner, 403 when writing is not permitted.

  | Owner | Read | Write (upload, retag, delete) |
  |---|---|---|
  | Ticket | may see the ticket | `canWorkOnTicket` |
  | Machine or building | any member | `assets.manage` |
  | Note | author, or anyone when the note is shared | author |

- **Allowed types:** JPEG, PNG, WebP, GIF, HEIC, HEIF and PDF; anything else is 415 `unsupported_type`. SVG and HTML are refused on purpose, because files are served from the app's own origin. An image that cannot be decoded is refused as well.
- **Size:** 25 MB (`MAX_UPLOAD_BYTES`), one file per request; larger is 413 `too_large`.
- **Processing** (sharp): rotate by EXIF, preview within 1600 px, thumbnail within 480 px, both JPEG. The original is kept unchanged. sharp runs with concurrency 1 and no cache because the production server is small; the web app uploads files one at a time.
- **Text fields must come before the file part** in the multipart body, since the server reads them while streaming the file. `useOrgApi().upload()` does this.
- **Side effects** are the owner's too, through the optional `uploaded()` and `removed()` of its `FileOwner`. A ticket upload bumps the ticket's `updatedAt` and writes a history entry (`photo` or `file`, with the tag). The first image on an asset becomes its cover; deleting the cover picks the oldest remaining image.
- **A new kind of owner** (photos on a contact, say): add it to `fileOwnerTypes`, and register a `FileOwner` in that feature's `routes.ts`. Nothing in `features/files` changes.
- **Clean-up.** Deleting a note removes its files (`removeOwnerFiles`). Soft-deleting a ticket or asset leaves the files in storage, unreachable, because the owner check answers 404.
- Converting a note to a ticket re-points the note's files to the ticket; storage keys do not change.
- Served files are cached by the browser for a year (`private, immutable`); a file never changes after upload.

## Web

- Build a URL with `orgApi.fileUrl(id, variant)`; the session cookie authorises the request, so plain `<img src>` works.
- `AddFileButton` takes an `owner` (`{ ownerType, ownerId }`), a `tag`, and uploads the picked files one by one. `accept` defaults to images; pass `application/pdf` for documents.
- `BeforeAfter` is the ticket layout (before and after side by side, then other); `Gallery` is the plain grid for assets and notes, with an optional "set as cover" action. Both open `Lightbox`, the full-screen viewer, where a user with write access can retag or delete. Deleting asks for confirmation in a dialog shown above the viewer.
- `DocumentList` shows files that are not images.

## Storage drivers

`STORAGE_DRIVER=fs` (default) writes under `FS_STORAGE_DIR` (`./.data/files`). `STORAGE_DRIVER=s3` uses `S3_BUCKET`, `S3_REGION`, and for MinIO `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`. Tests use `fs` in a temporary directory.

## Tests

`apps/api/test/files.test.ts` (thumbnails, tags, refused types, size limit, variants, upload rules) and `apps/api/test/files-permissions.test.ts` (who may attach and remove); uploads also appear in `apps/api/test/assets.test.ts` and `apps/api/test/notes.test.ts`. The helpers `multipart()`, `upload()` and `png()` in `apps/api/test/helpers.ts` build the request. CI runs the API tests a second time with the S3 driver (`TEST_STORAGE=s3`), against a stand-in for S3 inside the test process. In the browser: photos on a ticket in `e2e/tickets.spec.ts`, on a machine in `e2e/assets.spec.ts`.

## Not built

Direct-to-S3 uploads, video, audio (voice memos), several files in one request, virus scanning, a job that removes files of deleted tickets and assets.
