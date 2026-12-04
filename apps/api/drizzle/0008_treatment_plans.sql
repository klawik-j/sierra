ALTER TABLE "treatments" ADD COLUMN "status" text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE "treatments" ADD COLUMN "group_id" text;--> statement-breakpoint
CREATE INDEX "treatments_org_id_group_id_index" ON "treatments" USING btree ("org_id","group_id");