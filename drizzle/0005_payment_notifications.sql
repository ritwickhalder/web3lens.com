CREATE TABLE "payment_notifications" (
	"paddle_id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"customer_id" text,
	"plan" text NOT NULL,
	"amount" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "payment_notifications_status_ck" CHECK ("payment_notifications"."status" in ('pending','sent','failed','skipped'))
);
--> statement-breakpoint
CREATE INDEX "payment_notifications_created_idx" ON "payment_notifications" USING btree ("created_at");