CREATE TYPE "public"."catalog_category" AS ENUM('engine', 'brakes', 'suspension', 'electrical', 'batteries', 'tyres', 'filters_fluids', 'body_glass', 'transmission', 'cooling', 'accessories', 'servicing', 'diagnostics', 'repairs', 'tyre_services', 'auto_electrical', 'bodywork_paint', 'car_wash', 'ac_service', 'inspection');--> statement-breakpoint
CREATE TYPE "public"."catalog_kind" AS ENUM('part', 'service');--> statement-breakpoint
CREATE TYPE "public"."charge_kind" AS ENUM('subscription', 'service_fee', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."fulfilment" AS ENUM('pickup', 'delivery');--> statement-breakpoint
CREATE TYPE "public"."job_type" AS ENUM('repair', 'jump_start', 'battery_replacement', 'puncture_repair', 'wheel_change', 'tow', 'fuel_delivery');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('placed', 'accepted', 'ready', 'out_for_delivery', 'completed', 'declined', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."part_condition" AS ENUM('new', 'used', 'refurbished');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('mobile_money', 'cash', 'bank_transfer');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'confirmed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."pricing_mode" AS ENUM('fixed', 'estimate');--> statement-breakpoint
CREATE TABLE "billing_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"kind" charge_kind NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'UGX' NOT NULL,
	"description" text NOT NULL,
	"request_id" uuid,
	"order_id" uuid,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'UGX' NOT NULL,
	"method" "payment_method" NOT NULL,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"reference" text NOT NULL,
	"phone" text,
	"note" text,
	"recorded_by" uuid,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"kind" "catalog_kind" NOT NULL,
	"category" "catalog_category" NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"brand" text,
	"condition" "part_condition",
	"price" integer NOT NULL,
	"currency" text DEFAULT 'UGX' NOT NULL,
	"stock" integer,
	"vehicle_fit" text,
	"duration_minutes" integer,
	"photo_key" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"status" "order_status" DEFAULT 'placed' NOT NULL,
	"fulfilment" "fulfilment" NOT NULL,
	"lines" jsonb NOT NULL,
	"subtotal" integer NOT NULL,
	"delivery_fee" integer DEFAULT 0 NOT NULL,
	"total" integer NOT NULL,
	"currency" text DEFAULT 'UGX' NOT NULL,
	"notes" text,
	"delivery_location" geography(Point,4326),
	"delivery_address" text,
	"vehicle" jsonb,
	"service_fee" integer,
	"reason" text,
	"accepted_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "rates" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "billing_renews_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "billing_overdue_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "request_offers" ADD COLUMN "quote" jsonb;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "job" "job_type" DEFAULT 'repair' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "pricing_mode" "pricing_mode" DEFAULT 'estimate' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "quote" jsonb;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "service_fee" integer;--> statement-breakpoint
ALTER TABLE "billing_charges" ADD CONSTRAINT "billing_charges_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_charges" ADD CONSTRAINT "billing_charges_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_charges" ADD CONSTRAINT "billing_charges_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_charges" ADD CONSTRAINT "billing_charges_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_recorded_by_staff_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_confirmed_by_staff_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_charges_provider_idx" ON "billing_charges" USING btree ("provider_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_charges_request_idx" ON "billing_charges" USING btree ("request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_charges_order_idx" ON "billing_charges" USING btree ("order_id") WHERE order_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_charges_period_idx" ON "billing_charges" USING btree ("provider_id","period_start") WHERE kind = 'subscription';--> statement-breakpoint
CREATE INDEX "billing_payments_provider_idx" ON "billing_payments" USING btree ("provider_id","created_at");--> statement-breakpoint
CREATE INDEX "billing_payments_status_idx" ON "billing_payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "catalog_items_provider_idx" ON "catalog_items" USING btree ("provider_id","created_at");--> statement-breakpoint
CREATE INDEX "catalog_items_kind_category_idx" ON "catalog_items" USING btree ("kind","category");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_provider_idx" ON "orders" USING btree ("provider_id","status","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status","created_at");--> statement-breakpoint
UPDATE "service_requests" SET "job" = 'tow', "pricing_mode" = 'fixed' WHERE "service" = 'tow';--> statement-breakpoint
UPDATE "service_requests" SET "job" = 'fuel_delivery', "pricing_mode" = 'fixed' WHERE "service" = 'fuel';--> statement-breakpoint
UPDATE "service_requests"
SET "estimate" = jsonb_build_object(
	'job', "job",
	'mode', "pricing_mode",
	'currency', "estimate"->>'currency',
	'low', ("estimate"->>'amount')::int,
	'high', ("estimate"->>'amount')::int,
	'sampleSize', 0,
	'lines', coalesce("estimate"->'breakdown', '[]'::jsonb)
)
WHERE "estimate" ? 'breakdown';
