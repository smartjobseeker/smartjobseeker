CREATE TABLE "profile_field_variant_templates" (
	"variant_id" integer NOT NULL,
	"template_id" integer NOT NULL,
	"date_created" timestamp with time zone,
	CONSTRAINT "profile_field_variant_templates_pkey" PRIMARY KEY("variant_id","template_id")
);
--> statement-breakpoint
ALTER TABLE "profile_field_variant_templates" ADD CONSTRAINT "profile_field_variant_templates_variant_foreign" FOREIGN KEY ("variant_id") REFERENCES "public"."profile_field_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_field_variant_templates" ADD CONSTRAINT "profile_field_variant_templates_template_foreign" FOREIGN KEY ("template_id") REFERENCES "public"."presentation_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_field_variant_templates_template_idx" ON "profile_field_variant_templates" USING btree ("template_id");