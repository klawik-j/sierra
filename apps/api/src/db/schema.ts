import { sql } from "drizzle-orm";
import { bigint, boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { AreaGeometry, AssetDetails, OrgSettings, SatelliteLayerDto } from "@sierra/shared";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

export const users = pgTable("users", {
  id: text().primaryKey(),
  email: text().notNull().unique(),
  name: text().notNull(),
  phone: text(),
  passwordHash: text().notNull(),
  locale: text().notNull().default("pl"),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const organizations = pgTable("organizations", {
  id: text().primaryKey(),
  name: text().notNull(),
  ticketPrefix: text().notNull().default("SRA"),
  ticketSeq: integer().notNull().default(0),
  address: text(),
  phone: text(),
  settings: jsonb().$type<OrgSettings>().notNull(),
  createdAt: createdAt(),
});

/** Tenant key: every organization-owned row carries it and every query filters on it. */
const orgId = () =>
  text()
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const userRef = () => text().references(() => users.id, { onDelete: "set null" });

export const memberships = pgTable(
  "memberships",
  {
    orgId: orgId(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text().notNull(),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] }), index().on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    token: text().notNull().unique(),
    email: text(),
    role: text().notNull(),
    invitedBy: userRef(),
    createdAt: createdAt(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
  },
  (t) => [index().on(t.orgId)],
);

export const categories = pgTable(
  "categories",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    name: text().notNull(),
    color: text().notNull(),
    sortOrder: integer().notNull().default(0),
  },
  (t) => [index().on(t.orgId)],
);

export const assets = pgTable(
  "assets",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    kind: text().notNull(),
    parentId: text().references((): AnyPgColumn => assets.id, { onDelete: "set null" }),
    name: text().notNull(),
    type: text().notNull(),
    status: text().notNull().default("operational"),
    notes: text(),
    details: jsonb().$type<AssetDetails>().notNull(),
    coverFileId: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index().on(t.orgId, t.kind)],
);

/**
 * Land side of an asset of kind "field". The asset row is the field's identity (name, tickets, photos, and later
 * seasons and crops); this row holds its outline, which is kept apart from the parcels the field lies on:
 * one parcel can hold two fields and one field can span several parcels.
 */
export const fields = pgTable(
  "fields",
  {
    assetId: text()
      .primaryKey()
      .references(() => assets.id, { onDelete: "cascade" }),
    orgId: orgId(),
    /** GeoJSON Polygon or MultiPolygon, WGS84. */
    boundary: jsonb().$type<AreaGeometry>(),
    /** "parcels": merged from the linked parcels and rebuilt when they change. "manual": drawn by the user, left alone. */
    boundarySource: text().notNull().default("parcels"),
    /** Hectares, measured from `boundary`. */
    boundaryAreaHa: doublePrecision(),
    /**
     * Hectares the field had when it was deleted (`FieldDto.areaHa` then), so past seasons' figures stay as they were
     * when its parcels are later reused and refreshed. Null while the field is live, or when it had no area.
     */
    areaHaAtDeletion: doublePrecision(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId)],
);

/** A cadastral parcel (działka ewidencyjna) imported from Geoportal; one row per parcel and farm. */
export const parcels = pgTable(
  "parcels",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    /** Full identifier built on TERYT codes, e.g. `022602_1.0003.59`. */
    teryt: text().notNull(),
    number: text().notNull(),
    precinct: text(),
    commune: text(),
    county: text(),
    voivodeship: text(),
    /** GeoJSON Polygon or MultiPolygon, WGS84. */
    geometry: jsonb().$type<AreaGeometry>().notNull(),
    /** Hectares: registered when `areaSource` is "registry", otherwise equal to `computedAreaHa`. */
    areaHa: doublePrecision().notNull(),
    areaSource: text().notNull(),
    computedAreaHa: doublePrecision().notNull(),
    soilClasses: jsonb().$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.orgId, t.teryt)],
);

export const fieldParcels = pgTable(
  "field_parcels",
  {
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    parcelId: text()
      .notNull()
      .references(() => parcels.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.fieldId, t.parcelId] }), index().on(t.orgId), index().on(t.parcelId)],
);

/**
 * The area to calculate with that a field had in a past season, saved when its land changed (outline redrawn, parcels
 * added or removed, usable area edited, split, merged) so that the season's figures stay as they were.
 */
export const fieldSeasonAreas = pgTable(
  "field_season_areas",
  {
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    season: integer().notNull(),
    areaHa: doublePrecision().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.fieldId, t.season] }), index().on(t.orgId)],
);

/** An area of a field that is not treated: drawn, or a strip of `widthM` metres along a drawn line. */
export const fieldExclusions = pgTable(
  "field_exclusions",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** "area" (drawn) or "buffer" (a strip along `line`). */
    kind: text().notNull(),
    /** GeoJSON Polygon or MultiPolygon, WGS84: the area as drawn, or the strip worked out from the line. */
    geometry: jsonb().$type<AreaGeometry>().notNull(),
    line: jsonb().$type<[number, number][]>(),
    widthM: doublePrecision(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId), index().on(t.fieldId)],
);

/**
 * A season's area-aid application (wniosek o płatności obszarowe) as last imported from ARiMR's eWniosekPlus GML.
 * The file itself is not kept.
 */
export const lpisImports = pgTable(
  "lpis_imports",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    /** The application year, which is the harvest year. */
    season: integer().notNull(),
    /** "ewniosekplus-gml". */
    source: text().notNull(),
    fileName: text().notNull(),
    farmNumber: text(),
    parcelCount: integer().notNull(),
    /** Designations left out, so a corrected file does not offer them as new. */
    skipped: jsonb().$type<string[]>().notNull().default([]),
    importedBy: userRef(),
    importedAt: ts("imported_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.orgId, t.season)],
);

/**
 * A declared agricultural parcel (działka rolna, the LPIS/GSA parcel) of a season's application, linked to the field it
 * is. A field may hold several; a parcel belongs to one field.
 */
export const lpisParcels = pgTable(
  "lpis_parcels",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    season: integer().notNull(),
    designation: text().notNull(),
    fieldId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    cropName: text(),
    cropCode: text(),
    /** The crop in Sierra's list, as confirmed on import. */
    crop: text(),
    declaredAreaHa: doublePrecision(),
    /** GeoJSON Polygon or MultiPolygon, WGS84, from the file. */
    geometry: jsonb().$type<AreaGeometry>(),
    areaHa: doublePrecision(),
    payments: jsonb().$type<string[]>().notNull().default([]),
    ecoSchemes: jsonb().$type<string[]>().notNull().default([]),
    importedAt: ts("imported_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.orgId, t.season, t.designation), index().on(t.fieldId)],
);

export const meterReadings = pgTable(
  "meter_readings",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    assetId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    value: doublePrecision().notNull(),
    recordedAt: text().notNull(),
    recordedBy: userRef(),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.assetId)],
);

export const contacts = pgTable(
  "contacts",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    name: text().notNull(),
    company: text(),
    category: text().notNull().default("other"),
    phone: text(),
    phone2: text(),
    email: text(),
    address: text(),
    website: text(),
    notes: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index().on(t.orgId)],
);

export const assetContacts = pgTable(
  "asset_contacts",
  {
    orgId: orgId(),
    assetId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    role: text(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.contactId] }), index().on(t.orgId)],
);

export const tickets = pgTable(
  "tickets",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    number: integer().notNull(),
    title: text().notNull(),
    description: text(),
    status: text().notNull().default("todo"),
    priority: text().notNull().default("normal"),
    categoryId: text().references(() => categories.id, { onDelete: "set null" }),
    reporterId: userRef(),
    dueDate: text(),
    estimateMinutes: integer(),
    labels: jsonb().$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: ts("completed_at"),
    deletedAt: ts("deleted_at"),
  },
  (t) => [uniqueIndex().on(t.orgId, t.number), index().on(t.orgId, t.status)],
);

const ticketRef = () =>
  text()
    .notNull()
    .references(() => tickets.id, { onDelete: "cascade" });

export const ticketAssignees = pgTable(
  "ticket_assignees",
  {
    orgId: orgId(),
    ticketId: ticketRef(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.userId] }), index().on(t.orgId), index().on(t.userId)],
);

export const ticketAssets = pgTable(
  "ticket_assets",
  {
    orgId: orgId(),
    ticketId: ticketRef(),
    assetId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.assetId] }), index().on(t.orgId), index().on(t.assetId)],
);

export const ticketContacts = pgTable(
  "ticket_contacts",
  {
    orgId: orgId(),
    ticketId: ticketRef(),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.contactId] }), index().on(t.orgId)],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    ticketId: ticketRef(),
    text: text().notNull(),
    done: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [index().on(t.orgId, t.ticketId)],
);

export const comments = pgTable(
  "comments",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    ticketId: ticketRef(),
    authorId: userRef(),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.ticketId)],
);

export const timeLogs = pgTable(
  "time_logs",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    ticketId: ticketRef(),
    userId: userRef(),
    minutes: integer().notNull(),
    date: text().notNull(),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.ticketId)],
);

/** A person's total working time for one calendar day; at most one row per person and day. */
export const workDays = pgTable(
  "work_days",
  {
    orgId: orgId(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: text().notNull(),
    /** "work" (hours in `minutes`) or a day of leave: "vacation" / "sick" (minutes 0). */
    kind: text().notNull().default("work"),
    minutes: integer().notNull(),
    note: text(),
    updatedBy: userRef(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId, t.date] }), index().on(t.orgId, t.date)],
);

export const notes = pgTable(
  "notes",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    authorId: userRef(),
    title: text(),
    body: text().notNull().default(""),
    shared: boolean().notNull().default(false),
    ticketId: text().references(() => tickets.id, { onDelete: "set null" }),
    assetId: text().references(() => assets.id, { onDelete: "set null" }),
    contactId: text().references(() => contacts.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId)],
);

/** Polymorphic attachment: `ownerType` + `ownerId` point at a ticket, asset or note of the same organization. */
export const files = pgTable(
  "files",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    ownerType: text().notNull(),
    ownerId: text().notNull(),
    tag: text().notNull().default("other"),
    name: text().notNull(),
    mime: text().notNull(),
    size: integer().notNull(),
    width: integer(),
    height: integer(),
    caption: text(),
    storageKey: text().notNull(),
    previewKey: text(),
    thumbKey: text(),
    uploadedBy: userRef(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.ownerType, t.ownerId)],
);

export const activity = pgTable(
  "activity",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    entityType: text().notNull(),
    entityId: text().notNull(),
    entityLabel: text().notNull().default(""),
    actorId: userRef(),
    action: text().notNull(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.entityType, t.entityId), index().on(t.orgId, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text().notNull(),
    ticketId: text().references(() => tickets.id, { onDelete: "cascade" }),
    actorId: userRef(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.userId, t.createdAt)],
);

/**
 * What the farm applies to its fields (fertilizers, plant protection products, seed). Quantities and, later, purchase
 * prices are in `unit`, so it is fixed once a treatment uses the product. A used product is archived, never deleted.
 */
export const products = pgTable(
  "products",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    name: text().notNull(),
    kind: text().notNull(),
    unit: text().notNull(),
    registrationNo: text(),
    activeSubstance: text(),
    notes: text(),
    /** The official register's entry (`register_products.id`) the product is. No foreign key: the register is reloaded every month and keeps its ids. */
    registerId: text(),
    /** Stock below this (in the product's unit) is low; null: no minimum. Set through the stock feature, not the product form. */
    stockMin: doublePrecision(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index().on(t.orgId)],
);

/**
 * The official register of plant protection products (MRiRW, published monthly on dane.gov.pl). The same for every
 * farm: no `org_id`, and nobody writes to it but the import (`features/products/register-sync.ts`), which replaces it
 * in one transaction. A product that leaves the register is kept, marked `withdrawnOn`, because farms link to it.
 */
export const registerProducts = pgTable(
  "register_products",
  {
    /** The register's id_sor, lower case without braces. */
    id: text().primaryKey(),
    name: text().notNull(),
    registrationNo: text().notNull(),
    /** `registrationKey()` of the number, to match a farm's product by it. */
    registrationKey: text().notNull(),
    kind: text().notNull(),
    holder: text(),
    substances: text(),
    /** YYYY-MM-DD. */
    authorisedUntil: text(),
    saleUntil: text(),
    useUntil: text(),
    withdrawnOn: text(),
    unit: text().notNull(),
    labelUrl: text(),
    /** Name, number and substances folded (`foldText`), what a search looks in. */
    search: text().notNull(),
  },
  (t) => [index().on(t.registrationKey)],
);

/** The uses on a register product's label, in the register's order. Replaced with the product's data on every import. */
export const registerUses = pgTable(
  "register_uses",
  {
    productId: text()
      .notNull()
      .references(() => registerProducts.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    crops: text().notNull(),
    pests: text(),
    dose: text(),
    maxDose: doublePrecision(),
    doseUnit: text(),
    timing: text(),
    method: text(),
    grp: integer(),
    minorUse: boolean().notNull().default(false),
    combined: text(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.position] })],
);

/** One row (`id` 1): which register is loaded, and how the last check for a newer one went. */
export const registerState = pgTable("register_state", {
  id: integer().primaryKey(),
  /** The day the register describes. */
  dataDate: text(),
  loadedAt: ts("loaded_at"),
  checkedAt: ts("checked_at"),
  /** Why the last check failed; null when it worked. */
  error: text(),
  products: integer().notNull().default(0),
  uses: integer().notNull().default(0),
});

/** What a field grows in a season. A season is its harvest year; a field can carry a main crop and catch crops, or be split. */
export const crops = pgTable(
  "crops",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id),
    season: integer().notNull(),
    crop: text().notNull(),
    name: text(),
    variety: text(),
    role: text().notNull().default("main"),
    /** Null: the whole field. */
    areaHa: doublePrecision(),
    notes: text(),
    /** Planned yield of the main output per hectare, in `plannedUnit`. */
    plannedYield: doublePrecision(),
    plannedUnit: text().notNull().default("t"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId, t.season), index().on(t.fieldId)],
);

/** One operation on a field: tillage, sowing, fertilizing, spraying, harvest. `season` follows its crop when it has one. */
export const treatments = pgTable(
  "treatments",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id),
    cropId: text().references(() => crops.id),
    season: integer().notNull(),
    kind: text().notNull(),
    /** `planned` or `done`; only done treatments count (economics, the plant protection record). */
    status: text().notNull().default("done"),
    /** Shared by the records of one treatment saved on several fields at once. */
    groupId: text(),
    date: text().notNull(),
    startTime: text(),
    areaHa: doublePrecision().notNull(),
    ticketId: text().references(() => tickets.id, { onDelete: "set null" }),
    performedBy: userRef(),
    reason: text(),
    bbch: integer(),
    waterLPerHa: doublePrecision(),
    notes: text(),
    createdBy: userRef(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId, t.season), index().on(t.fieldId), index().on(t.ticketId), index().on(t.cropId), index().on(t.orgId, t.groupId)],
);

/** Products used in a treatment: dose per hectare and total quantity, both in the product's unit. */
export const treatmentProducts = pgTable(
  "treatment_products",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    treatmentId: text()
      .notNull()
      .references(() => treatments.id, { onDelete: "cascade" }),
    productId: text()
      .notNull()
      .references(() => products.id),
    dose: doublePrecision().notNull(),
    quantity: doublePrecision().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [index().on(t.treatmentId), index().on(t.productId)],
);

/** Machines used in a treatment. */
export const treatmentMachines = pgTable(
  "treatment_machines",
  {
    orgId: orgId(),
    treatmentId: text()
      .notNull()
      .references(() => treatments.id, { onDelete: "cascade" }),
    assetId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.treatmentId, t.assetId] }), index().on(t.assetId)],
);

/** What was harvested from a field in a season: `quantity` in total, in `unit`. */
export const yields = pgTable(
  "yields",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id),
    cropId: text().references(() => crops.id),
    season: integer().notNull(),
    date: text(),
    areaHa: doublePrecision().notNull(),
    quantity: doublePrecision().notNull(),
    unit: text().notNull(),
    output: text().notNull().default("main"),
    moisturePct: doublePrecision(),
    ticketId: text().references(() => tickets.id, { onDelete: "set null" }),
    notes: text(),
    createdBy: userRef(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId, t.season), index().on(t.fieldId), index().on(t.cropId)],
);

const money = () => bigint({ mode: "number" });

/** How a farm counts money: `costBasis` "net" (active VAT payer) or "gross" (flat-rate farmer). No row: gross, not yet chosen. */
export const economicsSettings = pgTable("economics_settings", {
  orgId: orgId().primaryKey(),
  costBasis: text().notNull(),
  updatedBy: userRef(),
  updatedAt: updatedAt(),
});

/**
 * A purchase document: an invoice or receipt, typed in (`source` "manual") or, from step 4, imported from KSeF (`source`
 * "ksef", `sourceRef` the KSeF number). Its lines are what the farm's product prices come from.
 */
export const purchases = pgTable(
  "purchases",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    date: text().notNull(),
    counterparty: text(),
    contactId: text().references(() => contacts.id, { onDelete: "set null" }),
    documentNo: text(),
    source: text().notNull().default("manual"),
    sourceRef: text(),
    notes: text(),
    createdBy: userRef(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // One purchase per imported document: a KSeF invoice cannot become two purchases. Typed-in ones have no `sourceRef`.
  (t) => [index().on(t.orgId, t.date), uniqueIndex().on(t.orgId, t.source, t.sourceRef)],
);

/** One line of a purchase. Money in whole grosze. `productId` is null only for an imported line not matched to a product yet. */
export const purchaseLines = pgTable(
  "purchase_lines",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    purchaseId: text()
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    productId: text().references(() => products.id),
    description: text(),
    quantity: doublePrecision().notNull(),
    unit: text().notNull(),
    netAmount: money().notNull(),
    vatRate: text(),
    grossAmount: money().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [index().on(t.purchaseId), index().on(t.orgId, t.productId)],
);

/**
 * What the farm entered about a product's stock besides purchases and treatments: an opening stock (`kind` "opening",
 * at the start of `date`) or a count ("count", at its end). Either sets the stock to `quantity` (in `unit`, any unit of the
 * product's kind); the difference from the records is the correction. See `features/stock`.
 */
export const stockEntries = pgTable(
  "stock_entries",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    productId: text()
      .notNull()
      .references(() => products.id),
    kind: text().notNull(),
    date: text().notNull(),
    quantity: doublePrecision().notNull(),
    unit: text().notNull(),
    note: text(),
    createdBy: userRef(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.orgId, t.productId)],
);

/** Columns shared by costs and revenues: the document, the season, and what it belongs to (a field and crop, a crop across fields, or the farm). */
const entryColumns = () => ({
  id: text().primaryKey(),
  orgId: orgId(),
  date: text().notNull(),
  season: integer().notNull(),
  description: text(),
  fieldId: text().references(() => assets.id),
  cropId: text().references(() => crops.id, { onDelete: "set null" }),
  crop: text(),
  cropName: text(),
  counterparty: text(),
  contactId: text().references(() => contacts.id, { onDelete: "set null" }),
  documentNo: text(),
  netAmount: money().notNull(),
  vatRate: text(),
  grossAmount: money().notNull(),
  notes: text(),
  createdBy: userRef(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A cost that is not a product applied to a field: services, fuel, rent, insurance, taxes, ... */
export const costs = pgTable(
  "costs",
  {
    ...entryColumns(),
    category: text().notNull(),
  },
  (t) => [index().on(t.orgId, t.season), index().on(t.cropId)],
);

/** Sales of the harvest, valuations of harvest kept, subsidies and other income. */
export const revenues = pgTable(
  "revenues",
  {
    ...entryColumns(),
    kind: text().notNull(),
    output: text(),
    quantity: doublePrecision(),
    unit: text(),
  },
  (t) => [index().on(t.orgId, t.season), index().on(t.cropId)],
);

/**
 * A farm's link to KSeF (one per farm): its NIP and the KSeF token the owner pasted, sealed with AES-256-GCM
 * (`core/secrets.ts`; never sent back to a browser), how far invoices have been read and how the last sync went.
 */
export const ksefConnections = pgTable("ksef_connections", {
  orgId: orgId().primaryKey(),
  nip: text().notNull(),
  /** "prod" or "test" (the ministry's test environment, for farms the server allows). */
  environment: text().notNull().default("prod"),
  tokenCipher: text().notNull(),
  tokenNonce: text().notNull(),
  tokenKeyId: text().notNull(),
  /** The token's reference number (its first part, not secret): what KSeF lists it under. */
  tokenRef: text().notNull(),
  tokenValidTo: ts("token_valid_to"),
  /** YYYY-MM-DD: invoices stored in KSeF from this day were asked for at the first sync. */
  syncFrom: text().notNull(),
  /** KSeF's High Water Mark after the last sync: every invoice stored before it has been read. The next sync starts here. */
  hwm: ts("hwm"),
  /** "ok", "error" or "reconnect", with the error's code and KSeF's own words. */
  state: text().notNull().default("ok"),
  error: text(),
  errorDetail: text(),
  /** When the last sync started (also one that failed), and how many new invoices the last finished one brought. */
  lastSyncAt: ts("last_sync_at"),
  lastSyncCount: integer(),
  connectedBy: userRef(),
  connectedAt: ts("connected_at").notNull().defaultNow(),
  updatedAt: updatedAt(),
});

/**
 * Purchase invoices downloaded from KSeF (the farm is the buyer), each once (`ksefNumber`). `xml` is the invoice as KSeF
 * keeps it, for audit; its lines are read into `ksef_invoice_lines`. Approving makes a purchase (`purchaseId`) and costs.
 */
export const ksefInvoices = pgTable(
  "ksef_invoices",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    ksefNumber: text().notNull(),
    environment: text().notNull(),
    kind: text().notNull(),
    number: text().notNull(),
    issueDate: text().notNull(),
    deliveryDate: text(),
    sellerNip: text(),
    sellerName: text(),
    buyerNip: text(),
    buyerName: text(),
    currency: text().notNull().default("PLN"),
    netAmount: money().notNull(),
    vatAmount: money().notNull(),
    grossAmount: money().notNull(),
    /** A correction: the KSeF number of the invoice it corrects. */
    corrects: text(),
    correctionReason: text(),
    /** Why the invoice could not be read; such an invoice can only be left out. */
    readError: text(),
    permanentStorageAt: ts("permanent_storage_at"),
    xml: text().notNull(),
    status: text().notNull().default("new"),
    purchaseId: text().references(() => purchases.id, { onDelete: "set null" }),
    decidedBy: userRef(),
    decidedAt: ts("decided_at"),
    importedAt: ts("imported_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.orgId, t.ksefNumber), index().on(t.orgId, t.status)],
);

/** The lines of an imported invoice as the seller wrote them, and, once approved, what each became. Money in grosze. */
export const ksefInvoiceLines = pgTable(
  "ksef_invoice_lines",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    invoiceId: text()
      .notNull()
      .references(() => ksefInvoices.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    description: text().notNull(),
    code: text(),
    unit: text(),
    quantity: doublePrecision(),
    unitPrice: doublePrecision(),
    netAmount: money().notNull(),
    grossAmount: money().notNull(),
    vatRate: text(),
    before: boolean().notNull().default(false),
    /** "product", "cost" or "ignore"; null until approved. */
    action: text(),
    productId: text().references(() => products.id, { onDelete: "set null" }),
    packSize: doublePrecision(),
    packUnit: text(),
    costCategory: text(),
    purchaseLineId: text().references(() => purchaseLines.id, { onDelete: "set null" }),
    costId: text().references(() => costs.id, { onDelete: "set null" }),
  },
  (t) => [index().on(t.invoiceId), index().on(t.orgId)],
);

/** What the farm decided for a line, per seller and line text (`lineKey`), suggested for that seller's next invoices. */
export const ksefMappings = pgTable(
  "ksef_mappings",
  {
    orgId: orgId(),
    /** The seller's NIP; "" when the invoice had none. */
    sellerNip: text().notNull(),
    lineKey: text().notNull(),
    action: text().notNull(),
    productId: text().references(() => products.id, { onDelete: "cascade" }),
    packSize: doublePrecision(),
    packUnit: text(),
    costCategory: text(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.sellerNip, t.lineKey] })],
);

/**
 * Sentinel-2 images of a field, kept so that each is read from the satellite archive once. A row is made when a date is
 * checked for cloud over the field (`clearPct`); its index maps (`layers`) are added the first time someone opens that date.
 * Rows belong to one outline (`shapeKey`); when the outline changes they are stale and are deleted on the next visit.
 */
export const satelliteImages = pgTable(
  "satellite_images",
  {
    id: text().primaryKey(),
    orgId: orgId(),
    fieldId: text()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    /** Hash of the field's outline the row was made for. */
    shapeKey: text().notNull(),
    /** Earth Search item id. */
    sceneId: text().notNull(),
    /** YYYY-MM-DD. */
    date: text().notNull(),
    /** Percent of the field's pixels seen clearly. */
    clearPct: integer().notNull(),
    /** Where the bands are and how to read them, as the catalogue said when the date was checked. */
    source: jsonb().$type<SatelliteSource>().notNull(),
    layers: jsonb().$type<{ ndvi: SatelliteLayerDto; ndmi: SatelliteLayerDto }>(),
    createdAt: createdAt(),
    computedAt: ts("computed_at"),
  },
  (t) => [uniqueIndex().on(t.fieldId, t.shapeKey, t.sceneId), index().on(t.orgId)],
);

export interface SatelliteSource {
  epsg: number;
  /** West and north edge of the image's 10 m grid, metres. */
  origin: [number, number];
  /** Digital number that means zero reflectance: 1000 for images processed since January 2022 unless the archive removed it, else 0. */
  offset: number;
  tileCloud: number;
  hrefs: { red: string; nir: string; nir08: string; swir16: string; scl: string };
}
