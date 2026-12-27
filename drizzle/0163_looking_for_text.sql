-- IF NOT EXISTS: a checkout that ran this feature before the merge has the column already.
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "looking_for_text" text;
