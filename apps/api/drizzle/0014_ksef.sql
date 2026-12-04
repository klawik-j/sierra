CREATE TABLE "ksef_connections" (
	"org_id" text PRIMARY KEY NOT NULL,
	"nip" text NOT NULL,
	"environment" text DEFAULT 'prod' NOT NULL,
	"token_cipher" text NOT NULL,
	"token_nonce" text NOT NULL,
	"token_key_id" text NOT NULL,
	"token_ref" text NOT NULL,
	"token_valid_to" timestamp with time zone,
	"sync_from" text NOT NULL,
	"hwm" timestamp with time zone,
	"state" text DEFAULT 'ok' NOT NULL,
	"error" text,
	"error_detail" text,
	"last_sync_at" timestamp with time zone,
	"last_sync_count" integer,
	"connected_by" text,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ksef_invoice_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"position" integer NOT NULL,
	"description" text NOT NULL,
	"code" text,
	"unit" text,
	"quantity" double precision,
	"unit_price" double precision,
	"net_amount" bigint NOT NULL,
	"gross_amount" bigint NOT NULL,
	"vat_rate" text,
	"before" boolean DEFAULT false NOT NULL,
	"action" text,
	"product_id" text,
	"pack_size" double precision,
	"pack_unit" text,
	"cost_category" text,
	"purchase_line_id" text,
	"cost_id" text
);
--> statement-breakpoint
CREATE TABLE "ksef_invoices" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"ksef_number" text NOT NULL,
	"environment" text NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"issue_date" text NOT NULL,
	"delivery_date" text,
	"seller_nip" text,
	"seller_name" text,
	"buyer_nip" text,
	"buyer_name" text,
	"currency" text DEFAULT 'PLN' NOT NULL,
	"net_amount" bigint NOT NULL,
	"vat_amount" bigint NOT NULL,
	"gross_amount" bigint NOT NULL,
	"corrects" text,
	"correction_reason" text,
	"read_error" text,
	"permanent_storage_at" timestamp with time zone,
	"xml" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"purchase_id" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ksef_mappings" (
	"org_id" text NOT NULL,
	"seller_nip" text NOT NULL,
	"line_key" text NOT NULL,
	"action" text NOT NULL,
	"product_id" text,
	"pack_size" double precision,
	"pack_unit" text,
	"cost_category" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ksef_mappings_org_id_seller_nip_line_key_pk" PRIMARY KEY("org_id","seller_nip","line_key")
);
--> statement-breakpoint
ALTER TABLE "ksef_connections" ADD CONSTRAINT "ksef_connections_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_connections" ADD CONSTRAINT "ksef_connections_connected_by_users_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoice_lines" ADD CONSTRAINT "ksef_invoice_lines_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoice_lines" ADD CONSTRAINT "ksef_invoice_lines_invoice_id_ksef_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."ksef_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoice_lines" ADD CONSTRAINT "ksef_invoice_lines_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoice_lines" ADD CONSTRAINT "ksef_invoice_lines_purchase_line_id_purchase_lines_id_fk" FOREIGN KEY ("purchase_line_id") REFERENCES "public"."purchase_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoice_lines" ADD CONSTRAINT "ksef_invoice_lines_cost_id_costs_id_fk" FOREIGN KEY ("cost_id") REFERENCES "public"."costs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoices" ADD CONSTRAINT "ksef_invoices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoices" ADD CONSTRAINT "ksef_invoices_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_invoices" ADD CONSTRAINT "ksef_invoices_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_mappings" ADD CONSTRAINT "ksef_mappings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ksef_mappings" ADD CONSTRAINT "ksef_mappings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ksef_invoice_lines_invoice_id_index" ON "ksef_invoice_lines" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "ksef_invoice_lines_org_id_index" ON "ksef_invoice_lines" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ksef_invoices_org_id_ksef_number_index" ON "ksef_invoices" USING btree ("org_id","ksef_number");--> statement-breakpoint
CREATE INDEX "ksef_invoices_org_id_status_index" ON "ksef_invoices" USING btree ("org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_org_id_source_source_ref_index" ON "purchases" USING btree ("org_id","source","source_ref");