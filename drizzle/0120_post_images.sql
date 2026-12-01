CREATE TABLE "post_images" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"rendition_id" uuid NOT NULL,
	"date_created" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_post_foreign" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_rendition_foreign" FOREIGN KEY ("rendition_id") REFERENCES "public"."media_renditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "post_images_post_rendition_unique" ON "post_images" USING btree ("post_id","rendition_id");--> statement-breakpoint
CREATE INDEX "post_images_rendition_idx" ON "post_images" USING btree ("rendition_id");