CREATE TABLE "lpis_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"season" integer NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"farm_number" text,
	"parcel_count" integer NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"imported_by" text,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lpis_parcels" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"season" integer NOT NULL,
	"designation" text NOT NULL,
	"field_id" text NOT NULL,
	"crop_name" text,
	"crop_code" text,
	"crop" text,
	"declared_area_ha" double precision,
	"geometry" jsonb,
	"area_ha" double precision,
	"payments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eco_schemes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lpis_imports" ADD CONSTRAINT "lpis_imports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lpis_imports" ADD CONSTRAINT "lpis_imports_imported_by_users_id_fk" FOREIGN KEY ("imported_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lpis_parcels" ADD CONSTRAINT "lpis_parcels_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lpis_parcels" ADD CONSTRAINT "lpis_parcels_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lpis_imports_org_id_season_index" ON "lpis_imports" USING btree ("org_id","season");--> statement-breakpoint
CREATE UNIQUE INDEX "lpis_parcels_org_id_season_designation_index" ON "lpis_parcels" USING btree ("org_id","season","designation");--> statement-breakpoint
CREATE INDEX "lpis_parcels_field_id_index" ON "lpis_parcels" USING btree ("field_id");