ALTER TABLE "feedback_replies" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user_feedback" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback_replies" ADD COLUMN "channel" varchar(20) DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback_replies" ADD COLUMN "from_address" varchar(320);--> statement-breakpoint
ALTER TABLE "feedback_replies" ADD COLUMN "email_status" varchar(20);--> statement-breakpoint
ALTER TABLE "feedback_replies" ADD COLUMN "email_error" text;--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "channel" varchar(20) DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "subject" varchar(500);--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "contact_email" varchar(320);--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "contact_name" varchar(255);--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "account_user_id" text;--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "reply_token" varchar(64);--> statement-breakpoint
ALTER TABLE "user_feedback" ADD COLUMN "last_message_at" timestamp (6) with time zone;--> statement-breakpoint
ALTER TABLE "user_feedback" ADD CONSTRAINT "user_feedback_account_user_id_fkey" FOREIGN KEY ("account_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "user_feedback_channel_idx" ON "user_feedback" USING btree ("channel");--> statement-breakpoint
CREATE INDEX "user_feedback_contact_email_idx" ON "user_feedback" USING btree (lower("contact_email"));--> statement-breakpoint
CREATE INDEX "user_feedback_account_user_idx" ON "user_feedback" USING btree ("account_user_id");--> statement-breakpoint
CREATE INDEX "user_feedback_last_message_idx" ON "user_feedback" USING btree ("last_message_at");--> statement-breakpoint
ALTER TABLE "user_feedback" ADD CONSTRAINT "user_feedback_reply_token_key" UNIQUE("reply_token");--> statement-breakpoint
-- The list orders by last activity: give the tickets already there theirs.
UPDATE "user_feedback" f SET "last_message_at" = GREATEST(
	COALESCE(f."date_created", f."date_updated"),
	(SELECT MAX(r."created_at") FROM "feedback_replies" r WHERE r."feedback_id" = f."id")
);
