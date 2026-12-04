ALTER TABLE "crops" ADD COLUMN "planned_yield" double precision;--> statement-breakpoint
ALTER TABLE "crops" ADD COLUMN "planned_unit" text DEFAULT 't' NOT NULL;