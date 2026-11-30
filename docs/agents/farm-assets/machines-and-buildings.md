# Machines and buildings

The farm's registry of things tickets relate to. Both are **assets** of one table with a `kind` (`machine` or `building`); the model is meant to take more kinds later (fields, silos, livestock groups).

## Code

| Layer | File | Holds |
|---|---|---|
| Shared | `packages/shared/src/enums.ts` | `assetKinds`, `assetTypes` (allowed types per kind), `assetStatuses`, `meterKinds` |
| Shared | `packages/shared/src/schemas.ts` | `assetInput`, `assetDetailsInput`, `meterReadingInput`, `assetContactInput` |
| Shared | `packages/shared/src/types.ts` | `AssetDto` (list), `AssetDetailDto` (one asset) |
| API | `apps/api/src/features/assets/routes.ts` | All endpoints; `findAsset()`, `assertAssetIds()` |
| Web | `apps/web/src/features/assets/AssetsPage.tsx` | `/machines` and `/buildings` (one component, `kind` prop) |
| Web | `apps/web/src/features/assets/AssetPage.tsx` | `/assets/:assetId`: tickets, photos, documents, notes, details, deadlines, readings, contacts |
| Web | `apps/web/src/features/assets/AssetForm.tsx` | Create and edit dialog |
| Web | `apps/web/src/features/assets/assetIcons.ts` | Custom icon per asset type, `MachinesIcon`, `BuildingsIcon` |
| Web | `apps/web/src/features/tickets/badges.tsx` | `assetIcon()`, `AssetStatusBadge`, `assetDeadlines()` |
| Docs | `docs/ICONS.md` | Drawing rules for asset icons; `scripts/icon-sheet.ts` regenerates `docs/asset-icons.svg` |

## Data

| Table | Notes |
|---|---|
| `assets` | `kind`, `type`, `name`, `status`, `notes`, `details` (JSON), `coverFileId`, `parentId`, `deletedAt` |
| `meter_readings` | `assetId`, `kind` (`hours` or `km`), `value`, `recordedAt` (day), `recordedBy`, `note` |
| `asset_contacts` | `assetId`, `contactId`, `role` (free text such as "dealer" or "electrician") |

`details` has one shape for both kinds (`assetDetailsInput`): `make`, `model`, `year`, `plate`, `vin`, `inspectionDue`, `insuranceDue`, `serviceDue`, `address`, `areaM2`. The form decides which fields to show: machines get make to service date, buildings get address, area and year (labelled "year built").

Statuses: `operational`, `attention`, `out_of_service`, `retired`.

## API

All under `/api/o/:orgId`. Reading is open to every member; writing needs `assets.manage` unless noted.

| Method and path | Notes |
|---|---|
| `GET /assets` | Both kinds, by name, as `AssetDto` with the latest `hours` and `km` reading |
| `GET /assets/:id` | `AssetDetailDto`: adds `files`, `readings` (latest 100), `contacts` |
| `POST /assets` | `assetInput`. `type` must be listed in `assetTypes[kind]` |
| `PATCH /assets/:id` | Partial `assetInput` without `kind` |
| `DELETE /assets/:id` | Soft delete |
| `POST /assets/:id/cover` | `{ fileId }` of an image attached to this asset |
| `POST /assets/:id/readings` | `meterReadingInput`. **Any member** may record a reading |
| `DELETE /assets/:id/readings/:readingId` | The person who recorded it, or `assets.manage` |
| `PUT /assets/:id/contacts/:contactId` | Links a contact, body `{ role }`; repeating it updates the role |
| `DELETE /assets/:id/contacts/:contactId` | Unlinks |

## Rules

- `kind` cannot change after creation. `type` is validated against the kind on create and on update.
- The current meter value is the reading with the latest `recordedAt` per kind, not the highest value. Nothing checks that readings increase.
- The first photo uploaded to an asset becomes its cover. Deleting the cover photo moves the cover to the oldest remaining photo (both handled in `apps/api/src/features/files/routes.ts`).
- A deleted asset disappears from ticket and contact links because those queries join on `assets.deletedAt`; the link rows stay.
- Creating, editing and a status change write a history entry (`entityType: "asset"`), which shows in the dashboard feed. Deleting, readings and contact links are not logged.
- `parentId` (nesting, such as building, room, equipment) is validated and stored by the API, but no screen sets or shows it.

## Web

- The list filters by text and status in the browser and shows the number of open tickets per asset, counted from `useTickets()`.
- The asset page takes related tickets from `useTickets()` and linked notes from `useNotes()`; only files, readings and contact links come with the asset itself.
- Deadlines (inspection, insurance, service) and meter readings are shown for machines only. `assetDeadlines(asset, days)` returns those overdue or due within `days` (default 30); the dashboard uses it for "needs attention".
- From the asset page, "new ticket" and "note" open their forms with the asset preset (`useForms().open({ kind: "ticket", preset: { assetIds: [id] } })`).
- Managers change the status inline on the page; everything else goes through `AssetForm`.

## Adding an asset type

Add it to `assetTypes` in `packages/shared/src/enums.ts`, add `assetType.<type>` to both i18n files, and add its icon nodes in `apps/web/src/features/assets/assetIcons.ts` (TypeScript fails until every type has an icon). `docs/ICONS.md` has the drawing rules.

## Tests

Suite `assets` in `apps/api/test/api.test.ts`; `apps/api/test/assets-more.test.ts` (cover photo, deleting readings, contact links, parent and child, deleted assets). Icons and deadlines: `apps/web/test/assets-icons.test.ts` and `apps/web/test/badges.test.ts`. In the browser: `e2e/assets.spec.ts`.

## Not built

Sub-locations and child equipment in the UI, a history section on the asset page (`GET /activity?assetId=` exists and is unused), reminders for deadlines, cost tracking, maintenance schedules, a map pin for buildings.
