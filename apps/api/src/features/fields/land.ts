import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { excludedAreaHa, fieldAreaIn, type AreaGeometry, type ExclusionKind, type FieldBoundarySource, type FieldDetailDto, type FieldDto, type FieldExclusionDto, type ParcelAreaSource, type ParcelDataDto, type ParcelDto, type RecordParcelDto } from "@sierra/shared";
import { db, type DB, type Tx } from "../../db/client.js";
import { assets, fieldExclusions, fieldParcels, fields, parcels } from "../../db/schema.js";
import { areaHa, mergeGeometries } from "./geo.js";
import { freezePastAreas, pastAreasOf } from "./history.js";

type Conn = DB | Tx;

/** Sums of hectares without floating-point dust (registers give four decimals). */
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/**
 * Rebuilds the field's outline from its parcels. An outline the user drew themselves (`manual`) is theirs and is left alone.
 */
export async function rebuildBoundary(conn: Conn, orgId: string, fieldId: string) {
  const [current] = await conn
    .select({ source: fields.boundarySource })
    .from(fields)
    .where(and(eq(fields.assetId, fieldId), eq(fields.orgId, orgId)));
  if (current?.source === "manual") return;
  const rows = await conn
    .select({ geometry: parcels.geometry })
    .from(fieldParcels)
    .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
    .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, fieldId)))
    .orderBy(asc(parcels.teryt));
  const boundary = mergeGeometries(rows.map((r) => r.geometry));
  const values = { boundary, boundarySource: "parcels", boundaryAreaHa: boundary ? areaHa(boundary) : null, updatedAt: new Date() };
  await conn
    .insert(fields)
    .values({ assetId: fieldId, orgId, ...values })
    .onConflictDoUpdate({ target: fields.assetId, set: values });
}

/** Gives the field this outline; `manual` keeps it from being rebuilt from the parcels. */
export async function setBoundary(conn: Conn, orgId: string, fieldId: string, boundary: AreaGeometry, source: FieldBoundarySource) {
  const values = { boundary, boundarySource: source, boundaryAreaHa: areaHa(boundary), updatedAt: new Date() };
  await conn
    .insert(fields)
    .values({ assetId: fieldId, orgId, ...values })
    .onConflictDoUpdate({ target: fields.assetId, set: values });
}

/** Puts the field back on the merged outline of its parcels. */
export async function resetBoundary(conn: Conn, orgId: string, fieldId: string) {
  await conn
    .update(fields)
    .set({ boundarySource: "parcels", updatedAt: new Date() })
    .where(and(eq(fields.assetId, fieldId), eq(fields.orgId, orgId)));
  await rebuildBoundary(conn, orgId, fieldId);
}

/**
 * Saves the parcel in the farm (or refreshes it when it is already there) and puts it on the field.
 * Every live field lying on the parcel gets its outline rebuilt, since the parcel's boundary may have changed.
 */
export async function attachParcel(conn: Conn, orgId: string, fieldId: string, data: ParcelDataDto): Promise<string> {
  const values = {
    number: data.number,
    precinct: data.precinct,
    commune: data.commune,
    county: data.county,
    voivodeship: data.voivodeship,
    geometry: data.geometry,
    areaHa: data.areaHa,
    areaSource: data.areaSource,
    computedAreaHa: data.computedAreaHa,
    soilClasses: data.soilClasses,
    fetchedAt: new Date(),
  };
  const [row] = await conn
    .insert(parcels)
    .values({ id: randomUUID(), orgId, teryt: data.teryt, ...values })
    .onConflictDoUpdate({ target: [parcels.orgId, parcels.teryt], set: values })
    .returning({ id: parcels.id });
  await conn.insert(fieldParcels).values({ orgId, fieldId, parcelId: row.id }).onConflictDoNothing();
  // A deleted field keeps the outline it had when it was deleted.
  const linked = await conn
    .select({ fieldId: fieldParcels.fieldId })
    .from(fieldParcels)
    .innerJoin(assets, eq(assets.id, fieldParcels.fieldId))
    .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.parcelId, row.id), isNull(assets.deletedAt)));
  for (const l of linked) await rebuildBoundary(conn, orgId, l.fieldId);
  return row.id;
}

/** Saves the area past seasons of these fields keep, before their land changes (see `freezePastAreas`). */
export async function freezeFields(conn: Conn, orgId: string, fieldIds: string[]) {
  const now = new Map((await loadFields(conn, orgId, { ids: fieldIds, withDeleted: true })).map((f) => [f.row.id, areaIn(f.row, f.dto, undefined)]));
  await freezePastAreas(conn, orgId, fieldIds, async (id) => now.get(id) ?? null);
}

/** Live fields lying on a parcel of the farm with this identifier, whose outline and area a change of it moves. */
export async function fieldsOnParcel(conn: Conn, orgId: string, teryt: string) {
  const rows = await conn
    .select({ fieldId: fieldParcels.fieldId })
    .from(fieldParcels)
    .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
    .innerJoin(assets, eq(assets.id, fieldParcels.fieldId))
    .where(and(eq(fieldParcels.orgId, orgId), eq(parcels.teryt, teryt), isNull(assets.deletedAt)));
  return rows.map((r) => r.fieldId);
}

/**
 * Takes the parcel off the field; a parcel no field uses any more leaves the farm. The caller checks that it is on the field.
 * A deleted field still holds its parcels, so one of those stays saved, out of sight, for that field's history.
 */
export async function detachParcel(conn: Conn, orgId: string, fieldId: string, parcelId: string) {
  await conn.delete(fieldParcels).where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, fieldId), eq(fieldParcels.parcelId, parcelId)));
  const [stillUsed] = await conn
    .select({ fieldId: fieldParcels.fieldId })
    .from(fieldParcels)
    .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.parcelId, parcelId)))
    .limit(1);
  if (!stillUsed) await conn.delete(parcels).where(and(eq(parcels.orgId, orgId), eq(parcels.id, parcelId)));
  await rebuildBoundary(conn, orgId, fieldId);
}

interface LandRow {
  boundary: AreaGeometry | null;
  boundarySource: string;
  boundaryAreaHa: number | null;
}

interface FieldExtras {
  pastAreas: { season: number; areaHa: number }[];
  exclusions: AreaGeometry[];
}

function toFieldDto(assetId: string, usableAreaHa: number | null, land: LandRow | undefined, onField: { teryt: string; areaHa: number; areaSource: string; soilClasses: string[] }[], extras: FieldExtras): FieldDto {
  const parcelsAreaHa = onField.length ? round4(onField.reduce((sum, p) => sum + p.areaHa, 0)) : null;
  const boundaryAreaHa = land?.boundaryAreaHa ?? null;
  const drawn = land?.boundarySource === "manual" && !!boundaryAreaHa;
  // The area costs and yields are divided by: what the farmer says is cropped, else the outline they drew (the field's
  // real edge), else what the register says, else what we measured.
  const basis = usableAreaHa ? "usable" : drawn ? "boundary" : parcelsAreaHa ? "parcels" : boundaryAreaHa ? "boundary" : null;
  const areaHa = basis === "usable" ? usableAreaHa : basis === "parcels" ? parcelsAreaHa : basis === "boundary" ? boundaryAreaHa : null;
  const excluded = excludedAreaHa(land?.boundary ?? null, extras.exclusions);
  return {
    assetId,
    boundary: land?.boundary ?? null,
    boundarySource: (land?.boundarySource ?? "parcels") as FieldBoundarySource,
    boundaryAreaHa,
    parcelCount: onField.length,
    parcelsAreaHa,
    parcelsAreaOfficial: onField.length > 0 && onField.every((p) => p.areaSource === "registry"),
    areaHa,
    areaBasis: basis,
    soilClasses: [...new Set(onField.flatMap((p) => p.soilClasses))],
    parcelTeryts: onField.map((p) => p.teryt),
    pastAreas: extras.pastAreas,
    excludedAreaHa: excluded,
    treatableAreaHa: areaHa === null ? null : round4(Math.max(0, areaHa - excluded)),
    exclusionCount: extras.exclusions.length,
  };
}

/** Field rows with their parcels' areas: the given ids (or all), live ones only unless `withDeleted`. */
async function loadFields(conn: Conn, orgId: string, { ids, withDeleted = false }: { ids?: string[]; withDeleted?: boolean }) {
  if (ids && !ids.length) return [];
  const [rows, links, past, cut] = await Promise.all([
    conn
      .select({
        id: assets.id,
        name: assets.name,
        type: assets.type,
        notes: assets.notes,
        details: assets.details,
        deletedAt: assets.deletedAt,
        boundary: fields.boundary,
        boundarySource: fields.boundarySource,
        boundaryAreaHa: fields.boundaryAreaHa,
        areaHaAtDeletion: fields.areaHaAtDeletion,
      })
      .from(assets)
      .leftJoin(fields, eq(fields.assetId, assets.id))
      .where(and(eq(assets.orgId, orgId), eq(assets.kind, "field"), withDeleted ? undefined : isNull(assets.deletedAt), ids ? inArray(assets.id, ids) : undefined))
      .orderBy(asc(assets.name)),
    conn
      .select({ fieldId: fieldParcels.fieldId, teryt: parcels.teryt, areaHa: parcels.areaHa, areaSource: parcels.areaSource, soilClasses: parcels.soilClasses })
      .from(fieldParcels)
      .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
      .where(and(eq(fieldParcels.orgId, orgId), ids ? inArray(fieldParcels.fieldId, ids) : undefined))
      .orderBy(asc(parcels.teryt)),
    pastAreasOf(conn, orgId, ids),
    conn
      .select({ fieldId: fieldExclusions.fieldId, geometry: fieldExclusions.geometry })
      .from(fieldExclusions)
      .where(and(eq(fieldExclusions.orgId, orgId), ids ? inArray(fieldExclusions.fieldId, ids) : undefined))
      .orderBy(asc(fieldExclusions.createdAt)),
  ]);
  return rows.map((r) => ({
    row: r,
    dto: toFieldDto(
      r.id,
      r.details.usableAreaHa ?? null,
      r.boundarySource ? { boundary: r.boundary, boundarySource: r.boundarySource, boundaryAreaHa: r.boundaryAreaHa } : undefined,
      links.filter((l) => l.fieldId === r.id),
      { pastAreas: past.get(r.id) ?? [], exclusions: cut.filter((c) => c.fieldId === r.id).map((c) => c.geometry) },
    ),
  }));
}

/** Land data of every field of the farm (or of one), for the list and the map. */
export async function fieldDtos(orgId: string, assetId?: string): Promise<FieldDto[]> {
  return (await loadFields(db, orgId, { ids: assetId ? [assetId] : undefined })).map((f) => f.dto);
}

/**
 * Saves the field's area to calculate with as it is now, for when it is deleted: its parcels may later be reused by
 * another field and refreshed from the register, which must not move this field's past figures.
 */
export async function saveAreaAtDeletion(conn: Conn, orgId: string, fieldId: string) {
  const [field] = await loadFields(conn, orgId, { ids: [fieldId] });
  if (!field) return;
  const values = { areaHaAtDeletion: field.dto.areaHa, updatedAt: new Date() };
  await conn
    .insert(fields)
    .values({ assetId: fieldId, orgId, ...values })
    .onConflictDoUpdate({ target: fields.assetId, set: values });
}

/** The area to calculate with of a field in a season: the one the season kept, else its area now or when it was deleted. */
function areaIn(row: { deletedAt: Date | null; areaHaAtDeletion: number | null }, dto: FieldDto, season: number | undefined) {
  const now = row.deletedAt ? (row.areaHaAtDeletion ?? dto.areaHa) : dto.areaHa;
  return season === undefined ? now : fieldAreaIn({ areaHa: now, pastAreas: dto.pastAreas }, season);
}

/**
 * The area to calculate with of these fields in a season, deleted ones included, and which are deleted. A past season
 * whose land changed since keeps the area it had then; otherwise a live field's is its area now, a deleted field's the
 * one saved when it was deleted, else (deleted before it was saved, with no area then) what its kept usable area,
 * parcels and outline give.
 */
export async function fieldAreas(orgId: string, ids: string[], season?: number): Promise<Map<string, { areaHa: number | null; deleted: boolean }>> {
  const list = await loadFields(db, orgId, { ids, withDeleted: true });
  return new Map(list.map(({ row, dto }) => [row.id, { areaHa: areaIn(row, dto, season), deleted: !!row.deletedAt }]));
}

/** One field with its parcels. The caller has checked that `assetId` is a live field of the farm. */
export async function fieldDetailDto(orgId: string, assetId: string): Promise<FieldDetailDto> {
  const [[summary], rows, exclusions] = await Promise.all([
    fieldDtos(orgId, assetId),
    db
      .select({ parcel: parcels })
      .from(fieldParcels)
      .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
      .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, assetId)))
      .orderBy(asc(parcels.teryt)),
    db
      .select()
      .from(fieldExclusions)
      .where(and(eq(fieldExclusions.orgId, orgId), eq(fieldExclusions.fieldId, assetId)))
      .orderBy(asc(fieldExclusions.createdAt)),
  ]);
  const ids = rows.map((r) => r.parcel.id);
  const shared = ids.length
    ? await db
        .select({ parcelId: fieldParcels.parcelId, fieldId: fieldParcels.fieldId })
        .from(fieldParcels)
        .innerJoin(assets, eq(assets.id, fieldParcels.fieldId))
        .where(and(eq(fieldParcels.orgId, orgId), inArray(fieldParcels.parcelId, ids), ne(fieldParcels.fieldId, assetId), isNull(assets.deletedAt)))
    : [];
  return {
    ...summary,
    exclusions: exclusions.map(
      (e): FieldExclusionDto => ({
        id: e.id,
        name: e.name,
        kind: e.kind as ExclusionKind,
        geometry: e.geometry,
        line: e.line ?? null,
        widthM: e.widthM ?? null,
        areaHa: excludedAreaHa(summary!.boundary, [e.geometry]),
      }),
    ),
    parcels: rows.map(
      ({ parcel: p }): ParcelDto => ({
        id: p.id,
        teryt: p.teryt,
        number: p.number,
        precinct: p.precinct,
        commune: p.commune,
        county: p.county,
        voivodeship: p.voivodeship,
        geometry: p.geometry,
        areaHa: p.areaHa,
        areaSource: p.areaSource as ParcelAreaSource,
        computedAreaHa: p.computedAreaHa,
        soilClasses: p.soilClasses,
        fetchedAt: p.fetchedAt.toISOString(),
        otherFieldIds: shared.filter((s) => s.parcelId === p.id).map((s) => s.fieldId),
      }),
    ),
  };
}

/**
 * Fields as the records show them, deleted ones included: name, type, notes, usable area, land data (in `season`, the
 * area the season kept; a deleted field's is the one it had when it was deleted) and the parcels it lies on, which a
 * deleted field keeps.
 */
export async function recordFields(orgId: string, ids: string[], season?: number) {
  const [list, links] = await Promise.all([
    loadFields(db, orgId, { ids, withDeleted: true }),
    ids.length
      ? db
          .select({ fieldId: fieldParcels.fieldId, parcel: parcels })
          .from(fieldParcels)
          .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
          .where(and(eq(fieldParcels.orgId, orgId), inArray(fieldParcels.fieldId, ids)))
          .orderBy(asc(parcels.teryt))
      : [],
  ]);
  return new Map(
    list.map(({ row, dto }) => [
      row.id,
      {
        name: row.name,
        type: row.type,
        notes: row.notes,
        usableAreaHa: row.details.usableAreaHa ?? null,
        deleted: !!row.deletedAt,
        land: { ...dto, areaHa: areaIn(row, dto, season) },
        parcels: links
          .filter((l) => l.fieldId === row.id)
          .map(({ parcel: p }): RecordParcelDto => ({
            teryt: p.teryt,
            number: p.number,
            precinct: p.precinct,
            commune: p.commune,
            county: p.county,
            voivodeship: p.voivodeship,
            areaHa: p.areaHa,
            areaSource: p.areaSource as ParcelAreaSource,
            soilClasses: p.soilClasses,
          })),
      },
    ]),
  );
}
