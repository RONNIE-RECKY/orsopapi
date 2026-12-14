CREATE TYPE "public"."mobile_payment_purpose" AS ENUM('service_fee', 'job', 'order', 'partner_billing');--> statement-breakpoint
CREATE TYPE "public"."mobile_payment_status" AS ENUM('pending', 'successful', 'failed', 'refund_due', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."settlement_method" AS ENUM('mobile_money', 'cash');--> statement-breakpoint
ALTER TYPE "public"."charge_kind" ADD VALUE 'collection';--> statement-breakpoint
ALTER TYPE "public"."charge_kind" ADD VALUE 'payout';--> statement-breakpoint
ALTER TYPE "public"."issue_type" ADD VALUE 'electrical' BEFORE 'overheating';--> statement-breakpoint
ALTER TYPE "public"."order_status" ADD VALUE 'awaiting_payment' BEFORE 'placed';--> statement-breakpoint
ALTER TYPE "public"."provider_type" ADD VALUE 'car_wash';--> statement-breakpoint
CREATE TABLE "mobile_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "mobile_payment_purpose" NOT NULL,
	"request_id" uuid,
	"order_id" uuid,
	"provider_id" uuid,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'UGX' NOT NULL,
	"phone" text NOT NULL,
	"status" "mobile_payment_status" DEFAULT 'pending' NOT NULL,
	"gateway" text NOT NULL,
	"external_ref" text,
	"failure_reason" text,
	"refund_reference" text,
	"refunded_by" uuid,
	"refunded_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_payments_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
DROP INDEX "billing_charges_request_idx";--> statement-breakpoint
DROP INDEX "billing_charges_order_idx";--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "fitting_price" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_method" "settlement_method" DEFAULT 'cash' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "fuel_out_of_stock" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "target_provider_id" uuid;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "customer_fee" integer;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "amount_due" integer;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "billed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "payment_method" "settlement_method";--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mobile_payments" ADD CONSTRAINT "mobile_payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_payments" ADD CONSTRAINT "mobile_payments_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_payments" ADD CONSTRAINT "mobile_payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_payments" ADD CONSTRAINT "mobile_payments_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_payments" ADD CONSTRAINT "mobile_payments_refunded_by_staff_id_fk" FOREIGN KEY ("refunded_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mobile_payments_status_idx" ON "mobile_payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "mobile_payments_user_idx" ON "mobile_payments" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_payments_request_purpose_idx" ON "mobile_payments" USING btree ("request_id","purpose") WHERE request_id is not null and status in ('pending', 'successful');--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_payments_order_idx" ON "mobile_payments" USING btree ("order_id") WHERE order_id is not null and status in ('pending', 'successful');--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_target_provider_id_providers_id_fk" FOREIGN KEY ("target_provider_id") REFERENCES "public"."providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_charges_request_kind_idx" ON "billing_charges" USING btree ("request_id","provider_id","kind") WHERE request_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_charges_order_kind_idx" ON "billing_charges" USING btree ("order_id","kind") WHERE order_id is not null;