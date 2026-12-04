# Web app shell

What every screen is built from: navigation, dialogs, the ticket drawer, the UI kit, colours, languages, formatting, dictation, theme and the PWA shell. Read this before adding or changing any screen. The data layer (`useOrg`, `useOrgQuery`, `useOrgApi`, `useAct`) is described in [../architecture.md](../architecture.md).

## Code

The web's `core/` and `app/` folders, and the `settings` feature.

| Where | Holds |
|---|---|
| `apps/web/src/main.tsx` | Providers: query client, locale, toast, confirm, router |
| `apps/web/src/App.tsx` | Route table, `Authed` gate, loading and error screens, `NoFarm` |
| `apps/web/src/app/` | `Layout.tsx` (desktop sidebar, phone header and bottom bar, quick-add button; mounts the ticket drawer and search), `FormsProvider.tsx` (every create and edit dialog, the quick-add menu), `MorePage.tsx` (phone-only hub for sections that do not fit the bottom bar) |
| `apps/web/src/core/forms.ts` | `useForms()`, `FormRequest` |
| `apps/web/src/features/tickets/drawer.tsx` | `useTicketDrawer()`, `TicketLink` |
| `apps/web/src/core/ui/` | The UI kit, imported as `core/ui`: `buttons.tsx`, `fields.tsx`, `surfaces.tsx`, `layers.tsx` (`Modal`, `useLayer()`, `useFocusTrap()`), `confirm.tsx` (`useConfirm()`), `dictation.tsx` (`DictateButton`), `cx.ts` (`cx()`) |
| `apps/web/src/core/` | `Pickers.tsx` (`PickerModal`, `MultiPick`, `useMemberItems()`), `AvatarStack.tsx`, `Brand.tsx`, `ContactActions.tsx`, `format.ts` (dates, durations, numbers), `validation.ts` (field errors for forms), `toast.tsx`, `theme.ts` |
| `apps/web/src/core/i18n/` | `index.tsx` (`useT()`, `label()`, `translator(locale)` for a document in a fixed language, such as the plant protection record in Polish), `pl.ts` and `en.ts` (the texts every screen shares, plus each feature's `pl.ts` and `en.ts` spread in) |
| `apps/web/src/features/settings/` | `SettingsPage.tsx` with `ProfilePanels.tsx`, `FarmPanels.tsx`, `CategoriesPanel.tsx`, `Panel.tsx` |
| `apps/web/src/index.css` | Design tokens (Tailwind 4 `@theme`), dark theme |
| `apps/web/index.html`, `apps/web/public/manifest.webmanifest` | PWA shell |

## Navigation

- Desktop (`lg` and wider): fixed sidebar with farm switcher, "New", search, all sections, profile and notifications.
- Phone and tablet: header (search, notifications), bottom bar with five entries (dashboard, tickets, machines, notes, more) and a floating quick-add button. Everything else is reached through `/more`.
- **Adding a screen:** the page in its feature folder, exported from the feature's `index.ts`; a route in `App.tsx`; an entry in `main` in `app/Layout.tsx`; for phones an entry in `app/MorePage.tsx` and its path in the `at(...)` list of the "more" tab so the tab highlights; a `nav.*` text.

## Dialogs and the ticket drawer

- All create and edit dialogs are owned by `FormsProvider`. Any component opens one with `useForms().open(request)`; `FormRequest` kinds are `ticket`, `note`, `asset`, `contact`, `workday` and `quick` (the quick-add menu). A new dialog gets a kind in `FormRequest` (`core/forms.ts`), a render line in `FormsProvider` and usually an entry in `QuickAdd` (both in `app/FormsProvider.tsx`). The split exists so that a feature can open any dialog without importing the feature that owns it.
- `Modal` is a bottom sheet on phones and a centred dialog on larger screens. With `onSubmit` it is a `<form>`; put the submit button in `footer`.
- A ticket opens in a drawer driven by the URL parameter `?t=<ticketId>` on whatever screen is showing. Use `useTicketDrawer().open(id)` or `<TicketLink ticketId>`; do not navigate to a ticket page (there is none).
- Destructive actions ask first: `await confirm({ title, message, confirmLabel, danger: true })` from `useConfirm()`. The confirmation can be asked from any overlay, so it is the one `Modal` with `onTop`; when it closes, focus goes back to the control that asked.
- Overlays register with `useLayer()` (scroll lock, Escape closes the top one only) and `useFocusTrap()`. `useLayer()` returns a check for "am I the top layer"; an overlay with keys of its own (the photo viewer's arrows) asks it, so the keys do nothing while a dialog is open above.
- Stacking order: ticket drawer `z-50`, dialogs and search `z-[70]`, photo viewer `z-[80]`, confirmation `z-[90]`, toasts `z-[100]`. An overlay that can be opened from another one has to sit above it.

## Forms and errors

- `useFormErrors(labels)` holds per-field errors: `form.of(path)` goes to `<Field error>`, `form.clear(path)` on edit, `form.check(errors)` for checks before sending. Pass `form` as the third argument of `act()` and server validation issues land on the right fields (paths as the API reports them, such as `details.year`).
- A failed request shows a toast. The text is `err.<code>` from i18n, or for validation errors a sentence naming each rejected field.
- Screens keep filter and view state in the URL (`useSearchParams`, `replace: true`), not in component state, so links and the back button work.

## UI kit and styling

- Use the components of `core/ui`: `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Field`, `Group`, `Toggle`, `Segmented`, `Chip`, `Card`, `Section`, `PageHeader`, `Badge`, `Avatar`, `EmptyState`, `Spinner`, `PageLoader`, `Skeleton`, `Modal`.
- Tailwind CSS 4, utility classes only. Combine classes with `cx()`, which merges conflicting utilities so a later class wins.
- Tap targets are 44 px (`min-h-tap`, `size-tap`), which is what `Button`, `IconButton` and the inputs give by default. The compact pieces are 36 px or less: `Button size="sm"`, `Chip`, the options of `Segmented`, `DictateButton`. Where one of these is used on a screen people work on by touch, give a button or chip `className={tapHeight}` and a `Segmented` switch `className={tapHeightOptions}` (both in `core/ui/buttons.tsx`): full height on the phone and tablet layout, compact on the desktop one. The fields, crops, products and economics screens do; `e2e/fixtures.ts` has `expectTapTargets()` to check it. `DictateButton` has no such switch yet, and the older screens still use the compact sizes.
- Use the semantic tokens from `index.css`, never raw colours: `bg`, `surface`, `surface-2`, `surface-3`, `line`, `fg`, `muted`, `accent`, and `primary`, `danger`, `warn`, `info` (each with a `-soft` variant); radii `tag`, `control`, `card`, `sheet`; spacing `tap` (44 px touch target), `nav`, `sidebar`. Category colours are user data and are the only inline colours.
- Dark colours are defined twice in `index.css`: under `:root[data-theme="dark"]` and under the `prefers-color-scheme: dark` media query. Change both.
- A new spacing, radius, shadow, container or animation token must also be listed in `extendTailwindMerge` in `core/ui/cx.ts`, or `cx()` will not resolve conflicts with it.
- Icons come from `lucide-react`; machine and building types use the custom set in `features/assets/assetIcons.ts` (rules in `docs/ICONS.md`). Icons that carry no meaning of their own get `aria-hidden`; an icon-only button uses `IconButton` with a `label`.
- Loading and empty states: `PageLoader` or `Skeleton` while a query is pending, `EmptyState` when a list is empty.

## Languages

- A feature's texts are in its folder: `pl.ts` defines the keys and `en.ts` is typed as `Record<keyof typeof pl, string>`, so a key missing in English fails `npm run typecheck`. `core/i18n/pl.ts` and `en.ts` hold the texts every screen shares (`common.*`, `nav.*`, `err.*`, `invalid.*`, ...) and spread each feature's dictionary in; a new feature adds one import and one spread line to each. Keys are flat strings grouped by prefix (`ticket.*`, `worktime.*`), unique across the whole app.
- `const t = useT(); t("key", { name })` fills `{name}` placeholders. With a numeric `n` and a text containing `|`, a plural form is chosen: Polish has three forms (`one|few|many`), English two (`one|other`).
- `label(t, group, value)` translates an enum value through the key `group.value` (`status.todo`, `assetType.tractor`) and falls back to the raw value.
- The language is the user's profile setting, mirrored in `localStorage`.

## Formatting

`useFmt()` gives locale-aware `day`, `dateTime`, `ago`, `due`, `range`, `minutes` ("2 h 30 min"), `hours` (decimal), `number` and `pattern`. `todayStr()` and `dayStr(date)` produce `YYYY-MM-DD` in the browser's time zone; `todayStr(n)` is the day `n` calendar days from today (the "Tomorrow" and "In a week" shortcuts of the ticket form), also across a clock change. Move a date with date-fns `addDays`, never by adding 24-hour blocks. `parseHours()` reads `8`, `7,5`, `7:30`, `8h` into minutes. `dueState(day)` classifies a day as overdue, today, soon or later.

## Dictation

`DictateButton` (Web Speech API, language from the UI) renders nothing where the browser has no speech recognition. Every longer text field should offer it: `<Field action={<DictateButton onText={(text) => setValue((p) => appendText(p, text))} />}>`.

## Theme, PWA, browser storage

- Theme: `system`, `light` or `dark`, stored per device and applied as `data-theme` on `<html>`. An inline script in `index.html` applies it before the app loads to avoid a flash.
- PWA: a web manifest and icons make the app installable. There is no service worker, so the app does not work offline.
- `localStorage` keys: `sierra.org` (current farm), `sierra.locale`, `sierra.theme`, `sierra.ticketsView`.

## Tests

Logic that needs no browser has unit tests in `apps/web/test`, run in Node without a DOM (components are not rendered there): the API client (`api.test.ts`), error texts (`queries.test.ts`), `validation.test.ts`, `format.test.ts`, `i18n.test.ts`, `ui.test.ts`, and `dictionaries.test.ts`, which fails when the two languages differ in keys, placeholders or plural forms, or when an enum value or API error code has no label.

Screens are tested in the browser: `e2e/` runs against the built app at phone and desktop size (`playwright.config.ts`). Every test registers a farm of its own through the `farm` fixture in `e2e/fixtures.ts`; `open()` and `quickAdd()` there move around the way a person does on either layout. Tests find elements by role and visible English text, so a changed label or a control without an accessible name fails a test. Navigation, languages and theme: `e2e/auth.spec.ts`, `e2e/settings.spec.ts`; serving and caching of the build: `e2e/shell.spec.ts`.

## Not built

Offline mode, push notifications, global keyboard shortcuts other than `Ctrl/⌘ K`, bulk actions in lists, drag-and-drop file upload, screenshot comparison in tests.
