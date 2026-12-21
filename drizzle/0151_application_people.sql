CREATE TABLE "application_people" (
	"id" serial PRIMARY KEY NOT NULL,
	"application_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"role" varchar(32),
	"sort" integer DEFAULT 0 NOT NULL,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"name" varchar(200) NOT NULL,
	"organisation" varchar(200),
	"job_title" varchar(200),
	"email" varchar(320),
	"phone" varchar(50),
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"date_updated" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "application_people" ADD CONSTRAINT "application_people_application_foreign" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_people" ADD CONSTRAINT "application_people_person_foreign" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_profile_foreign" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_people_application_person_key" ON "application_people" USING btree ("application_id","person_id");--> statement-breakpoint
CREATE INDEX "application_people_person_idx" ON "application_people" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "people_profile_idx" ON "people" USING btree ("profile_id");