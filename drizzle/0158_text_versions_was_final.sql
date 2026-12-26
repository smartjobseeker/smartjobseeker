ALTER TABLE "letter_versions" ADD COLUMN "was_final" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "question_versions" ADD COLUMN "was_final" boolean DEFAULT false NOT NULL;