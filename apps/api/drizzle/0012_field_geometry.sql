CREATE TABLE "field_exclusions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"geometry" jsonb NOT NULL,
	"line" jsonb,
	"width_m" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "field_season_areas" (
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"season" integer NOT NULL,
	"area_ha" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_season_areas_field_id_season_pk" PRIMARY KEY("field_id","season")
);
--> statement-breakpoint
ALTER TABLE "field_exclusions" ADD CONSTRAINT "field_exclusions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_exclusions" ADD CONSTRAINT "field_exclusions_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_season_areas" ADD CONSTRAINT "field_season_areas_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_season_areas" ADD CONSTRAINT "field_season_areas_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_exclusions_org_id_index" ON "field_exclusions" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "field_exclusions_field_id_index" ON "field_exclusions" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "field_season_areas_org_id_index" ON "field_season_areas" USING btree ("org_id");