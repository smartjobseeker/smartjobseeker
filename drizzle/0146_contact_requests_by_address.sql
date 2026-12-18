ALTER TABLE "contacts" ALTER COLUMN "recipient_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "recipient_email" varchar(320);--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_requester_email_unique" ON "contacts" USING btree ("requester_id","recipient_email") WHERE recipient_id IS NULL;--> statement-breakpoint
CREATE INDEX "idx_contacts_recipient_email" ON "contacts" USING btree ("recipient_email") WHERE recipient_id IS NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_has_recipient" CHECK (recipient_id IS NOT NULL OR recipient_email IS NOT NULL);