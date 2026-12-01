CREATE TABLE "crops" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"season" integer NOT NULL,
	"crop" text NOT NULL,
	"name" text,
	"variety" text,
	"role" text DEFAULT 'main' NOT NULL,
	"area_ha" double precision,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"unit" text NOT NULL,
	"registration_no" text,
	"active_substance" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "treatment_machines" (
	"org_id" text NOT NULL,
	"treatment_id" text NOT NULL,
	"asset_id" text NOT NULL,
	CONSTRAINT "treatment_machines_treatment_id_asset_id_pk" PRIMARY KEY("treatment_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "treatment_products" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"treatment_id" text NOT NULL,
	"product_id" text NOT NULL,
	"dose" double precision NOT NULL,
	"quantity" double precision NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treatments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"crop_id" text,
	"season" integer NOT NULL,
	"kind" text NOT NULL,
	"date" text NOT NULL,
	"start_time" text,
	"area_ha" double precision NOT NULL,
	"ticket_id" text,
	"performed_by" text,
	"reason" text,
	"bbch" integer,
	"water_l_per_ha" double precision,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yields" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"field_id" text NOT NULL,
	"crop_id" text,
	"season" integer NOT NULL,
	"date" text,
	"area_ha" double precision NOT NULL,
	"quantity" double precision NOT NULL,
	"unit" text NOT NULL,
	"output" text DEFAULT 'main' NOT NULL,
	"moisture_pct" double precision,
	"ticket_id" text,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "crops" ADD CONSTRAINT "crops_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crops" ADD CONSTRAINT "crops_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_machines" ADD CONSTRAINT "treatment_machines_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_machines" ADD CONSTRAINT "treatment_machines_treatment_id_treatments_id_fk" FOREIGN KEY ("treatment_id") REFERENCES "public"."treatments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_machines" ADD CONSTRAINT "treatment_machines_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_products" ADD CONSTRAINT "treatment_products_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_products" ADD CONSTRAINT "treatment_products_treatment_id_treatments_id_fk" FOREIGN KEY ("treatment_id") REFERENCES "public"."treatments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_products" ADD CONSTRAINT "treatment_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_crop_id_crops_id_fk" FOREIGN KEY ("crop_id") REFERENCES "public"."crops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_performed_by_users_id_fk" FOREIGN KEY ("performed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yields" ADD CONSTRAINT "yields_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yields" ADD CONSTRAINT "yields_field_id_assets_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yields" ADD CONSTRAINT "yields_crop_id_crops_id_fk" FOREIGN KEY ("crop_id") REFERENCES "public"."crops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yields" ADD CONSTRAINT "yields_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yields" ADD CONSTRAINT "yields_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crops_org_id_season_index" ON "crops" USING btree ("org_id","season");--> statement-breakpoint
CREATE INDEX "crops_field_id_index" ON "crops" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "products_org_id_index" ON "products" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "treatment_machines_asset_id_index" ON "treatment_machines" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "treatment_products_treatment_id_index" ON "treatment_products" USING btree ("treatment_id");--> statement-breakpoint
CREATE INDEX "treatment_products_product_id_index" ON "treatment_products" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "treatments_org_id_season_index" ON "treatments" USING btree ("org_id","season");--> statement-breakpoint
CREATE INDEX "treatments_field_id_index" ON "treatments" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "treatments_ticket_id_index" ON "treatments" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "treatments_crop_id_index" ON "treatments" USING btree ("crop_id");--> statement-breakpoint
CREATE INDEX "yields_org_id_season_index" ON "yields" USING btree ("org_id","season");--> statement-breakpoint
CREATE INDEX "yields_field_id_index" ON "yields" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "yields_crop_id_index" ON "yields" USING btree ("crop_id");