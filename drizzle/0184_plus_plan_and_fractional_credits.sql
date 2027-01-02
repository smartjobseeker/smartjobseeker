ALTER TABLE "credit_balances" ALTER COLUMN "credits_used" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_balances" ALTER COLUMN "credits_carried" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_balances" ALTER COLUMN "credits_allowance" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_purchases" ALTER COLUMN "credits" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_purchases" ALTER COLUMN "credits_reversed" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_transactions" ALTER COLUMN "amount" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_transactions" ALTER COLUMN "balance_after" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "credit_wallets" ALTER COLUMN "balance" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "ai_chats" ALTER COLUMN "credits_charged" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "first_picks_at" timestamp (6) with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "reminded_for" timestamp (6) with time zone;--> statement-breakpoint
-- From here on data, not schema, for the reason 0010 gives.
-- One paid plan from now on, "plus", and the free one is called "free". No plan
-- was sold before this, so a downgrade that waits has nothing left to go to.
UPDATE "subscriptions" SET
	"plan" = CASE WHEN "plan" IN ('explorer', 'free') THEN 'free' ELSE 'plus' END,
	"kept_plan" = NULL,
	"kept_plan_until" = NULL,
	"held_downgrade_plan" = NULL,
	"held_downgrade_from" = NULL;--> statement-breakpoint
UPDATE "purchase_withdrawals" SET "plan" = 'plus';--> statement-breakpoint
-- An invitation that is still open names the plan it gives.
UPDATE "verifications"
SET "value" = regexp_replace("value", '"plan":"(seeker|hunter|contractor)"', '"plan":"plus"')
WHERE "identifier" LIKE 'invite:%';--> statement-breakpoint
-- A euro buys twice the credits it did, so those bought before count double.
UPDATE "credit_wallets" SET "balance" = "balance" * 2;--> statement-breakpoint
UPDATE "credit_purchases"
SET "credits" = "credits" * 2, "credits_reversed" = "credits_reversed" * 2;--> statement-breakpoint
-- The accounts that had their first batch of jobs.
UPDATE "users" SET "first_picks_at" = had."first"
FROM (
	SELECT p."user_id", min(ji."date_created") AS "first"
	FROM "job_importers" ji
	JOIN "profiles" p ON p."id" = ji."profile_id"
	WHERE ji."source" = 'corpus'
	GROUP BY p."user_id"
) had
WHERE had."user_id" = "users"."id";
