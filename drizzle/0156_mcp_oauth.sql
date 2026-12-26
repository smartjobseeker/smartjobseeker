CREATE TABLE "mcp_oauth_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"user_id" text NOT NULL,
	"profile_id" integer NOT NULL,
	"scope" varchar(16) NOT NULL,
	"read_scope" varchar(16) NOT NULL,
	"name" varchar(255) NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"mcp_key_id" integer,
	"date_created" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"mcp_key_id" integer NOT NULL,
	"client_id" text NOT NULL,
	"access_hash" varchar(64) NOT NULL,
	"access_expires_at" timestamp with time zone NOT NULL,
	"refresh_hash" varchar(64) NOT NULL,
	"refresh_expires_at" timestamp with time zone NOT NULL,
	"refresh_used_at" timestamp with time zone,
	"date_created" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_keys" ALTER COLUMN "key_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_keys" ADD COLUMN "oauth_redirect_host" varchar(255);--> statement-breakpoint
ALTER TABLE "mcp_oauth_codes" ADD CONSTRAINT "mcp_oauth_codes_user_foreign" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_codes" ADD CONSTRAINT "mcp_oauth_codes_profile_foreign" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_codes" ADD CONSTRAINT "mcp_oauth_codes_key_foreign" FOREIGN KEY ("mcp_key_id") REFERENCES "public"."mcp_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_tokens" ADD CONSTRAINT "mcp_oauth_tokens_key_foreign" FOREIGN KEY ("mcp_key_id") REFERENCES "public"."mcp_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_codes_code_hash_key" ON "mcp_oauth_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_user_idx" ON "mcp_oauth_codes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_profile_idx" ON "mcp_oauth_codes" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_key_idx" ON "mcp_oauth_codes" USING btree ("mcp_key_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_expires_idx" ON "mcp_oauth_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_tokens_access_hash_key" ON "mcp_oauth_tokens" USING btree ("access_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_tokens_refresh_hash_key" ON "mcp_oauth_tokens" USING btree ("refresh_hash");--> statement-breakpoint
CREATE INDEX "mcp_oauth_tokens_key_idx" ON "mcp_oauth_tokens" USING btree ("mcp_key_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_tokens_expires_idx" ON "mcp_oauth_tokens" USING btree ("refresh_expires_at");