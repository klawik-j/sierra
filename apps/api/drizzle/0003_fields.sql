CREATE TABLE "field_parcels" (
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"parcel_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_parcels_field_id_parcel_id_pk" PRIMARY KEY("field_id","parcel_id")
);
--> statement-breakpoint
CREATE TABLE "fields" (
	"asset_id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"boundary" jsonb,
	"boundary_source" text DEFAULT 'parcels' NOT NULL,
	"boundary_area_ha" double precision,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parcels" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"teryt" text NOT NULL,
	"number" text NOT NULL,
	"precinct" text,
	"commune" text,
	"county" text,
	"voivodeship" text,
	"geometry" jsonb NOT NULL,
	"area_ha" double precision NOT NULL,
	"area_source" text NOT NULL,
	"computed_area_ha" double precision NOT NULL,
	"soil_classes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "field_parcels" ADD CONSTRAINT "field_parcels_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_parcels" ADD CONSTRAINT "field_parcels_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_parcels" ADD CONSTRAINT "field_parcels_parcel_id_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."parcels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fields" ADD CONSTRAINT "fields_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fields" ADD CONSTRAINT "fields_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parcels" ADD CONSTRAINT "parcels_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_parcels_org_id_index" ON "field_parcels" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "field_parcels_parcel_id_index" ON "field_parcels" USING btree ("parcel_id");--> statement-breakpoint
CREATE INDEX "fields_org_id_index" ON "fields" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "parcels_org_id_teryt_index" ON "parcels" USING btree ("org_id","teryt");