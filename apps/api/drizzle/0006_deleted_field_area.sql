ALTER TABLE "fields" ADD COLUMN "area_ha_at_deletion" double precision;--> statement-breakpoint
-- Fields deleted before this column existed: save the area the report would compute from what they kept
-- (the usable area if set, else the sum of their parcels' areas, else their outline's area), so later changes to
-- those parcels no longer move their past figures. A field that had no area stays null. Live fields are untouched.
INSERT INTO "fields" ("asset_id", "org_id", "area_ha_at_deletion")
SELECT a."id", a."org_id", COALESCE(
  NULLIF(CASE WHEN jsonb_typeof(a."details" -> 'usableAreaHa') = 'number' THEN (a."details" ->> 'usableAreaHa')::double precision END, 0),
  NULLIF((
    SELECT round(sum(p."area_ha")::numeric, 4)::double precision
    FROM "field_parcels" fp
    INNER JOIN "parcels" p ON p."id" = fp."parcel_id"
    WHERE fp."org_id" = a."org_id" AND fp."field_id" = a."id"
  ), 0),
  NULLIF(f."boundary_area_ha", 0)
)
FROM "assets" a
LEFT JOIN "fields" f ON f."asset_id" = a."id"
WHERE a."kind" = 'field' AND a."deleted_at" IS NOT NULL
ON CONFLICT ("asset_id") DO UPDATE SET "area_ha_at_deletion" = EXCLUDED."area_ha_at_deletion";
