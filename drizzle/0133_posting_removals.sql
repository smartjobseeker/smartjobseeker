CREATE TABLE "posting_removals" (
	"id" serial PRIMARY KEY NOT NULL,
	"date_created" timestamp (6) with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"emails" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"phones" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"last_applied_at" timestamp (6) with time zone,
	"last_changed" integer
);
