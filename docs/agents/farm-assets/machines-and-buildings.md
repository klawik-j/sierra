# Machines and buildings

The farm's registry of things tickets relate to. Both are **assets** of one table with a `kind` (`machine`, `building` or `field`); the model is meant to take more kinds later (silos, livestock groups). Fields have land data of their own and are described in [fields.md](fields.md); this file covers what all kinds share and what is specific to machines and buildings.

## Code

Feature folder: `assets`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/assets/` | `enums.ts` (`assetKinds`, `assetTypes` (allowed types per kind), `assetStatuses`, `meterKinds`), `schemas.ts` (`assetInput`, `assetDetailsInput`, `meterReadingInput`, `assetContactInput`), `types.ts` (`AssetDto` for lists, `AssetDetailDto` for one asset), `contract.ts` |
| `apps/api/src/features/assets/` | `routes.ts` (all endpoints; the asset's file rules and cover photo, `assetFiles`), `access.ts` (`findAsset()`, `assertAssetIds()`) |
| `apps/web/src/features/assets/` | `AssetsPage.tsx` (`/machines` and `/buildings`, one component with a `kind` prop; fields have `FieldsPage` in `features/fields`), `AssetPage.tsx` (`/assets/:assetId`: tickets, photos, documents, notes, details, deadlines, contacts) with `AssetReadings.tsx` and `LinkContact.tsx`, `AssetForm.tsx` (create and edit), `assetIcons.ts` (custom icon per asset type, `MachinesIcon`, `BuildingsIcon`, `FieldsIcon`), `kinds.tsx` (`assetKindMeta`, `AssetKindTabs`: the list path, label and icons of each kind), `badges.tsx` (`assetIcon()`, `AssetStatusBadge`, `assetDeadlines()`), `items.tsx` (`useAssetItems()` for pickers), `queries.ts` (`useAssets()`, `useAsset()`) |
| `docs/ICONS.md` | Drawing rules for asset icons; `scripts/icon-sheet.ts` regenerates `docs/asset-icons.svg` |

## Data

| Table | Notes |
|---|---|
| `assets` | `kind`, `type`, `name`, `status`, `notes`, `details` (JSON), `coverFileId`, `parentId`, `deletedAt` |
| `meter_readings` | `assetId`, `kind` (`hours` or `km`), `value`, `recordedAt` (day), `recordedBy`, `note` |
| `asset_contacts` | `assetId`, `contactId`, `role` (free text such as "dealer" or "electrician") |

`details` has one shape for all kinds (`assetDetailsInput`): `make`, `model`, `year`, `plate`, `vin`, `inspectionDue`, `insuranceDue`, `serviceDue`, `address`, `areaM2`, `usableAreaHa`. The form decides which fields to show: machines get make to service date, buildings get address, area and year (labelled "year built"), fields get the usable area in hectares and no condition.

Statuses: `operational`, `attention`, `out_of_service`, `retired`.

## API

All under `/api/o/:orgId`. Reading is open to every member; writing needs `assets.manage` unless noted.

| Method and path | Notes |
|---|---|
| `GET /assets` | All kinds, by name, as `AssetDto` with the latest `hours` and `km` reading |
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
- The first photo uploaded to an asset becomes its cover. Deleting the cover photo moves the cover to the oldest remaining photo (both in `assetFiles`, the file owner the asset routes register).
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

Add it to `assetTypes` in `packages/shared/src/features/assets/enums.ts`, add `assetType.<type>` to `pl.ts` and `en.ts` in `apps/web/src/features/assets/`, and add its icon nodes in `apps/web/src/features/assets/assetIcons.ts` (TypeScript fails until every type has an icon). `docs/ICONS.md` has the drawing rules.

## Tests

`apps/api/test/assets.test.ts` and `apps/api/test/assets-rules.test.ts` (cover photo, deleting readings, contact links, parent and child, deleted assets). Input rules: `packages/shared/test/assets-schemas.test.ts`. Icons and deadlines: `apps/web/test/assets-icons.test.ts` and `apps/web/test/badges.test.ts`. In the browser: `e2e/assets.spec.ts`.

## Not built

Sub-locations and child equipment in the UI, a history section on the asset page (`GET /activity?assetId=` exists and is unused), reminders for deadlines, cost tracking, maintenance schedules, a map pin for buildings.
