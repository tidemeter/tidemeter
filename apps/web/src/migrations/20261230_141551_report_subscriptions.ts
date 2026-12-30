import {
  type MigrateUpArgs,
  type MigrateDownArgs,
  sql,
} from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "report_subscriptions" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL,
    "website_id" integer NOT NULL,
    "weekly_at" timestamp(3) with time zone,
    "alerts_through" timestamp(3) with time zone,
    "goals" jsonb NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "report_subscriptions" ADD CONSTRAINT "report_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "report_subscriptions" ADD CONSTRAINT "report_subscriptions_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "report_subscriptions_user_idx" ON "report_subscriptions" USING btree ("user_id");
  CREATE INDEX "report_subscriptions_website_idx" ON "report_subscriptions" USING btree ("website_id");
  CREATE INDEX "report_subscriptions_weekly_at_idx" ON "report_subscriptions" USING btree ("weekly_at");
  CREATE INDEX "report_subscriptions_alerts_through_idx" ON "report_subscriptions" USING btree ("alerts_through");
  CREATE INDEX "report_subscriptions_updated_at_idx" ON "report_subscriptions" USING btree ("updated_at");
  CREATE INDEX "report_subscriptions_created_at_idx" ON "report_subscriptions" USING btree ("created_at");
  CREATE UNIQUE INDEX "user_website_idx" ON "report_subscriptions" USING btree ("user_id","website_id");`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "report_subscriptions" CASCADE;`);
}
