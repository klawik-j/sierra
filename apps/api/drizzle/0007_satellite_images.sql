CREATE TABLE "satellite_images" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"shape_key" text NOT NULL,
	"scene_id" text NOT NULL,
	"date" text NOT NULL,
	"clear_pct" integer NOT NULL,
	"source" jsonb NOT NULL,
	"layers" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"computed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "satellite_images" ADD CONSTRAINT "satellite_images_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "satellite_images" ADD CONSTRAINT "satellite_images_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "satellite_images_field_id_shape_key_scene_id_index" ON "satellite_images" USING btree ("field_id","shape_key","scene_id");--> statement-breakpoint
CREATE INDEX "satellite_images_org_id_index" ON "satellite_images" USING btree ("org_id");