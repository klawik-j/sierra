import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { AreaGeometry, FieldBoundarySource, FieldDetailDto, FieldDto, ParcelAreaSource, ParcelDataDto, ParcelDto, RecordParcelDto } from "@sierra/shared";
import { db, type DB, type Tx } from "../../db/client.js";
import { assets, fieldParcels, fields, parcels } from "../../db/schema.js";
import { areaHa, mergeGeometries } from "./geo.js";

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

function toFieldDto(assetId: string, usableAreaHa: number | null, land: LandRow | undefined, onField: { areaHa: number; areaSource: string; soilClasses: string[] }[]): FieldDto {
  const parcelsAreaHa = onField.length ? round4(onField.reduce((sum, p) => sum + p.areaHa, 0)) : null;
  const boundaryAreaHa = land?.boundaryAreaHa ?? null;
  // The area costs and yields are divided by: what the farmer says is cropped, else what the register says, else what we measured.
  const basis = usableAreaHa ? "usable" : parcelsAreaHa ? "parcels" : boundaryAreaHa ? "boundary" : null;
  return {
    assetId,
    boundary: land?.boundary ?? null,
    boundarySource: (land?.boundarySource ?? "parcels") as FieldBoundarySource,
    boundaryAreaHa,
    parcelCount: onField.length,
    parcelsAreaHa,
    parcelsAreaOfficial: onField.length > 0 && onField.every((p) => p.areaSource === "registry"),
    areaHa: basis === "usable" ? usableAreaHa : basis === "parcels" ? parcelsAreaHa : basis === "boundary" ? boundaryAreaHa : null,
    areaBasis: basis,
    soilClasses: [...new Set(onField.flatMap((p) => p.soilClasses))],
  };
}

/** Field rows with their parcels' areas: the given ids (or all), live ones only unless `withDeleted`. */
async function loadFields(conn: Conn, orgId: string, { ids, withDeleted = false }: { ids?: string[]; withDeleted?: boolean }) {
  if (ids && !ids.length) return [];
  const [rows, links] = await Promise.all([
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
      .select({ fieldId: fieldParcels.fieldId, areaHa: parcels.areaHa, areaSource: parcels.areaSource, soilClasses: parcels.soilClasses })
      .from(fieldParcels)
      .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
      .where(and(eq(fieldParcels.orgId, orgId), ids ? inArray(fieldParcels.fieldId, ids) : undefined))
      .orderBy(asc(parcels.teryt)),
  ]);
  return rows.map((r) => ({
    row: r,
    dto: toFieldDto(
      r.id,
      r.details.usableAreaHa ?? null,
      r.boundarySource ? { boundary: r.boundary, boundarySource: r.boundarySource, boundaryAreaHa: r.boundaryAreaHa } : undefined,
      links.filter((l) => l.fieldId === r.id),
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

/**
 * The area to calculate with of these fields, deleted ones included, and which are deleted. A live field's is its
 * area now; a deleted field's is the one saved when it was deleted, else (deleted before it was saved, with no area
 * then) what its kept usable area, parcels and outline give.
 */
export async function fieldAreas(orgId: string, ids: string[]): Promise<Map<string, { areaHa: number | null; deleted: boolean }>> {
  const list = await loadFields(db, orgId, { ids, withDeleted: true });
  return new Map(list.map(({ row, dto }) => [row.id, row.deletedAt ? { areaHa: row.areaHaAtDeletion ?? dto.areaHa, deleted: true } : { areaHa: dto.areaHa, deleted: false }]));
}

/** One field with its parcels. The caller has checked that `assetId` is a live field of the farm. */
export async function fieldDetailDto(orgId: string, assetId: string): Promise<FieldDetailDto> {
  const [[summary], rows] = await Promise.all([
    fieldDtos(orgId, assetId),
    db
      .select({ parcel: parcels })
      .from(fieldParcels)
      .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
      .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, assetId)))
      .orderBy(asc(parcels.teryt)),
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
 * Fields as the records show them, deleted ones included: name, type, notes, usable area, land data (a deleted field's
 * area is the one it had when it was deleted) and the parcels it lies on, which a deleted field keeps.
 */
export async function recordFields(orgId: string, ids: string[]) {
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
        land: row.deletedAt ? { ...dto, areaHa: row.areaHaAtDeletion ?? dto.areaHa } : dto,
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
