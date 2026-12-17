CREATE TABLE "related_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"work_experience_id" integer,
	"work_experience_project_id" integer,
	"side_project_id" integer,
	"url" varchar(2048) NOT NULL,
	"note" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"date_created" timestamp with time zone DEFAULT now(),
	"date_updated" timestamp with time zone,
	CONSTRAINT "related_links_one_subject" CHECK (num_nonnulls("related_links"."work_experience_id", "related_links"."work_experience_project_id", "related_links"."side_project_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "related_links" ADD CONSTRAINT "related_links_profile_foreign" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "related_links" ADD CONSTRAINT "related_links_work_experience_foreign" FOREIGN KEY ("work_experience_id") REFERENCES "public"."work_experiences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "related_links" ADD CONSTRAINT "related_links_work_experience_project_foreign" FOREIGN KEY ("work_experience_project_id") REFERENCES "public"."work_experience_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "related_links" ADD CONSTRAINT "related_links_side_project_foreign" FOREIGN KEY ("side_project_id") REFERENCES "public"."side_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "related_links_profile_idx" ON "related_links" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "related_links_work_experience_idx" ON "related_links" USING btree ("work_experience_id");--> statement-breakpoint
CREATE INDEX "related_links_work_experience_project_idx" ON "related_links" USING btree ("work_experience_project_id");--> statement-breakpoint
CREATE INDEX "related_links_side_project_idx" ON "related_links" USING btree ("side_project_id");