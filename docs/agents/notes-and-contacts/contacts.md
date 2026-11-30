# Contacts

The farm's directory of outside people and companies: mechanics, dealers, suppliers, vets, insurers. Every phone number, e-mail, address and website in the app is actionable with one tap; the same components are used for team members' numbers.

## Code

Feature folder: `contacts`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/contacts/` | `enums.ts` (`contactCategories`), `schemas.ts` (`contactInput`), `types.ts` (`ContactDto`), `contract.ts` |
| `apps/api/src/features/contacts/routes.ts` | Contact endpoints; `assertContactIds()` |
| `apps/api/src/features/assets/routes.ts` | Linking a contact to a machine or building |
| `apps/web/src/features/contacts/` | `ContactsPage.tsx` (`/contacts`: search, category filter, cards), `ContactForm.tsx` (create and edit), `items.tsx` (`useContactItems()` for pickers), `queries.ts` (`useContacts()`) |
| `apps/web/src/core/ContactActions.tsx` | `ContactButtons`, `ContactIcons`, `PhoneLink`, `MailLink`, `MapLink` and the `telHref`, `smsHref`, `mailHref`, `mapsHref`, `webHref` builders; in core because the team, tickets and assets use them too |

## Data

- `contacts`: `name`, `company`, `category`, `phone`, `phone2`, `email`, `address`, `website`, `notes`, `deletedAt`.
- `asset_contacts`: contact linked to a machine or building, with a free-text `role`.
- `ticket_contacts`: contact linked to a ticket.

## API

All under `/api/o/:orgId`.

| Method and path | Permission | Notes |
|---|---|---|
| `GET /contacts` | member | Whole directory by name; each `ContactDto` lists the `assets` it is linked to |
| `POST /contacts` | `contacts.manage` | `contactInput` |
| `PATCH /contacts/:id` | `contacts.manage` | Partial |
| `DELETE /contacts/:id` | `contacts.manage` | Soft delete |

Links are made from the other side: `PUT` and `DELETE /assets/:id/contacts/:contactId` (see [../farm-assets/machines-and-buildings.md](../farm-assets/machines-and-buildings.md)) and `contactIds` on a ticket (see [../task-management/tickets.md](../task-management/tickets.md)).

## Rules

- Every member sees the whole directory, including notes on contacts. Only owner and admin change it.
- A deleted contact disappears from ticket and asset links because those queries join on `contacts.deletedAt`.
- `email` may be empty; when present it must be a valid address and is stored lower-case. `website` is free text; `webHref` adds `https://` when the scheme is missing.

## Web

- `/contacts` keeps `q` and `category` in the URL and filters in the browser. Global search sends the user to `/contacts?q=<name>`.
- Tap-to-act builders: `tel:` and `sms:` with everything but digits and `+` stripped, `mailto:` with an optional subject (the ticket drawer passes the ticket key and title), Google Maps directions for an address.
- Use `ContactButtons` for the large labelled actions on a card and `ContactIcons` for a compact row. They are used on contact cards, the ticket drawer, the asset page and the team page.
- `ContactForm` is opened with `useForms().open({ kind: "contact", contact? })`.
- Adding a category: add it to `contactCategories` and add `contactCat.<category>` to the feature's `pl.ts` and `en.ts`.

## Tests

`apps/api/test/contacts.test.ts`; foreign ids in `apps/api/test/tenancy.test.ts`, contact links in `apps/api/test/assets.test.ts` and `apps/api/test/tickets.test.ts`. Input rules: `packages/shared/test/contacts-schemas.test.ts`. Call, text, e-mail and map links: `apps/web/test/contact-actions.test.ts`. In the browser: `e2e/contacts.spec.ts`.

## Not built

Tags, importing or exporting vCards, a WhatsApp link, limiting employees to contacts linked to their tickets, more than two phone numbers.
