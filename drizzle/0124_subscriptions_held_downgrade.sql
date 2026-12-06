ALTER TABLE "subscriptions" ADD COLUMN "held_downgrade_plan" varchar(50);--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "held_downgrade_from" varchar(50);