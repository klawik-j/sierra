# Sierra — Requirements (v0.8)

Status: **MVP implemented**, plus fields with a map and Geoportal import, crops, treatments (also on several fields at once, and planned) and yields per field, farm economics and satellite layers (see §11 for what is built and §10 for the defaults chosen) · Date: 2026-12-04

## 1. Vision

Sierra is a web platform for managing day-to-day work on a farm: who does what, on which machine or building, by when, with photo evidence.

- **Now:** an internal tool for one family farm.
- **Later:** potentially sold as SaaS to other farms. Every architectural decision must assume **many independent farms (tenants)** from day one, even if only one exists at first.

Design goals: visually pleasant, fast, simple enough for non-technical users.

- **The phone is the primary device** — owners and employees use Sierra mostly in the field, in the barn, or next to a machine. Every feature must be fully usable on a phone first.
- **The desktop is a first-class citizen, not an afterthought** — planning, reviewing tickets, and managing the machine park happen at a computer, so wide screens get dedicated, richer layouts (see §5).
- **Talk instead of type** — anywhere you can type longer text, you can dictate it.
- **Tap to act** — phone numbers, emails, and addresses are always actionable (call, write, navigate).

## 2. Glossary

| Term | Meaning |
|---|---|
| Organization (tenant) | One farm/business. All data belongs to exactly one organization. |
| User | A person with a login. Can be a member of one or more organizations. |
| Membership | User ↔ organization link carrying the user's **role** in that organization. |
| Ticket | A unit of work (repair, task, inspection, chore). |
| Asset | Something tickets can relate to: a **Machine**, a **Building** or a **Field**; designed to be extended (e.g. silo, livestock group). |
| Field | A piece of land farmed as one unit. An asset, so it has tickets, photos, notes and history. It lies on one or more parcels and has its own boundary. |
| Season | A crop year, named by its harvest year: winter wheat sown in autumn 2026 belongs to season 2027 ("Zbiór 2027"). |
| Crop (uprawa) | What a field grows in a season. Usually one per field and season; a catch crop or a split field adds more. |
| Treatment (zabieg) | One operation on a field: tillage, sowing, fertilizing, spraying, harvest, other; with the products used and their doses. |
| Product (środek) | Something the farm applies to fields: fertilizer, plant protection product, seed, other. The farm keeps its own list. |
| Purchase (zakup) | A purchase document (invoice, receipt) with lines: product, quantity, unit, net and gross amount. Prices the products used in treatments. |
| Cost / revenue | Money spent or earned that is not a product used on a field: services, fuel, rent, taxes; crop sales, harvest valued, subsidies. Belongs to a field (and crop), a crop on every field, or the whole farm, in a season. |
| Cost basis | Whether the farm counts net amounts (active VAT payer) or gross (flat-rate farmer, rolnik ryczałtowy). |
| Yield (plon) | What a field gave in a season, in total, in a unit (t, dt, kg, pieces). |
| Parcel | A cadastral parcel (działka ewidencyjna) from the land register, identified by its TERYT-based number (e.g. `300303_2.0006.64`). It has an official registered area. One parcel can hold several fields. |

## 3. Users and roles

Roles are per organization (a person may be an owner on one farm and an employee on another).

| Role | Intended for | Summary |
|---|---|---|
| **Owner** | Farm owner(s) | Everything, including organization settings, billing (future), deleting the organization, managing admins. |
| **Admin / Manager** | Family member or foreman running daily operations | Manage users (except owners), tickets, assets, categories. |
| **Employee** | Farm worker | Sees tickets assigned to them (and optionally all open tickets), updates status, comments, uploads photos, logs time. Read-only view of assets. |
| **Guest / Contractor** *(optional, later)* | External mechanic, vet, service company | Sees only tickets explicitly shared/assigned to them. |

### 3.1 Permission matrix (initial proposal)

| Action | Owner | Admin | Employee | Guest |
|---|:-:|:-:|:-:|:-:|
| Manage organization settings | ✅ | ❌ | ❌ | ❌ |
| Invite / remove users, change roles | ✅ | ✅ (not owners) | ❌ | ❌ |
| Create / edit / delete assets | ✅ | ✅ | ❌ | ❌ |
| Look up parcels in Geoportal, add them to a field or remove them | ✅ | ✅ | ❌ | ❌ |
| View assets | ✅ | ✅ | ✅ | only linked to their tickets |
| Record treatments and yields; add a missing product to the list | ✅ | ✅ | ✅ | ❌ |
| Change or delete treatments and yields | ✅ | ✅ | own only | ❌ |
| Set crops per field and season; edit, archive or delete products | ✅ | ✅ | ❌ | ❌ |
| Plan treatments (one field or many) and hand a plan to a worker as a ticket | ✅ | ✅ | ❌ | ❌ |
| Mark a planned treatment done | ✅ | ✅ | ✅ | ❌ |
| Create tickets | ✅ | ✅ | ✅ (configurable) | ❌ |
| Assign tickets to others | ✅ | ✅ | ❌ (configurable) | ❌ |
| View all tickets | ✅ | ✅ | configurable (own only / all) | own only |
| Update ticket status, comment, add photos, log time | ✅ | ✅ | on tickets they're assigned to / created | on assigned tickets |
| Delete tickets | ✅ | ✅ | ❌ | ❌ |
| See reports / cost data (purchases, prices, costs, revenues, the economics report) | ✅ | ✅ | ❌ | ❌ |
| Connect the farm to KSeF (token) | ✅ | ❌ | ❌ | ❌ |
| KSeF invoices: download, approve into purchases and costs | ✅ | ✅ | ❌ | ❌ |
| Record own working hours (current and previous month) | ✅ | ✅ | ✅ | ❌ |
| Report own vacation or sick leave (also ahead) | ✅ | ✅ | ✅ | ❌ |
| See who is on vacation | ✅ | ✅ | ✅ | ❌ |
| See sick leave of others, notes on leave | ✅ | ✅ | ❌ | ❌ |
| See and correct everyone's working hours, export | ✅ | ✅ | ❌ | ❌ |
| Create notes (own), dictate | ✅ | ✅ | ✅ | ✅ |
| View shared notes | ✅ | ✅ | ✅ | ❌ |
| Manage contacts | ✅ | ✅ | ❌ | ❌ |
| View contacts / tap-to-call | ✅ | ✅ | configurable (all / linked to own tickets) | linked to own tickets |

Permissions are implemented as named capabilities (e.g. `ticket.assign`, `asset.edit`) mapped to roles, so roles can later be customized per tenant without code changes.

## 4. Functional requirements

### 4.1 Organizations & accounts

- FR-1 Sign in with email + password; optional "Sign in with Google".
- FR-2 Owner/admin invites users by email (invite link). Workers without email: admin can create an account with a username + PIN/password.
- FR-3 A user can belong to several organizations and switch between them.
- FR-4 Organization profile: name, logo, address, timezone, language, currency, units (metric).
- FR-5 Password reset; user profile (name, phone, avatar, language).

### 4.2 Tickets (core feature)

Fields:

| Field | Notes |
|---|---|
| Key / number | Human-readable, per organization (e.g. `SRA-42`). |
| Title | Required. |
| Description | Rich-ish text (markdown or simple formatting). |
| Status | Default workflow: **To do → In progress → Blocked / Waiting → Done**, plus **Cancelled**. Admin can rename (later: customize). |
| Priority | Low / Normal / High / Urgent. |
| Category / type | e.g. Repair, Maintenance, Inspection, Field work, Purchase. Configurable per organization. |
| Reporter | Who created it. |
| Assignee(s) | One or more users. |
| Due date | Optional, with "overdue" / "due soon" highlighting. |
| Estimated time | Hours (e.g. `2.5h`). |
| Time spent | Sum of time logs (see FR-T6). |
| Related assets | Zero or more machines, buildings and/or fields. |
| Labels / tags | Free tags. |
| Attachments | Photos (and optionally PDFs). Each photo can be tagged **Before / After / Other**. |
| Comments | Chronological, with photos allowed. |
| History | Audit log of every change (who, when, what changed). |

Behaviour:

- FR-T1 Create, edit, delete (soft delete / trash) tickets.
- FR-T2 Photo upload straight from phone camera; images are resized server-side (thumbnail + preview + original). Before/after photos are shown side by side on the ticket.
- FR-T3 Views: **List** (sortable, filterable), **Board** (Kanban by status, drag & drop), **My tickets**, **Calendar** (by due date).
- FR-T4 Filters: status, assignee, priority, category, asset, due date range, text search. Saved filters (later).
- FR-T5 Comments with @mentions.
- FR-T6 Time logging: worker records time spent (manual entry; start/stop timer later). Compare estimate vs. actual.
- FR-T7 Sub-tasks / checklist inside a ticket (simple checkbox list).
- FR-T8 Notifications (in-app first): assigned to me, mentioned, status changed on my ticket, due soon / overdue. Email / push later.
- FR-T9 *(Phase 2)* Recurring tickets / maintenance schedules — e.g. "Service tractor every 250 engine hours or every 12 months", "Clean barn ventilation every month".

### 4.3 Assets — Machines

- FR-M1 Machine registry: name, type (tractor, combine, car, trailer, sprayer, …), make, model, year, registration plate, VIN/serial number, photo(s), status (Operational / Needs attention / Out of service / Sold), notes.
- FR-M2 Usage counter: engine hours and/or mileage, with manual reading entries (history).
- FR-M3 Important dates: technical inspection, insurance expiry, next service — with reminders.
- FR-M4 Documents: manuals, registration, insurance policy (file attachments).
- FR-M5 Machine detail page shows **all related tickets** (open and history), photos, and a maintenance timeline.
- FR-M6 *(Phase 2)* Cost tracking per machine (parts, service, fuel), from tickets.

### 4.4 Assets — Buildings

- FR-B1 Building registry: name, type (barn, warehouse, garage, house, silo, …), location/address or map pin, area, year built, photo(s), notes.
- FR-B2 Optional sub-locations (rooms/zones, e.g. "Barn A → Ventilation room") so tickets can be precise.
- FR-B3 Building detail page shows related tickets and history.
- FR-B4 *(Phase 2)* Installed equipment within buildings (fans, pumps, heaters) as child assets.

### 4.5 Asset model (generic)

- Machines, buildings and fields are all **assets** sharing a common core (name, type, status, photos, documents, tickets, history) plus kind-specific data.
- Fields were added this way (§4.12): a new kind and its own tables for land data, with tickets, notes and files untouched.
- More asset kinds (livestock groups, tools, silos) can be added later without redesigning tickets.
- Assets can be nested (building → room → equipment).

### 4.6 Dashboard

- FR-D1 Per role:
  - Owner/Admin: open tickets by status, overdue tickets, urgent tickets, machines needing attention, upcoming inspections/insurance expiries, recent activity.
  - Employee: my tasks for today / this week, overdue items, quick "new ticket" and "add photo" actions.

### 4.7 Search

- FR-S1 Global search across tickets, machines, buildings, fields, users, contacts, and notes.

### 4.8 Notes & voice dictation

Inspired by Foxtrot: speaking is faster than typing on a phone, especially with dirty hands or gloves.

- FR-N1 **Notes**: quick free-form notes (title optional, body, photos). A note can be private or shared with the organization, and optionally linked to a ticket, machine, building, field, or contact (e.g. "Tractor makes a noise at high revs — check bearing").
- FR-N2 A note can be **converted into a ticket** with one tap (body → description, links and photos carried over).
- FR-N3 **Dictation everywhere**: every multi-line text field (note body, ticket description, comment, checklist item, contact notes) has a microphone button. Speech is transcribed live and appended to the text, which stays editable.
- FR-N4 Dictation uses the organization's/user's language (Polish by default).
- FR-N5 Implementation (MVP): browser Web Speech API (same as Foxtrot — works in Chrome/Android and Safari/iOS). Where not available, the button is hidden and the phone keyboard's built-in microphone still works.
- FR-N6 *(Phase 2)* **Voice memo**: record audio, store it as an attachment, and transcribe it server-side (e.g. OpenAI Whisper / AWS Transcribe). Works on every browser and keeps the original recording for playback. Useful for long descriptions and for workers who prefer to just leave a message.
- FR-N7 *(Later)* Optional AI clean-up of dictated text (punctuation, splitting into title + description + checklist).

### 4.9 Contacts & tap-to-act

- FR-C1 **Contact directory** per organization: people and companies the farm works with — mechanics, machine dealers, spare-part suppliers, vets, agronomists, insurers, buyers, neighbours. Fields: name, company, role/category, phone(s), email, address, website, notes, tags.
- FR-C2 Contacts can be **linked** to machines (e.g. dealer/service for this tractor, insurer), buildings (e.g. electrician, ventilation installer), and tickets (e.g. external mechanic doing the repair).
- FR-C3 **Tap-to-act** everywhere a value appears (contact card, user profile, building, ticket):
  - phone → `tel:` (dials on phone; on desktop opens the system handler), plus **SMS** (`sms:`) and copy;
  - email → `mailto:` (opens mail app with the address prefilled; from a ticket, subject prefilled with the ticket key/title);
  - address / map pin → opens **Google Maps navigation** (Apple Maps on iOS optional);
  - website → opens in a new tab.
- FR-C4 Team members' phone numbers are also tap-to-call (an employee can call the owner straight from a ticket).
- FR-C5 *(Later)* Import contacts from a phone (vCard) / export a contact as vCard; WhatsApp link.

### 4.10 Work time

The farm needs to know how many hours each person worked per day, week and month, as the basis for pay.

Decisions (2026-11-25): one total per day rather than start/end times; no pay calculation in Sierra (hours only); employees correct their own current and previous month, owner and admin correct anything.

- FR-W1 **Daily total**: each person records one total per calendar day (e.g. `8 h`, `7,5`, `7:30`) with an optional note (dictation available). Saving the same day again replaces the entry. Days in the future cannot be recorded.
- FR-W2 **Tickets that day**: the day shows the tickets the person logged time on that day, with the time per ticket; time can be added to a ticket straight from the day. Ticket time is **independent** of the daily total — the two do not have to add up.
- FR-W3 **Who can change what**: a person adds and corrects their own days for the **current and previous month**; older days are closed. Owner and admin can enter or correct any day for any member, including people who have left. A corrected entry shows who changed it last.
- FR-W4 **Privacy**: employees see only their own hours. Owner and admin see everyone's.
- FR-W5 **Team overview** (owner, admin): hours per person by **day** (list with notes and tickets), **week** and **month** (people × days grid with per-person and per-day totals); any cell opens that person's day for editing; a person opens their month.
- FR-W6 **Own overview**: month by month — total, days worked, this week, time on tickets, and every day with its note and tickets.
- FR-W7 **Export**: the week or month grid downloads as a spreadsheet file (CSV) for payroll.
- FR-W8 **Reach**: today's hours on the dashboard, an entry in the quick-add menu, and a "Work time" section in the navigation.
- *(Later)* hourly rates and pay calculation, overtime / weekend rules, monthly approval and locking, start/end times or a clock-in button, reminders to people who have not logged the day.

### 4.11 Vacation and sick leave

A day is one of three things: **work** (hours), **vacation** or **sick leave**. Leave is chosen in the same place where hours are logged.

Cases this is designed around:

| Real-life case | Consequence |
|---|---|
| Someone books Christmas, 21 Dec – 2 Jan. | Leave is entered as a **from–to range**; Saturdays and Sundays are skipped unless switched off. |
| Someone wakes up ill; the doctor signs them off until Friday. | Sick leave can also cover **future** days; owner and admin are **notified** at once. |
| A day inside the range already has hours logged (worked the morning, then went home ill). | A range **never overwrites recorded hours**: those days are skipped and reported. A single day can be switched explicitly. |
| A trip is cut short, moved, or the person falls ill during it. | Opening any day of a leave period shows the **whole period**; it can be shortened, moved, deleted or changed to the other kind. |
| The owner plans next week's work. | "Who is away" is on the dashboard and the work-time screen; the team grid shows leave on future days. |
| End of month, payroll. | Vacation days and sick days are counted per person next to the hours, per month and per calendar year, and are in the export. |
| A colleague looks at someone's vacation. | They see the dates only — not the note, and never sick leave. |

- FR-L1 **Kinds**: vacation and sick leave. A leave day carries no hours.
- FR-L2 **Range entry**: from–to, with "skip Saturdays and Sundays" on by default; the number of days is shown before saving. Up to one year ahead.
- FR-L3 **Who can enter**: a person for themselves (from the 1st of the previous month onwards, including the future); owner and admin for anyone, any date. Hours (work) still cannot be recorded for a future day.
- FR-L4 **Visibility**: **vacation** dates are visible to the whole team. **Sick leave** is visible only to the person, owner and admin. Notes on leave are visible only to the person, owner and admin.
- FR-L5 **Notifications**: owner and admin are notified when someone reports leave; the person is notified when a manager enters leave for them.
- FR-L6 **Protection of hours**: a range skips days that already have hours and says which; cancelling leave never touches recorded hours.
- FR-L7 **Editing a period**: shorten, extend, move, switch kind, or delete the whole period in one step.
- FR-L8 **Overviews**: "Who is away" list (running and upcoming leave); leave shown in the day list, the week / month grid (`U` vacation, `Ch` sick leave) and a person's month, where planned days are listed too; counts of vacation and sick days per person and period, and per calendar year for one person; export includes the codes and both counts.
- *(Later)* leave requests that need approval, vacation entitlement and remaining balance, half days, other kinds (unpaid, on-demand, childcare), warning when assigning a ticket to someone who is away, e-mail / push notification.

### 4.12 Fields, parcels and the map

The basis for farm economics and precision farming: costs and yields are counted per field and per hectare, so a field needs a boundary and a trustworthy area. This is step 1 of the plan in [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md).

Decisions (2026-11-30): Leaflet for the map; GUGiK aerial photos as the base map; boundaries stored as GeoJSON (WGS84) in JSON columns, no PostGIS.

- FR-F1 **Fields registry**: name, type (arable land, meadow, pasture, orchard, forest, other), usable area, notes, photos, documents, contacts. A field is listed, searched and linked to tickets and notes like any other asset.
- FR-F2 **Parcels**: a field lies on one or more cadastral parcels. Per parcel: identifier, number, precinct, commune, county, voivodeship, boundary, area, soil classes. The same parcel can be on several fields; it is stored once per farm. A deleted field lets go of its parcels: they are no longer on any field of the farm, one that only it had can be added to another field as a new parcel, and one shared with another field stays there unchanged. The deleted field itself keeps them, as part of its history.
- FR-F3 **Geoportal import by number**: the user types what a farmer knows — the precinct (obręb) name and the parcel number — or a full identifier. A precinct name repeats across Poland, so when several parcels match, the user picks one from a list showing commune, county and voivodeship; parcels close to the farm's own land are listed first.
- FR-F4 **Geoportal import from the map**: the user taps a parcel on the map; the parcel under the point is looked up and can be added.
- FR-F5 **Areas**: the **registered area** comes from the land register (KIEG). Where the register has no figure, or cannot be reached, the area is **computed from the boundary** and marked as such everywhere it is shown; it can be fetched again later. A field also has a **usable area** entered by hand. The area used for calculations is the usable area if set; else, when the boundary was drawn by hand, the area of that boundary; else the sum of its parcels, else the area of its boundary.
- FR-F6 **Boundaries**: a field's boundary is kept apart from its parcels' boundaries: the merged outline of the parcels, rebuilt when they change (source `parcels`), or one drawn or edited by hand (source `manual`, FR-F10), which parcel changes leave alone. One current boundary per field.
- FR-F7 **Map**: every field on one map (list and map side by side on desktop, switched on a phone) and each field with its parcels on its own page. Base map: aerial photos, or a street map with place names (always the street map when zoomed far out). Overlays: parcel boundaries and soil class contours.
- FR-F8 **Soil quality classes (view only)**: the class contours as a map overlay, and the list of land use / class codes the register gives for each parcel (e.g. `RIIIb`, `RIVa`, `W`), also summed up per field. The register does not give the area of each class through this service.
- FR-F9 **Third-party services**: parcel lookups are made by the server (cached; a shared budget keeps Sierra inside ULDK's limits of 200 requests a minute by day, 40 at night, 10 000 a day). The land register's terms forbid harvesting, so it is only asked about a parcel a user is looking at or adding. The source (GUGiK) is named wherever its data is shown. Only map tiles are loaded by the browser directly, all of them from GUGiK; the map with names is OpenStreetMap data that GUGiK renders and serves, credited to both.
- FR-F10 **Draw and edit a boundary**: for land not in the cadastre, or where the parcels do not match the real field, the boundary is drawn on the aerial map (taps add corners, the first corner closes it) or the current one (the parcels' outline to start with) is edited: corners dragged, added in the middle of an edge, removed, every step undoable. It works by touch on a phone (large handles, no hover) and by mouse. The area is measured on the ellipsoid and shown live while drawing and dragging. A boundary that crosses itself, is under 0.01 ha or over 2000 ha, or leaves Poland is refused, on screen and by the API. "Back to the parcels' outline" restores the parcels' boundary.
- FR-F11 **Snapping**: a dropped corner snaps to the nearest corner, else edge, of the field's parcels and the neighbouring fields within a finger's width.
- FR-F12 **Split and merge**: a field is split along a line drawn across it (it may bend; a field cut in more than two places gives more pieces), each piece named, one of them staying the field itself with its history; neighbouring fields are merged into one (their union). History stays readable: see the decisions below.
- FR-F13 **Excluded areas** (Specjalne obszary): parts of a field that are not treated, drawn as a shape (a pond) or as a strip of a given width along a drawn line (a 20 m buffer by water) or around a point (a pole). The field's **treated area** = its area less its excluded areas (overlaps once, only what lies on the field) is shown next to its area and is the default treated area in the treatment form for sprayings and fertilizing, labelled as such.
- FR-F14 **Export of field shapes**: the whole farm or ticked fields as GeoJSON, KML or Shapefile (ZIP with .shp, .shx, .dbf, .prj, .cpg; WGS84), with name, type, area, treated area, the main crop of a chosen season and the cadastral parcel identifiers; for everyone who sees fields; no prices.
- FR-F15 **Past seasons keep their area**: when a field's land changes (boundary drawn, edited or reset, parcels added, removed or refreshed, usable area edited, split, merge), every season before the current one keeps the area it had, so its figures (economics per hectare, the field card, planned and harvested yields per hectare, the rotation's hectares and checks) do not move.
- *(Later, see FEATURE-RESEARCH.md)* importing shapes (Shapefile, KML; the ARiMR GML is imported as the application's agricultural parcels, §4.19), a boundary per season, the area of each soil class (county WFS), soil test and yield maps, fertilizing maps and export to the tractor. Economics is §4.14, satellite layers §4.15.

Decisions (2026-12-04, with the client): one current boundary per field, no boundary per season; past seasons keep the area they were recorded with.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client), for FR-F10 to FR-F15:

- A drawn boundary is the field's real edge, so its area becomes the area to calculate with (unless a usable area is entered); the parcels' area is still shown beside it.
- No drawing library: a small editor of our own on Leaflet (3 kB more in the lazily loaded map, a 2.6 kB state module), where leaflet-geoman-free 2.20 is 298 kB minified (78 kB gzipped) plus 26 kB of CSS and built around desktop toolbars. Cutting, joining and buffers use polyclip-ts (already in the API through `@turf/union`), loaded only on the editing screens (the whole editor chunk is 61 kB, 21 kB gzipped).
- How past seasons keep their area: before a change, the area to calculate with is saved for every earlier season in which the field has crops, treatments, yields, costs or revenues and no area saved yet (`field_season_areas`); a season keeps the area saved first. The current season (`workSeason` of today) and later ones follow the change. A past season that had no area takes the first one the field gets.
- Split: the piece the user marks (the largest by default) stays the field, with its identity, records, tickets and photos; its usable area is cleared (it described the whole field). The other pieces are new fields of the same type with copies of the crops of the current and later seasons (a crop's own area shrinks by the piece's share). Records already made stay where they were made: a treatment done on the whole field before the split is a fact about that field. Parcels go to every piece they lie on (one crossed by the line to both), excluded areas to the pieces they overlap. Each piece must be at least 0.01 ha.
- Merge: the first field picked (the one whose page it starts from) stays and gets the union, all parcels and the excluded areas; its usable area becomes the sum when every field had one, else none. The others are deleted as a deleted field is (FR-F2, FR-E6a): their history and area stay readable in records and economics. The fields must form one piece of land; fields made of whole parcels stay parcel-based.
- Excluded areas lower the treated area, not the area to calculate with (costs and yields per hectare keep counting the whole field). The default treated area uses them for sprayings and fertilizing only; other work defaults to the whole field. A strip is a buffer on both sides of the drawn line; drawn along the field's edge, the part outside does not count.
- Export is built in the browser (the server only answers JSON); file attributes are short English names (Shapefile: NAME, TYPE, AREA_HA, TREAT_HA, SEASON, CROP, CROP_CODE, PARCELS), values in the user's language. The LPIS (ARiMR) parcel is not exported with the shapes yet (it is imported, §4.19).

### 4.13 Crops, treatments and yields

The record of what was grown, done and harvested on each field, which the economics (step 3) will price. Step 2 of [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md).

Decisions (2026-12-01): a season is the harvest year; crops come from a fixed, translated list plus "other" with a name; the product list is the farm's own and entered by hand; no money in this step.

- FR-C1 **Crops per field and season**: crop from the list (winter and spring forms separate), the farm's own name, variety, main crop or catch crop (międzyplon / poplon), area if it covers only part of the field, planned yield per hectare (§4.18). Several crops per field and season are allowed.
- FR-C2 **Product list**: name, kind (fertilizer, plant protection product, seed, other), unit (l, ml, kg, g, t, seed units), authorisation number and active substance for plant protection products. A product used in a treatment keeps its unit and is archived instead of deleted.
- FR-C3 **Treatment log**: field, kind (tillage, sowing, fertilizing, spraying, harvest, other), date, crop, treated area (the whole field by default; for a spraying or fertilizing on a field with excluded areas, its treated area, FR-F13), products picked from the farm's list (grouped by kind, the kind this work usually uses first, found by typing part of the name; a missing one is added on the spot) with dose per hectare and total (either one is worked out from the other), machines, who did it, notes (dictation). A spraying also holds what the plant protection record requires: reason, start time, BBCH stage, spray volume.
- FR-C4 **The right season**: the form suggests the crop a treatment belongs to (autumn work on a winter crop goes to next year's harvest) and shows it, so the user can change it.
- FR-C5 **From a ticket**: a ticket linked to a field offers "record the treatment", with the field, the ticket and the completion day filled in; once the ticket is done it asks for it. The treatment stays linked to the ticket, whose logged time is the labour.
- FR-C6 **Yields**: field, crop, date, harvested area, quantity in total or per hectare, unit (t, dt, kg, pieces), main crop or straw, moisture.
- FR-C7 **Views**: the farm's season (fields with their crops, the treatment log, the yields) and each field's history by season on its page; phone and desktop.
- FR-C8 **History is kept**: records of a deleted field stay readable; a crop with records cannot be deleted; an employee changes only their own records.
- FR-C9 **One treatment on several fields**: the fields are picked on the map (a tap toggles a field; fields are coloured by the crop they grow for this work) or in a list, a whole crop at once ("every field with winter wheat"). One form fills the work, day, products with dose per hectare, machines, who, notes and the spraying record; saving makes a record per field, each with its own crop (suggested per field as in FR-C4; a field without one is shown and can be resolved on the spot) and area (the field's by default), totals = dose × area. The form shows what to load: the area, each product and the spray liquid in total. The log shows the records as one entry ("Oprysk – 4 pola, 52,3 ha") that opens to its fields; it can be edited or deleted together or field by field. A ticket on several fields offers the record for all of them at once.
- FR-C10 **Planned treatments**: a treatment can be planned (any day, nobody down for it yet) or done. Plans are shown apart (at the top of the season's log and a field's history, on the dashboard), are marked done in one tap (confirming the day, who, the areas and the doses, and the spraying record's start time and BBCH stage), and can become a ticket for a worker, filled with the fields, the work, the products and amounts (description and checklist) and linked back; once the ticket is done it offers to mark the plan done. Plans do not count as work done: not in economics (costs, the report, missing prices) or in the record of treatments.
- FR-C11 **Copy**: a treatment or a group is copied to next season (same fields, the same day a year later), to other fields or to another day, into the form to review before saving; a copy dated ahead is a plan.
- FR-C12 **The official product register**: Sierra holds the ministry's register of plant protection products (MRiRW, monthly on dane.gov.pl: products, authorisation numbers, active substances, dates, and every use on the label with crops, pests, dose, timing and method) and keeps it current by itself; its date is shown wherever its data is. A plant protection product is found in it by part of its name, active substance or authorisation number (matches marked, status shown) when it is added to the farm's list or in the treatment form's product picker, where picking it adds it to the list on the spot. Picking fills name, unit, number and substance and links the product to its entry; a product entered by hand is offered the entry with its number or name to link later. Fertilizers, seed and own mixes are entered as before.
- FR-C13 **Label checks**: for a linked product the treatment form says, without blocking the save, when the label does not cover the crop (winter and spring forms told apart), when the dose per hectare is above the label's maximum for the crop (or above any on the label for a crop it does not cover), and when the treatment's day is past the use-up date or the product has left the register; within the sale-off or use-up period it says until when it may be used. The label's uses for the crop are one tap away. The product list and the product's page show its status (authorised, on sale until, use until, past the use-up date, withdrawn); the page shows the register's data and the label's uses by the farm's crops.
- FR-C14 **EPPO codes**: every crop of the list has its EPPO code (winter and spring forms apart where EPPO has them), shown with the crop and carried by the crop's data for the plant protection record; a catch crop and an own crop have none.
- *(Later)* recurring plans and reminders of a plan's day; label checks of products not linked to the register, of the number of applications per season and of the pre-harvest interval (the register's uses hold them only as text).

Decisions (2026-12-04, by the building agent; not yet confirmed with the client), for FR-C9 to FR-C11:

- A treatment on several fields is stored as one record per field with a shared group id, not as one record with many fields: the plant protection record, the crop, the area and the costs are per field, and every existing screen and report keeps working on records.
- Shared doses apply to every field; a total typed without a dose is spread over the fields by area. Editing a group keeps a field's own amounts exactly while its area and the products are untouched.
- Planning is for owners and admins (capability `fieldwork.plan`, as setting crops); marking a plan done is for anyone who may record work (`fieldwork.record`, employees included), whoever planned it. An employee may not turn a record into a plan.
- A field without a crop for the work is shown with a warning and can be given a crop on the spot (managers), but does not block saving: the records join the crop once it is set, as before.
- A done treatment dated in the future is refused by the form (a new one is turned into a plan for managers); the API still accepts it, as seeds and imports record ahead.
- Marking a plan done defaults to today (or the plan's day when it has passed; from a finished ticket, the day it was finished and its first assignee). Planned treatments still count as records of a crop and as uses of a product (a crop with plans cannot be deleted; the product's unit is locked).
- A plan handed out as a ticket adds its fields to the ticket; a plan with a live ticket cannot be handed out again (after the ticket is deleted it can).

Decisions (2026-12-04, by the building agent; not yet confirmed with the client), for FR-C12 to FR-C14:

- The register is the ministry's dataset 550 on dane.gov.pl ("rejestr podstawowy" and "rejestr zastosowań", joined by the register's own id). The server checks for a newer month 30 s after it starts and every 6 hours, downloads the two files only when there is one, reads them row by row and replaces the register in one transaction; a failed check keeps what is loaded and tries again later. No snapshot ships with the app: until the first load the register says it is not loaded, and products are added by hand as before. Tests and browser tests load small cuts of the real files from a stand-in.
- The register is global (one copy for every farm, no farm id), read by every member, written only by the import. A product that leaves the register is kept and marked withdrawn from that month, with its last label, because farms link to it; the ministry's separate list of withdrawn products (dataset 1262, an old XLS without the register's ids) is not read.
- The farm's product stays its own: picking an entry copies name, unit, number and substance into it and links it; the farm may rename it. Only plant protection products link. Adding a product from the register is for whoever records treatments (employees too); linking an existing one is an edit, for managers.
- The label's maximum dose is read from the dose text only where it says it plainly (89% of uses); where any use of the crop has no readable dose, the dose is not checked. A recommended range counts as allowed up to its top.
- Warnings never block saving: the label is the farmer's responsibility, and the register's text is the authority, shown one tap away.
- Crops are matched to the register's names by a fixed table (common wheat only, not durum or spelt; "pszenica" and "zboża" cover both forms). A catch crop and an own crop are not checked.

### 4.14 Farm economics

What each field and crop earned or lost in a season, so fields, crops and seasons can be compared. Step 3 of [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md); details in [agents/farm-assets/economics.md](agents/farm-assets/economics.md).

Decisions (2026-12-01, by the building agent; not yet confirmed with the client): the price of a product used is its latest purchase on or before the treatment day (else the first one after it, marked); farm-wide costs and subsidies are spread over the season's cropped hectares and shown apart from the field's own costs; harvest not sold yet is valued at the season's average sale price of that crop and shown as an estimate; a harvest with no sale at all is listed as missing, never counted as zero; until the farm says whether it is a VAT payer, gross amounts count.

- FR-E1 **Purchases**: date, seller (free text, linked to a contact when it matches), document number, lines with product, quantity in any unit of the product's kind (fertilizer bought in t, used in kg), net and gross amount with the VAT rate. Shaped like an invoice so KSeF import (step 4) fills the same tables.
- FR-E2 **Treatment cost**: each product's quantity × its price, per treatment and per hectare, with the purchase the price came from shown; a product without a purchase is listed as missing.
- FR-E3 **Other costs**: services, fuel, hired labour, repairs, drying and storage, rent, insurance, taxes, other; for a field (and crop), a crop on all its fields, or the whole farm; in a season (autumn costs of winter crops go to next year's harvest).
- FR-E4 **Revenues**: crop sales (crop, quantity, unit, amount or price per unit), harvest kept and valued (feed, own seed, stock), subsidies, other income; for a crop, a field or the farm.
- FR-E5 **VAT**: net and gross both stored; the farm chooses which counts (active VAT payer: net; flat-rate farmer: gross, with the 7% flat-rate refund on sales).
- FR-E6 **The report** per season, by field or by crop: revenue by kind, direct costs by category, gross margin (nadwyżka bezpośrednia), share of farm-wide costs, result, all also per hectare, with the previous season's result per hectare; what is missing listed with a way to fill it in; CSV export.
- FR-E6a **Deleted fields**: deleting a field changes no figure of a season it has records in. It keeps the area it had when it was deleted, its per-hectare figures and its share of farm-wide costs and subsidies, and is shown as deleted. It takes no part in a season where it has no treatments, yields, costs or revenues (a crop planned on it alone does not count). A live field whose land changed (FR-F15) keeps the area each past season had in the same way.
- FR-E7 **Exact money**: whole grosze, rounded once per line or share; spread parts add up to the whole.
- FR-E8 **Privacy**: employees see no prices, costs or results, in the UI or the API.
- *(Later)* labour and machine costs (need hourly rates). Stock levels are §4.17; the KSeF import of purchase invoices §4.20.

### 4.15 Satellite layers (view only)

Where in a field the crop is stronger or weaker, and how that changed over the season. Step 5 of [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md); details in [agents/farm-assets/satellite.md](agents/farm-assets/satellite.md).

Decisions (2026-12-02, by the building agent; not yet confirmed with the client): Sentinel-2 images from the Earth Search catalogue on AWS open data (free, no account); the server reads only the part of an image under the field, on demand, and keeps the result; the water layer is NDMI, named as moisture in the crop, not of the soil; the colour scale is switchable, stretched to the field by default.

- FR-S1 **Two layers** on a field's map, next to the base maps and overlays: vegetation (NDVI, 10 m squares) and crop moisture (NDMI, 20 m squares), clipped to the field's outline over the aerial photo, one at a time.
- FR-S2 **Dates**: for a season (harvest year, 1 August before to 31 October of it), the dates when at least half of the field was seen without cloud, shadow or snow, checked on the field's own pixels; the newest is shown first; partly cloudy dates are marked, the number of dates left out is said. Hidden pixels are drawn grey and hatched and have no value.
- FR-S3 **Reading it**: a legend with numbers, the field's average, the value under a tap, the crop of the season, a short explanation of the index and of the scale. Scale: the field's own range on that date (default, shows differences inside the field) or a fixed one (comparable between dates and fields).
- FR-S4 **No outline, too small, too large**: a field without an outline says it needs parcels; under 4 pixels of 10 m it says it is too small; a small field (under 20 pixels) warns that its edges mix with the surroundings; over 3 km across it is not read.
- FR-S5 **Who**: everyone who can see the field.
- FR-S6 **Attribution**: "Contains modified Copernicus Sentinel data [year]" wherever a layer is shown.
- FR-S7 **Values kept for later steps**: each layer is stored as numbers on the image's UTM grid, so combining layers into fertilizing zones (step 7) can read them.
- *(Later)* a chart of the field's average through the season; a true-colour image of the date; layers on the map of all fields.

### 4.16 Records and printouts

The documents a farm must keep or likes to print, made from the records of §4.13: Phase A feature 3 of the roadmap; details in [agents/farm-assets/records.md](agents/farm-assets/records.md). The plant protection record must be kept electronically and machine-readable for treatments from 1 January 2027 ([FEATURE-RESEARCH.md](FEATURE-RESEARCH.md) §9 and §13).

- FR-R1 **Plant protection record** (ewidencja zabiegów środkami ochrony roślin) for a calendar year (default: this one), a season or any days, for all fields or chosen ones: one line per plant protection product of each done treatment with every item of the Annex to Implementing Reg. (EU) 2023/564 and the Polish additions: product name and authorisation number, day and start time, dose per hectare and unit, treated area, crop with its EPPO code, BBCH, location (the field's agricultural parcels of the season's ARiMR application when it was imported, §4.19 FR-A5, else its cadastral parcels), reason (art. 35 ust. 3 pkt 2), who did it, spray liquid. Planned treatments are never in it; a deleted field's lines stay.
- FR-R2 **Completeness before export**: each line says what it lacks (no plant protection product on a spraying, no authorisation number, start time, crop, BBCH, reason, a field with neither agricultural nor cadastral parcels; a crop without an EPPO code is a note), the screen counts the lines to complete and each missing item, can show only those, and offers the way to fix each: the treatment form, the product's page, the field's page.
- FR-R3 **Files of the record**: PDF to print and show (A4 landscape, farm name and address, period, page numbers, legal basis, a signature line, missing items marked), XLSX and CSV (UTF-8, Polish headers, a column per item and what the line lacks) and JSON for other software. Always in Polish. Made in the browser.
- FR-R4 **Field card** (karta pola) per field and season: the field, its parcels with areas and soil classes, the area and its basis, the crops, every done treatment with products, doses and totals, BBCH, reason and who, the yields per hectare, photos of the season (optional); on screen and as an A4 PDF. Reachable from the field's page, the season view and the records screen; a deleted field's card too.
- FR-R5 **Treatment list export**: the season's treatments filtered by field, crop, kind, product, who, status and days, as XLSX or CSV, one row per product line.
- FR-R6 **Records screen** ("Ewidencje i raporty", in the navigation): the three documents as cards with a period or a field and season, and the record's completeness; phone and desktop.
- FR-R7 **Who**: every member of the farm sees and downloads the records; they hold no prices.
- *(Later)* the farm's producer number and NIP on the record; nitrogen fertilizing records; an export to the government's record tool once it exists.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client):

- No official electronic format exists yet, so the record is offered as XLSX and CSV (what farms and advisers open) and JSON (stable English keys, `sierra.plant-protection-record/1`, crop by EPPO code, location by TERYT parcel identifiers) for software; the PDF is the printed copy. Its files are always in Polish (the document is for the Polish inspection), whatever the user's language; the screen follows the user's.
- One line per product, not per treatment: the Annex lists a product with its dose, and a tank mix is several products. Fertilizers of a tank mix are left out; a spraying with no plant protection product at all is kept as a line that asks for one.
- The location is the field's agricultural parcels of the season's imported ARiMR application (§4.19), else its cadastral parcels (identifiers grouped by precinct in the PDF); the files carry both.
- The default period is the calendar year (paper records are converted by 31 January of the next year); a season and any days are offered too.
- Everyone who can see fields may see and download the record and the field card: no prices are in them.
- Documents are built in the browser (jsPDF, loaded only on the records screens; a small own XLSX writer), so the server only answers JSON and the t4g.nano carries no PDF work.

### 4.17 Stock levels

How much of each product the farm has, what it is worth and what planned work still needs: a view over purchases (§4.14) and treatments (§4.13), plus stock counts. Phase A feature 4 of the roadmap; details in [agents/farm-assets/stock.md](agents/farm-assets/stock.md).

- FR-ST1 **Stock per product** = purchased − used in done treatments ± corrections, in the product's unit (purchases in another unit of the same kind converted: t to kg, ml to l), counted exactly (no rounding drift); a purchase line whose unit does not convert is shown but not counted, and flagged.
- FR-ST2 **Value** of the stock on hand at purchase prices, first in, first out, net or gross by the farm's VAT basis; what has no purchase to price it by is shown as unpriced, never as zero.
- FR-ST3 **Planned use**: what planned treatments need, what is left after them, and "missing X kg for planned work" when stock does not cover them.
- FR-ST4 **Counts and opening stock**: an owner or admin records what was counted at the end of a day (inwentaryzacja), or what there was at the start of a day before the farm used Sierra (stan początkowy), with a note; the stock becomes that quantity and the difference is a correction. Entries can be corrected or deleted.
- FR-ST5 **History** per product: purchases, uses (work, field, day), counts and opening stocks, each with what it changed and the stock after it; planned uses listed apart.
- FR-ST6 **Warnings with a fix**: negative stock (used more than bought: add the purchase or an opening stock), short for planned work, below a minimum set per product, still in stock past the register's use-up date or withdrawn, in the use-up period (use by the date), a purchase in a unit that does not convert; each warning has its fix one tap away.
- FR-ST7 **Screens**: "Magazyn" (phone: a list with big numbers and colour badges; desktop: a table sorted by any column, filtered by kind), reachable from the navigation, the product list and each product's page; stock on the product's page and in the treatment form's product picker and lines ("w magazynie: 120 l"); CSV export.
- FR-ST8 **Who**: everyone sees quantities, history and warnings; values, prices, sellers and document numbers only those who see economics (FR-E8); counts, opening stocks and minimums are for owners and admins.
- *(Later)* store rooms and batches (pack sizes of KSeF lines in pieces are converted on import, §4.20); low-stock notifications; stock on a past day.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client):

- A feature of its own (`stock`), reading products, purchases and treatments; nothing is stored but counts, opening stocks and the minimum, so stock can never disagree with the records it comes from.
- Value is first in, first out: what is on hand is what was bought last, at those purchases' prices. It matches what is physically on the shelf when prices change, and equals the economics price rule (latest purchase) whenever the last purchase covers the stock. A counted surplus or an opening stock is priced by the economics price rule; an opening stock has no value field of its own (a farm that knows the price enters the old purchase instead).
- A count or opening stock sets the stock (it is an observation), rather than adding or taking away a quantity: entering a missing purchase later changes the correction, not the counted stock. An opening stock is the start of its day, a count its end; purchases come in before the day's work. A loss (a spilled canister) is recorded by counting.
- Only done treatments use stock; planned ones are shown as planned use and a shortage. Stock includes everything recorded, also days ahead.
- Employees see stock quantities (they load the sprayer and pick products) but no value, price, seller or document number; purchases appear in their history as a date and a quantity.
- Counts, opening stocks and minimums use `fieldwork.manage` (whoever keeps the product list), no new capability. A product with stock entries is archived instead of deleted and keeps its kind of unit.
- Purchase lines can only be in a unit of the product's kind today, so lines in pieces cannot occur yet; such a line is shown and flagged, never guessed. Pack sizes come with the KSeF import. (Since §4.20 a KSeF line in pieces is converted with its pack size on approval.)

### 4.18 Crop rotation and planned yields

What each field grew and will grow, season after season, with the yield planned for each crop: Phase B feature 1 of the roadmap; details in [agents/farm-assets/rotation.md](agents/farm-assets/rotation.md), sources in [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md) §15.

- FR-RO1 **Rotation grid** ("Płodozmian"): fields × seasons, three seasons back, the current one and two ahead, moved a season at a time. Each cell shows the season's crops (main and catch crop, variety) as chips in one stable colour per crop that reads in light and dark mode. Desktop: a table with the field column and the season header kept in view, a bar of hectares per crop over each season; phone: a card per field with the seasons as a strip that scrolls sideways, the chosen season in view. Filters: type of field, crop (or no crop) in the chosen season; grouping by the chosen season's crop.
- FR-RO2 **Fast to fill**: a tap on a cell sets or changes its crop with the crop form; "Wypełnij" sets one crop (with variety, role and planned yield) on many fields of a season at once, the fields picked in a list or in one tap (no crop yet, all, or every field that grew a given crop the season before); "Kopiuj sezon" copies a season's crops (crop, variety, role, area, planned yield) to another season for chosen fields, never overwriting a field that already has a crop there.
- FR-RO3 **Season summary**: hectares per crop as a bar and a legend ("Pszenica ozima 6,18 ha · Kukurydza 9,60 ha").
- FR-RO4 **Map by season**: the rotation's map view and the fields map colour each field by its crop in the chosen season, with a legend; the season is shared between the grid and the maps.
- FR-RO5 **Planned yield** per crop on a field and season: per hectare in a yield unit (t, dt, kg, pieces), the total worked out from the crop's area; set in the crop form, in the fill, and once for every field of a crop in a season. Planned against recorded yield (main output only, per hectare of the harvested area, in the plan's unit) per crop and per field in the season view, with the percentage of the plan.
- FR-RO6 **Rotation hints**, never blocking and marked as hints, not ARiMR's decision: a crop back before the break the integrated production methodologies recommend (rapeseed, beet, potatoes, peas, faba bean, soybean, sunflower, clover, lucerne, oats 3 seasons; lupin 4), sugar beet after rapeseed, the same crop seasons in a row; and for the farm's arable land in a season, GAEC 7 (the rotation test, the diversification fallback, the exemptions) and the conditions of the eco-scheme practice "Zróżnicowana struktura upraw", each with its figure.
- FR-RO7 **Export**: the grid as XLSX (with a second sheet: every crop with its area, planned and harvested yield) and CSV, in the user's language.
- FR-RO8 **Who**: everyone who sees fields sees the grid, the maps, the plans and the hints; setting crops and planned yields is for whoever sets crops (owner and admin, `fieldwork.manage`).
- *(Later)* planned revenue (planned yield × sale price) in the economics report; a farm's own break rules; hints for catch crop species (e.g. mustard before beet); the ARiMR GML import to check GAEC 7 on the LPIS parcels; the 2027 rules once published.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client):

- A feature of its own (`rotation`) over the crops table; the only new data is the planned yield on a crop (`crops.planned_yield`, `crops.planned_unit`). Grid, maps, plans and hints are worked out in the browser from the crops, yields and fields the app already loads; the API adds only the three bulk changes (fill, copy, one plan for a crop).
- The planned yield is per hectare in the crop's own unit, for the main output; a crop without a plan shows none, never zero. The harvested yield is compared per hectare of the harvested area, so a harvest recorded in part still compares fairly.
- Fill changes a field's crop of the same role in the season (keeping its records, area and notes) or adds one; a fill without a planned yield keeps a field's plan only when its crop stays the same. Copy never overwrites.
- The hints follow the 2025–2026 rules (GAEC 7 from season 2025, the eco-scheme from 2023); seasons after 2026 are checked by the 2026 rules and say so. They use the season's areas of fields of type "arable" (today's, or the area a past season kept when a field's land changed later, FR-F15) and the crops entered; fields without a crop in the season are named and left out. They are hints: the screen says so wherever they are shown.
- Planned revenue in the economics report is left for later: it needs a price for a harvest not sold yet, and the report already values unsold harvest from the season's sales; a plan column is better built with the budget step (roadmap 10).

### 4.19 ARiMR area-aid application import (działki rolne)

The agricultural parcels (działki rolne, the LPIS/GSA parcels) a farm declares with their crops in its yearly area-aid application in eWniosekPlus, imported from the GML that eWniosekPlus exports ("Powierzchnie deklarowane (Działki rolne)" → "Eksportuj do GML"): Phase B feature 3 of the roadmap; details in [agents/farm-assets/arimr-import.md](agents/farm-assets/arimr-import.md), the file format and its sources in [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md) §17.

Decisions (2026-12-04, with the client): no real file is available, so the import follows ARiMR's published code and schema and is tolerant of variants; each parcel is matched to an existing field by overlap and the user confirms; unmatched ones can become new fields (named after the designation and crop, editable) with the GML outline as a drawn boundary, or be left out.

- FR-A1 **Upload** ("Wniosek ARiMR", from the fields list; owner and admin): pick the application year (= the harvest season, explained on screen: the 2027 application declares crops harvested in 2027, winter crops sown in autumn 2026 included), then a `.gml` (or `.xml`, or a `.zip` holding one), chosen or dropped, at most 25 MB. The file is read on the server for the preview and again for the import; it is never stored.
- FR-A2 **Preview**: every parcel on a map with the farm's fields, labelled with its designation and coloured by what will happen to it, and as a list: designation, the declared crop (name, and code when the file has one), declared area and the area of its outline, payments and eco-schemes, the field it lies on with the share of the parcel and of the field. Per parcel: link to a field (the one it lies on suggested when they share at least 80% of either area; any field can be picked, those it lies on first), make a new field (name editable) or leave it out; the crop in Sierra's list (read from the declared crop, editable) and whether to set it as the season's main crop. A summary counts what will be linked, created, left out, removed and the crops set; an import with a choice unfinished (a field to link, a name, an outline to make a field of) cannot be sent.
- FR-A3 **Stored per field and season**: the parcel's designation, declared crop (name and code), Sierra crop, declared area, the GML outline and its area, payments and eco-schemes, the field it is linked to, the import date; per season the source, file name, who imported it and when, the producer number, the parcels left out.
- FR-A4 **Crops**: the declared crop is mapped to Sierra's crop list (and through it to its EPPO code); a field without a main crop in the season gets it on import when the farmer leaves the setting on (the farm's own crop with the declared name when the list has none); where Sierra's crop differs from the declared one, a hint says so (in the preview, on the application screen and on the field).
- FR-A5 **Records**: the plant protection record names the field's agricultural parcels of the treatment's season as the location ("działki rolne A, B (wniosek ARiMR 2027)"), with the cadastral parcels as the fallback; a line lacks its location only when the field has neither. The files carry both (a column each; JSON `agriculturalParcels`, `applicationYear`). The field card lists the season's agricultural parcels with crop and declared area.
- FR-A6 **Re-import** of the same season (a corrected application): each parcel of the file is new, changed (crop, area, outline; with what it was), unchanged, or left out before (left out again by default); parcels no longer in the file are listed for removal; the import applies it all on confirmation, and the season then holds exactly what was kept from the new file. Fields stay.
- FR-A7 **Declared against Sierra**: the field's page shows the season's agricultural parcels (also on its map), the declared area, the area in Sierra for that season (FR-F15) and the difference in hectares and per cent (marked from 2%), and the crop hint; the application screen shows the same per field and in total, with the parcels on the map.
- FR-A8 **Corrections**: an imported parcel can be moved to another field or removed; the season's application can be removed from Sierra (fields and crops stay).
- FR-A9 **Who**: importing, moving and removing are for owners and admins (`assets.manage`); everyone who sees fields sees the application, the parcels and the differences.
- *(Later)* the reference (cadastral) parcels of each agricultural parcel (only in the eWniosekPlus CSV export); GAEC 7 and the eco-schemes checked on the declared parcels; payments and eco-schemes used beyond display; the LPIS designation in the field shape export; outlines compared season by season.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client):

- A parcel belongs to one field; a field may hold several parcels. A parcel lying on two fields is linked to the one chosen (the one sharing most land is suggested); a parcel is not split between fields. Simple, and enough for the location in the record.
- Matching: a parcel and a field are the same land when they share at least 80% of either one's area (a parcel inside a larger field, or a field inside a larger parcel), measured with the clipping library on the server.
- Only parcels kept on import are stored; the designations left out are remembered per season, so a corrected file offers them as "left out before" and leaves them out again unless the farmer changes that.
- A new field made of a parcel is arable (meadow for grass), with the GML outline as its drawn boundary (FR-F10), so its area is the outline's.
- Crop codes: eWniosekPlus names crops in words only; Sierra reads the words (the plant and its winter or spring form) and asks when they do not settle it.
- Parsing on the server: the matching needs the clipping library there anyway. A small XML reader of our own that refuses document types outright, and EPSG:2180 written out (Krüger's series), so the shared package needs no XML or projection library.
- The application year is the harvest season; the year in the file name, when it has one, is compared with the one picked and a mismatch is pointed out.

### 4.20 KSeF purchase invoice import

Purchase invoices of the farm downloaded from KSeF (the ministry's National e-Invoice System) and turned into purchases of products and costs: Phase B feature 4 of the roadmap (step 4 of [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md)); details in [agents/farm-assets/ksef.md](agents/farm-assets/ksef.md), the API as verified on the TEST environment in [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md) §18.

Decisions (2026-12-04, with the client): the token is kept encrypted at rest (AES-256-GCM, a nonce per record, the key's id stored for rotation) with the key in AWS SSM Parameter Store as a SecureString made by Terraform; the server talks to production KSeF, and only farms the server lists may connect to the TEST environment (the QA farm, set through Terraform).

- FR-K1 **Connect** (owner, Settings → KSeF): the farm's NIP (checksum checked) and a KSeF token the farmer generates in the ministry's KSeF Taxpayer Application with only the invoice-viewing permission, explained step by step (from 1 January 2027 a token has a validity period: the longest, up to 12 months, is advised); the first day to download from (default 1 January). Sierra signs in to KSeF with the token before keeping it; a refused token is not kept and the reason is shown (expired, revoked, another NIP, invalid, no permission). Status: connected, last download and what it brought, complete up to (KSeF's High Water Mark), token valid until (a warning 30 days ahead), KSeF's error in its own words, "Nowy token" (reconnect: the downloads go on where they stopped), "Rozłącz" (optionally removing the downloaded invoices; purchases and costs stay; revoking the token is done in KSeF).
- FR-K2 **Download**: once a day for every connected farm, one farm at a time, and on "Pobierz faktury" (at least 15 minutes apart, as KSeF asks): the invoices where the farm is the buyer, stored in KSeF since the High Water Mark of the last download (a first download a month at a time), each kept once by its KSeF number with its XML for audit; KSeF's rate limits respected.
- FR-K3 **Inbox** (Ekonomika → Faktury; owner and admin): invoices to approve, approved, left out; seller, number, day, lines, amount in the farm's VAT basis, corrections marked.
- FR-K4 **Each line** becomes a purchase of a farm product, a cost of a category (fuel, services, repairs, …; the whole farm), or is left out (household items). Suggested: what the farm decided for the same line from the same seller (or another seller) before, a farm product whose name is in the line, a register product (to add with one tap), a cost category from the words. A line in pieces or packs needs the pack size ("4 szt." of a 5 l canister = 20 l), read from the line's text or remembered; the screen shows what goes into stock and the price per unit.
- FR-K5 **Approve**: one purchase per invoice (source KSeF, its number kept, the seller as a contact when the farm has one) with a line per product, priced as economics and stock read purchases; a cost per cost line; decisions remembered for the seller (optional). Undo puts the invoice back with its purchase and costs removed.
- FR-K6 **Corrections** change what their original became (purchase lines and costs, quantities scaled by the same pack size); items new in a correction are decided like lines; a correction waits until its original is approved; an approved correction is final.
- FR-K7 **Who**: connecting and disconnecting the owner; the inbox, downloading and approving owners and admins (`economics.manage`); employees see no invoices and no prices (FR-E8).
- *(Later)* a KSeF certificate instead of a token; notifications of new invoices and of an expiring token; VAT RR (FA_RR) and PEF invoices; other currencies; costs targeted at a field or crop on approval; managing remembered decisions.

Decisions (2026-12-04, by the building agent; not yet confirmed with the client):

- A KSeF token, not a certificate: a farmer makes a token in the free ministry app after signing in with Profil Zaufany; a certificate means a key pair and a signing request, too much for most farms. Such a token needs no approval (only one generated from a token session does).
- Downloads use the recommended export (`POST /invoices/exports`) with the High Water Mark and deduplication by KSeF number; the package is decrypted and read from a temporary file one invoice at a time, so the small server holds one invoice in memory, not the package.
- The day of a purchase or cost is the invoice's delivery day when it has one, else its issue day; costs go to the whole farm in the season of that day (they can be edited and targeted afterwards in Koszty).
- A correction does not become a purchase of its own: economics prices a product by its latest purchase, and a purchase of minus one canister would make a nonsense price. It changes the original's purchase lines and costs instead.
- Only invoices in złoty, in the FA form, can be approved; others can only be left out (and typed in by hand).
- Flat-rate farmer or VAT payer: both net and gross are stored, the farm's VAT basis decides which counts, as for typed-in purchases.
- The suggested contact is a contact whose name or company is the seller's name; Sierra keeps no NIP on contacts.
- Remembered decisions are per seller NIP and line text (folded); the newest from another seller is the fallback.

## 5. User experience (mobile + desktop)

Responsive does not just mean "the same page squeezed". Each screen is designed for both form factors.

### 5.1 Phone (primary)

- Bottom navigation bar (Dashboard · Tickets · Assets · Notes · More) reachable with a thumb; a prominent floating **"+"** button for quick add (ticket, note, photo, voice note).
- Large tap targets (≥ 44 px), high contrast readable in sunlight, minimal typing (pickers, chips, dictation, camera).
- Ticket board becomes swipeable status columns or a grouped list; detail screens are single column with sticky action buttons (change status, add photo, comment).
- Camera-first photo flow: take "before" photo → do work → take "after" photo from the same ticket in two taps.
- Installable PWA, full-screen, respects safe areas (notch), works in portrait and landscape.

### 5.2 Desktop / tablet

- Persistent left sidebar navigation + top bar with global search (`Ctrl/⌘ K`) and organization switcher.
- Multi-pane layouts: list on the left, ticket/asset detail on the right (no full page reloads); Kanban board with drag & drop across all status columns.
- Dense, sortable tables with column filters for tickets, machines, contacts; bulk actions (assign, change status).
- Dashboard as a grid of widgets (overdue, urgent, machines needing attention, upcoming inspections, recent activity).
- Keyboard shortcuts for frequent actions (new ticket, search, navigate lists); drag & drop file upload.
- Tablet: hybrid — sidebar collapses, two-pane layouts where width allows.

### 5.3 Visual design

- Clean, modern, calm look (shadcn/ui-style), consistent design system: spacing, typography, colours, icons ([ICONS.md](ICONS.md)).
- Light and dark mode.
- Colour coding for status and priority, asset photos/avatars for quick recognition.
- Empty states, skeleton loaders, and friendly confirmations instead of blank screens and spinners.

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-1 **Multi-tenancy** | Every tenant-owned row has `organization_id`; all queries are scoped by it at the data-access layer (no "forgot the WHERE" bugs). Option to add PostgreSQL Row-Level Security as a second line of defence. Files stored under a per-tenant prefix. |
| NFR-2 **Responsive, mobile-primary, desktop first-class** | Every screen is tested on phone (≈360–430 px), tablet, and desktop (≥1280 px) widths. Phone is the primary target; desktop has dedicated layouts (see §5). |
| NFR-3 **PWA** | Installable on phone home screen; camera and microphone access for photos and dictation. *(Later)* offline drafts with sync when signal returns — farms often have poor coverage. |
| NFR-4 **Performance** | Initial load < 2 s on 4G; interactions feel instant (optimistic updates). |
| NFR-5 **i18n** | UI translatable from day one. Polish first, English second. Dates/units per organization. |
| NFR-6 **Security** | Hashed passwords (argon2/bcrypt), HTTP-only session cookies, CSRF protection, rate limiting on auth, upload validation (type/size), server-side permission checks on every endpoint. |
| NFR-7 **Audit** | Ticket and asset changes are recorded (who/when/what). |
| NFR-8 **Backups** | Daily DB backups and versioned file storage. |
| NFR-9 **Cost** | Low running cost for a single farm (target: under ~€10/month), scaling up for SaaS. |
| NFR-10 **Accessibility** | Keyboard navigable, sensible contrast, semantic HTML. |
| NFR-11 **SaaS readiness** | Tenant signup flow, plans/limits (users, storage), billing (Stripe) — **designed for, not built** in MVP. |

## 7. Proposed tech stack

Recommendation: **reuse the Foxtrot stack** (it's the one you like, it's fast, and its deployment/infra already exists and is proven).

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript, Tailwind CSS 4, own component kit in the shadcn style (`clsx` + `tailwind-merge`), TanStack Query, React Router | Snappy SPA, polished accessible components, great mobile UX. Same libraries as Foxtrot, so no new tooling to learn. |
| Backend | Node.js + Fastify 5 + TypeScript | Same as Foxtrot; fast, simple. |
| Validation / shared types | zod in a shared package | One schema for API + UI forms. |
| Database | PostgreSQL + Drizzle ORM (PGlite for zero-setup local dev) | Same as Foxtrot; strong relational model for tickets/assets/tenants. |
| Files | S3 (MinIO / local fs in dev), sharp for thumbnails | Same as Foxtrot. |
| Dictation | Browser Web Speech API (MVP); server-side Whisper / AWS Transcribe for voice memos (Phase 2) | Same as Foxtrot for MVP; zero cost. |
| Auth | Cookie sessions + optional Google sign-in | Same as Foxtrot, extended with memberships/roles. |
| Map | Leaflet; all tiles from GUGiK: aerial photos, parcel and soil contour overlays, and the map with names (OpenStreetMap data, rendered and served by GUGiK; credited to both) | All sources are raster, which Leaflet handles in a small bundle and without WebGL. Wrapped in one component, loaded only where a map is shown. |
| Land data | ULDK and KIEG (GUGiK) called from the API server; boundaries as GeoJSON in JSON columns; `@turf/union` to merge them | Free public services, no key. No database extension, so it runs on PGlite and PostgreSQL alike. |
| Infra | Terraform on AWS (EC2 + CloudFront + S3), GitHub Actions | Same as Foxtrot; cheap for one tenant. |

Main difference vs. Foxtrot: Foxtrot scopes data by `owner_id` (single user); Sierra scopes by `organization_id` with **memberships + roles + capability checks**.

**Alternative:** Django + Django REST Framework (backend you already know) + the same React frontend. Gives a free admin panel and mature auth/permissions; costs two languages and a less unified codebase. Viable if you prefer to own the backend in Python.

## 8. High-level data model (draft)

```
organizations(id, name, slug, settings…)
users(id, email, name, password_hash, locale…)
memberships(user_id, organization_id, role)
invitations(organization_id, email, role, token, expires_at)

assets(id, organization_id, kind[machine|building|field|…], parent_id, name, type, status, photo_file_id, notes, created_at…)
   └ details (JSON, validated per kind): make, model, year, plate, vin, inspection/insurance/service due | address, area_m2, year built | usable_area_ha
fields(asset_id, organization_id, boundary (GeoJSON), boundary_source[parcels|manual], boundary_area_ha)   -- land side of a field asset
field_season_areas(field_id, organization_id, season, area_ha)   -- the area a past season keeps when the field's land changes later
field_exclusions(id, organization_id, field_id, name, kind[area|buffer], geometry (GeoJSON), line?, width_m?)   -- parts of a field that are not treated
parcels(id, organization_id, teryt, number, precinct, commune, county, voivodeship, geometry (GeoJSON), area_ha, area_source[registry|computed], computed_area_ha, soil_classes[], fetched_at)
field_parcels(field_id, parcel_id)   -- many to many
lpis_imports(id, organization_id, season, source, file_name, farm_number, parcel_count, skipped[], imported_by, imported_at)   -- a season's ARiMR application as last imported; the file is not kept
lpis_parcels(id, organization_id, season, designation, field_id, crop_name, crop_code, crop?, declared_area_ha, geometry (GeoJSON), area_ha, payments[], eco_schemes[], imported_at)   -- declared agricultural parcels (działki rolne), one field each
crops(id, organization_id, field_id, season, crop, name, variety, role[main|catch], area_ha, planned_yield?, planned_unit)   -- season = harvest year; planned_yield per ha in planned_unit (t|dt|kg|pcs)
products(id, organization_id, name, kind, unit, registration_no, active_substance, register_id?, stock_min?, deleted_at)   -- register_id: the official register's entry; stock_min: the low-stock minimum
register_products(id, name, registration_no, registration_key, kind, holder, substances, authorised_until, sale_until, use_until, withdrawn_on, unit, label_url, search)   -- global (no organization): the MRiRW register
register_uses(product_id, position, crops, pests, dose, max_dose, dose_unit, timing, method, grp, minor_use, combined)   -- the uses on a label
register_state(id, data_date, loaded_at, checked_at, error, products, uses)   -- which register is loaded
treatments(id, organization_id, field_id, crop_id, season, kind, status[planned|done], group_id?, date, start_time, area_ha, ticket_id, performed_by, reason, bbch, water_l_per_ha, notes)   -- group_id: one treatment saved on several fields
treatment_products(treatment_id, product_id, dose, quantity)   -- per ha and total, in the product's unit
treatment_machines(treatment_id, asset_id)
yields(id, organization_id, field_id, crop_id, season, date, area_ha, quantity, unit, output, moisture_pct, ticket_id)
economics_settings(organization_id, cost_basis[net|gross])
   -- records (§4.16): no tables of their own; the plant protection record, field card and treatment list are built from the rows above
satellite_images(id, organization_id, field_id, shape_key, scene_id, date, clear_pct, source, layers?)   -- one Sentinel-2 date per field outline; layers = NDVI and NDMI grids
purchases(id, organization_id, date, counterparty, contact_id, document_no, source[manual|ksef], source_ref)
purchase_lines(purchase_id, product_id?, description, quantity, unit, net_amount, vat_rate, gross_amount)   -- money in grosze
costs(id, organization_id, season, date, category, field_id?, crop_id?, crop?, crop_name?, net_amount, vat_rate, gross_amount, ...)
revenues(id, organization_id, season, date, kind[sale|valuation|subsidy|other], field_id?, crop_id?, crop?, crop_name?, output, quantity, unit, net_amount, vat_rate, gross_amount, ...)
stock_entries(id, organization_id, product_id, kind[opening|count], date, quantity, unit, note, created_by)   -- set the stock on a day; stock itself is worked out from purchases, treatments and these
ksef_connections(organization_id, nip, environment[prod|test], token_cipher, token_nonce, token_key_id, token_ref, token_valid_to, sync_from, hwm, state[ok|error|reconnect], error, last_sync_at, ...)   -- the KSeF token sealed with AES-256-GCM
ksef_invoices(id, organization_id, ksef_number, kind, number, issue_date, delivery_date, seller_nip, seller_name, currency, net/vat/gross, corrects, xml, status[new|approved|ignored], purchase_id?, ...)
ksef_invoice_lines(invoice_id, position, description, unit, quantity, net/gross, vat_rate, before, action[product|cost|ignore]?, product_id?, pack_size?, pack_unit?, cost_category?, purchase_line_id?, cost_id?)
ksef_mappings(organization_id, seller_nip, line_key, action, product_id?, pack_size?, pack_unit?, cost_category?)   -- remembered decisions
meter_readings(asset_id, kind[hours|km], value, recorded_at, recorded_by)

tickets(id, organization_id, number, title, description, status, priority, category_id,
        reporter_id, due_date, estimate_minutes, created_at, updated_at, deleted_at)
ticket_assignees(ticket_id, user_id)
ticket_assets(ticket_id, asset_id)
ticket_checklist_items(ticket_id, text, done, position)
comments(id, ticket_id, author_id, body, created_at)
time_logs(id, ticket_id, user_id, minutes, date, note)
categories(id, organization_id, name, color)
labels / ticket_labels
notes(id, organization_id, author_id, title, body, visibility[private|shared], created_at, updated_at)
contacts(id, organization_id, name, company, category, phones[], email, address, lat, lng, website, notes, tags)
asset_contacts(asset_id, contact_id, role)   -- e.g. "dealer", "electrician"
ticket_contacts(ticket_id, contact_id)
   (notes link directly: notes.ticket_id / asset_id / contact_id)
files(id, organization_id, owner_type, owner_id, tag[before|after|other|audio], storage_key, mime, size…)
work_days(organization_id, user_id, date, kind[work|vacation|sick], minutes, note, updated_by)   -- one row per person and day
activity_log(id, organization_id, entity_type, entity_id, actor_id, action, diff, created_at)
notifications(id, user_id, organization_id, type, payload, read_at)
```

## 9. Release plan

**MVP (Phase 1)** — usable by the family farm:
1. Auth, organization, memberships, roles & permissions, invitations.
2. Machines and buildings (CRUD, photos, detail pages with related tickets).
3. Tickets: all fields above, before/after photos, comments, history, checklist, time logs.
4. List + Board + My tickets views, filters, search.
5. Notes with voice dictation (dictation on all long text fields), note → ticket.
6. Contacts with tap-to-call / SMS / email / navigate, linked to machines, buildings, tickets.
7. Role-based dashboards, in-app notifications.
8. Mobile-primary UI with dedicated desktop layouts, PWA, light/dark mode, Polish/English.
9. Deployment to AWS.

**Phase 2:** recurring maintenance schedules, inspection/insurance reminders via email/push, machine cost tracking, calendar view, voice memos with server-side transcription, offline drafts, sub-locations & child equipment.

**Phase 3 (SaaS):** self-service tenant signup, plans & limits, Stripe billing, custom workflows/fields per tenant, super-admin panel, custom domain, data export.

**Fields and farm economics:** a separate track, planned in [FEATURE-RESEARCH.md](FEATURE-RESEARCH.md). Step 1 (fields registry, map, Geoportal import, soil classes to view) is built, see §4.12. Step 2 (seasons, crops, product list, treatments, yields) is built, see §4.13. Step 3 (economics: purchases, costs, revenues, the report) is built, see §4.14; stock levels over purchases and treatments, §4.17. Step 5 (satellite layers, view only) is built, see §4.15. Step 4 (KSeF import of purchase invoices) is built, see §4.20. Steps 6 and 7 (soil test and yield maps, fertilizing maps and tractor export) are on hold.

**Ideas for later:** fuel log, spare parts inventory, livestock, weather, more reports export (PDF/Excel; the plant protection record, field card and treatment list are built, §4.16).

## 10. Open questions

> The MVP was built with the **defaults below**; each is a small change if you decide otherwise.
>
> | # | Default used |
> |---|---|
> | 1 | Polish first, English second; each user picks their language. In Polish a ticket is called "zadanie". |
> | 2, 3 | Owner / Admin / Employee. Employees see all tickets and may report new ones — both are switches in *Settings → Farm*. |
> | 4 | To do → In progress → Blocked → Done (+ Cancelled). No separate "verified" step. |
> | 5 | Sign-in by e-mail + password. People join through an invitation link, or a manager creates the account for them. Username + PIN is not built. |
> | 6 | Manual time entries (hours, date, note). No timer, no payroll. |
> | 9 | Online only. |
> | 10 | In-app notifications only. |
> | 11, 12 | Foxtrot-style TypeScript stack, deployed to the same AWS account with the same setup; no custom domain. |
> | 14 | Live dictation only (as in Foxtrot). |
> | 15 | Notes are private by default, with a "visible to the whole farm" switch. |
> | 16 | Employees see the whole contact directory. |

1. **Language:** Should the UI be Polish first (and English second)?
2. **Roles:** Are Owner / Admin / Employee (+ later Guest) the right set? Should employees see **all** tickets or only their own?
3. **Ticket creation by employees:** Can workers create tickets (e.g. report a broken machine) or only owners/admins?
4. **Workflow:** Is *To do → In progress → Blocked → Done (+ Cancelled)* enough? Does someone need to **approve/verify** finished work (e.g. *Done → Verified* after checking the "after" photo)?
5. **Accounts for workers:** Do all workers have email addresses / smartphones, or do we need username + PIN logins or a shared device mode?
6. **Time tracking:** Is manual "hours spent" enough, or do you want a start/stop timer? Is time used for payroll?
7. **Machines:** Which fields matter most — engine hours, mileage, inspection, insurance, service intervals? Roughly how many machines and buildings?
8. **Scale:** How many people will use it on the family farm?
9. **Offline:** How good is mobile coverage on the farm — is offline mode needed in the MVP?
10. **Notifications:** In-app only for MVP, or email / push / SMS from the start?
11. **Stack:** OK with the Foxtrot-like TypeScript stack, or prefer the Django backend?
12. **Hosting:** Same AWS setup as Foxtrot (separate account/project), and is a custom domain planned?
13. **Branding:** Is "Sierra" the product name shown in the UI? Any preferred colours/logo?
14. **Voice:** Is live dictation (like Foxtrot) enough for the MVP, or do you also want recorded voice memos (audio kept + transcribed server-side, small per-minute cost)?
15. **Notes:** Should notes be private by default or shared with the whole farm?
16. **Contacts:** Should employees see the full contact directory, or only contacts linked to their tickets?

## 11. Implementation status (MVP)

**Built**

- Accounts: sign-up creates a farm with its owner; sign-in, sign-out, profile, password change; several farms per user with a switcher.
- Team: roles and permissions (capability based, enforced on the server), invitation links, accounts created by a manager, role change, removing access, temporary password set by a manager.
- Tickets: all fields from §4.2, per-farm numbering (`GZD-12`), list and Kanban board (drag & drop), filters, sorting, search, checklist, comments with @mentions, time log vs. estimate, before / after / other photos, PDF attachments, full history, in-app notifications.
- Machines and buildings: registry with photos and cover, details, deadlines (inspection, insurance, service), meter readings (engine hours, km), documents, linked contacts, related open and closed tickets.
- Fields (§4.12): registry with list and map, parcels imported from Geoportal by precinct and number or by tapping the map, boundary and registered area per parcel, computed area as a marked fallback, usable area, soil class contours as an overlay and class codes per parcel; tickets, notes, photos, documents and contacts as for other assets.
- Field geometry (§4.12, FR-F10 to FR-F15): boundaries drawn or edited by hand on the aerial map by touch or mouse with a live area, snapping to parcels and neighbours, back to the parcels' outline; split along a drawn line and merge of neighbours; excluded areas (drawn, or strips along a line) and the treated area, offered in the treatment form; GeoJSON, KML and Shapefile export; past seasons keep their area when the land changes.
- Crops, treatments and yields (§4.13): crops per field and season (harvest year), the farm's product list, treatment log with products, doses and totals (spraying with the plant protection record fields), recorded from a finished field ticket or anywhere, yields; season view at `/crops`, history by season on each field. One treatment on several fields picked on the map or by crop, planned treatments (marked done in one tap, handed to a worker as a ticket, on the dashboard, left out of economics) and copies to next season or other fields (FR-C9 to FR-C11). The ministry's plant protection product register kept current from dane.gov.pl: products found and picked from it (also in the treatment form), status badges, the label's uses on the product's page, and label warnings in the treatment form (crop not covered, dose above the label, past the use-up date); EPPO codes for every crop (FR-C12 to FR-C14).
- Records and printouts (§4.16): the plant protection record for a year, a season or any days, checked for completeness with a way to fix each gap, as PDF, XLSX, CSV and JSON (always in Polish); the field card per field and season on screen and as PDF; the season's treatment list filtered and exported to XLSX or CSV; at `/records`, for every member.
- Stock levels (§4.17): stock per product from purchases, done treatments and counts, exact and in the product's unit; value first in, first out (managers only); planned use and shortages; warnings (negative, short for plans, low, past the use-up date) with a one-tap fix; history; counts and opening stocks; at `/stock`, on each product's page and in the treatment form's product picker; CSV.
- ARiMR application import (§4.19): the eWniosekPlus GML (or a ZIP of it) read on the server, previewed on a map and matched to fields by overlap, parcels linked, made into fields or left out, crops set, re-import of a corrected application with what changed; declared against Sierra's area on the field's page and per season; the agricultural parcels as the location in the plant protection record and on the field card; at `/fields/arimr`.
- Crop rotation and planned yields (§4.18): fields × seasons grid with crop colours (table on a desktop, a strip per field on a phone), a crop filled on many fields at once, a season copied to another, hectares per crop, the map coloured by a season (also on the fields map), planned against harvested yield per crop and field, rotation hints with GAEC 7 and the eco-scheme's crop structure checked, XLSX and CSV; at `/rotation`.
- KSeF purchase invoices (§4.20): a farm connected with a KSeF token (kept encrypted, the key in AWS SSM), a daily download by High Water Mark (and on demand), an inbox where each line becomes a product purchase (with pack sizes), a cost or nothing, suggestions remembered per seller, corrections applied to the original; at Ekonomika → Faktury, owner and admin; the QA farm on the ministry's TEST environment.
- Economics (§4.14): purchases price the products, other costs and revenues per field, crop or farm, the report per field and crop with figures per hectare, the gaps listed, CSV export; at `/economics`, owner and admin only.
- Satellite layers (§4.15): vegetation (NDVI) and crop moisture (NDMI) from Sentinel-2 on a field's map, the dates without cloud over the field newest first, legend, field or fixed scale, value under a tap; for everyone who can see the field.
- Notes: quick capture, private or shared, photos, link to a machine or building, one-tap "turn into a ticket".
- Work time: one total per person and day with a note, the day's ticket time next to it, own month view, team view by day / week / month, spreadsheet export; employees can change the current and previous month, owner and admin anything.
- Vacation and sick leave: entered as a range (also ahead), never overwriting logged hours; vacation visible to the team, sick leave only to the person and managers; notifications to owner and admin; "who is away" list; shown and counted in the work-time views and the export.
- Dictation on every longer text field (Web Speech API).
- Contacts: directory with tap-to-call / SMS / e-mail / navigate / website, linked to machines, buildings and tickets. Team members' numbers are tap-to-call too.
- Dashboard per role, global search (`Ctrl/⌘ K`), light and dark theme, Polish and English, installable PWA shell.
- Phone layout (bottom bar, quick-add button, full-screen ticket) and desktop layout (sidebar, side drawer, board, inline filters).
- Deployment on AWS like Foxtrot (EC2 + PostgreSQL behind CloudFront, S3 for files, daily database snapshots, Terraform, GitHub Actions plan and deploy).
- Security: scrypt password hashes, HTTP-only session cookies, CSRF header check, rate-limited sign-in, upload type and size validation, tenant scoping on every query.

**Not built yet** (from §4–§6)

- "Sign in with Google", password reset by e-mail, username + PIN accounts (FR-1, FR-2, FR-5).
- Calendar view and saved filters (FR-T3, FR-T4); due-soon / overdue *notifications* (the dashboard shows them instead) (FR-T8).
- Sub-locations and child equipment in the UI (FR-B2, FR-B4) — the data model already supports nesting.
- Guest / contractor role, trash with restore, custom ticket workflows.
- Offline mode, push / e-mail notifications, recurring maintenance, cost tracking, voice memos (Phase 2).
- PostgreSQL row-level security as a second line of defence (NFR-1); a custom domain.
- Work time and leave extras: pay rates and pay calculation, overtime rules, monthly approval, leave approval and balances, half days, reminders (§4.10 and §4.11 "Later").
- Fields: importing shapes (Shapefile, KML), a boundary per season, splitting a parcel between fields by area, the area of each soil class, steps 4, 6 and 7 in FEATURE-RESEARCH.md (on hold), and the "Later" items of §4.12 to §4.15.
- Self-service plans and billing (Phase 3).
