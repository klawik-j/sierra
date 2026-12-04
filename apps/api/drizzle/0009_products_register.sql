CREATE TABLE "register_products" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"registration_no" text NOT NULL,
	"registration_key" text NOT NULL,
	"kind" text NOT NULL,
	"holder" text,
	"substances" text,
	"authorised_until" text,
	"sale_until" text,
	"use_until" text,
	"withdrawn_on" text,
	"unit" text NOT NULL,
	"label_url" text,
	"search" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "register_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"data_date" text,
	"loaded_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"error" text,
	"products" integer DEFAULT 0 NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "register_uses" (
	"product_id" text NOT NULL,
	"position" integer NOT NULL,
	"crops" text NOT NULL,
	"pests" text,
	"dose" text,
	"max_dose" double precision,
	"dose_unit" text,
	"timing" text,
	"method" text,
	"grp" integer,
	"minor_use" boolean DEFAULT false NOT NULL,
	"combined" text,
	CONSTRAINT "register_uses_product_id_position_pk" PRIMARY KEY("product_id","position")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "register_id" text;--> statement-breakpoint
ALTER TABLE "register_uses" ADD CONSTRAINT "register_uses_product_id_register_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."register_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "register_products_registration_key_index" ON "register_products" USING btree ("registration_key");