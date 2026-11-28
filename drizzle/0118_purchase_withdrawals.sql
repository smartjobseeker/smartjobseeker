CREATE TABLE "purchase_withdrawals" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text,
	"deleted_account_ref" varchar(64),
	"stripe_subscription_id" varchar(255) NOT NULL,
	"plan" varchar(50) NOT NULL,
	"purchased_at" timestamp (6) with time zone NOT NULL,
	"name" varchar(255),
	"email" varchar(255),
	"submitted_at" timestamp (6) with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp (6) with time zone,
	"subscription_ended_at" timestamp (6) with time zone,
	"refund" jsonb,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"refunded_at" timestamp (6) with time zone,
	"reminded_at" timestamp (6) with time zone
);
--> statement-breakpoint
ALTER TABLE "purchase_withdrawals" ADD CONSTRAINT "purchase_withdrawals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "purchase_withdrawals_user_id_idx" ON "purchase_withdrawals" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_withdrawals_stripe_subscription_id_key" ON "purchase_withdrawals" USING btree ("stripe_subscription_id");