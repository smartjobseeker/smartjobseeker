CREATE TABLE "service_notice_deliveries" (
	"notice_key" varchar(100) NOT NULL,
	"user_id" text NOT NULL,
	"claimed_at" timestamp (6) with time zone,
	"mailed_at" timestamp (6) with time zone,
	"notified_at" timestamp (6) with time zone,
	"error" text,
	CONSTRAINT "service_notice_deliveries_pkey" PRIMARY KEY("notice_key","user_id")
);
--> statement-breakpoint
CREATE TABLE "service_notices" (
	"key" varchar(100) PRIMARY KEY NOT NULL,
	"subject" varchar(200) NOT NULL,
	"text" text NOT NULL,
	"app_title" varchar(200) NOT NULL,
	"app_message" text NOT NULL,
	"date_updated" timestamp (6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"approved_at" timestamp (6) with time zone,
	"approved_by" text,
	"live_at" timestamp (6) with time zone,
	"live_by" text
);
--> statement-breakpoint
ALTER TABLE "service_notice_deliveries" ADD CONSTRAINT "service_notice_deliveries_notice_fkey" FOREIGN KEY ("notice_key") REFERENCES "public"."service_notices"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_notice_deliveries" ADD CONSTRAINT "service_notice_deliveries_user_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_service_notice_deliveries_user" ON "service_notice_deliveries" USING btree ("user_id");