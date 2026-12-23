CREATE TABLE "text_drafts" (
	"id" serial PRIMARY KEY NOT NULL,
	"letter_id" integer,
	"question_id" integer,
	"story_id" integer,
	"cheat_sheet_id" integer,
	"post_id" integer,
	"content" text NOT NULL,
	"base_version_id" integer,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"date_updated" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "text_drafts_one_text" CHECK (num_nonnulls("text_drafts"."letter_id", "text_drafts"."question_id", "text_drafts"."story_id", "text_drafts"."cheat_sheet_id", "text_drafts"."post_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "text_drafts" ADD CONSTRAINT "text_drafts_letter_foreign" FOREIGN KEY ("letter_id") REFERENCES "public"."application_letters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_drafts" ADD CONSTRAINT "text_drafts_question_foreign" FOREIGN KEY ("question_id") REFERENCES "public"."application_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_drafts" ADD CONSTRAINT "text_drafts_story_foreign" FOREIGN KEY ("story_id") REFERENCES "public"."project_stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_drafts" ADD CONSTRAINT "text_drafts_cheat_sheet_foreign" FOREIGN KEY ("cheat_sheet_id") REFERENCES "public"."cheat_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_drafts" ADD CONSTRAINT "text_drafts_post_foreign" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "text_drafts_letter_unique" ON "text_drafts" USING btree ("letter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_drafts_question_unique" ON "text_drafts" USING btree ("question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_drafts_story_unique" ON "text_drafts" USING btree ("story_id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_drafts_cheat_sheet_unique" ON "text_drafts" USING btree ("cheat_sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_drafts_post_unique" ON "text_drafts" USING btree ("post_id");