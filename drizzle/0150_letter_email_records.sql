ALTER TABLE "application_letters" ADD COLUMN "reply_to_record_id" integer;--> statement-breakpoint
ALTER TABLE "application_letters" ADD COLUMN "sent_record_id" integer;--> statement-breakpoint
ALTER TABLE "application_letters" ADD CONSTRAINT "application_letters_reply_to_record_foreign" FOREIGN KEY ("reply_to_record_id") REFERENCES "public"."application_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_letters" ADD CONSTRAINT "application_letters_sent_record_foreign" FOREIGN KEY ("sent_record_id") REFERENCES "public"."application_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_letters_reply_to_record_idx" ON "application_letters" USING btree ("reply_to_record_id");--> statement-breakpoint
CREATE INDEX "application_letters_sent_record_idx" ON "application_letters" USING btree ("sent_record_id");