CREATE TABLE "post_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"reason" text NOT NULL,
	"reporter_email" varchar(255),
	"date_created" timestamp with time zone DEFAULT now(),
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"resolution" varchar(20)
);
--> statement-breakpoint
CREATE TABLE "post_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"date_created" timestamp (6) with time zone DEFAULT now(),
	"post" integer NOT NULL,
	"content" text,
	"source" varchar(255) NOT NULL,
	"ai_chat" integer,
	"ai_feedback" text,
	"user_request" text
);
--> statement-breakpoint
CREATE TABLE "posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"slug" varchar(255) NOT NULL,
	"title" varchar(255) NOT NULL,
	"summary" text,
	"content" text,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"takedown_reason" text,
	"takedown_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"date_created" timestamp with time zone DEFAULT now(),
	"date_updated" timestamp with time zone DEFAULT now(),
	"cover_id" uuid,
	"canonical_url" text,
	"indexable" boolean DEFAULT false NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"language" varchar(10),
	"work_experience_id" integer,
	"work_experience_project_id" integer,
	"side_project_id" integer,
	"story_id" integer,
	"ai_chat_id" integer,
	"ai_chat_response" text
);
--> statement-breakpoint
ALTER TABLE "post_reports" ADD CONSTRAINT "post_reports_post_foreign" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_reports" ADD CONSTRAINT "post_reports_resolved_by_foreign" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_versions" ADD CONSTRAINT "post_versions_ai_chat_foreign" FOREIGN KEY ("ai_chat") REFERENCES "public"."ai_chats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_versions" ADD CONSTRAINT "post_versions_post_foreign" FOREIGN KEY ("post") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_cover_id_media_renditions_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."media_renditions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_profile_foreign" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_ai_chat_foreign" FOREIGN KEY ("ai_chat_id") REFERENCES "public"."ai_chats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_work_experience_foreign" FOREIGN KEY ("work_experience_id") REFERENCES "public"."work_experiences"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_work_experience_project_foreign" FOREIGN KEY ("work_experience_project_id") REFERENCES "public"."work_experience_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_side_project_foreign" FOREIGN KEY ("side_project_id") REFERENCES "public"."side_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_story_foreign" FOREIGN KEY ("story_id") REFERENCES "public"."project_stories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_reports_post_idx" ON "post_reports" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "post_reports_open_idx" ON "post_reports" USING btree ("resolved_at");--> statement-breakpoint
CREATE INDEX "post_versions_ai_chat_idx" ON "post_versions" USING btree ("ai_chat");--> statement-breakpoint
CREATE INDEX "post_versions_post_idx" ON "post_versions" USING btree ("post");--> statement-breakpoint
CREATE UNIQUE INDEX "posts_profile_slug_unique" ON "posts" USING btree ("profile_id","slug");--> statement-breakpoint
CREATE INDEX "posts_status_idx" ON "posts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "posts_cover_idx" ON "posts" USING btree ("cover_id");--> statement-breakpoint
CREATE INDEX "posts_ai_chat_id_idx" ON "posts" USING btree ("ai_chat_id");--> statement-breakpoint
CREATE INDEX "posts_work_experience_idx" ON "posts" USING btree ("work_experience_id");--> statement-breakpoint
CREATE INDEX "posts_work_experience_project_idx" ON "posts" USING btree ("work_experience_project_id");--> statement-breakpoint
CREATE INDEX "posts_side_project_idx" ON "posts" USING btree ("side_project_id");--> statement-breakpoint
CREATE INDEX "posts_story_idx" ON "posts" USING btree ("story_id");