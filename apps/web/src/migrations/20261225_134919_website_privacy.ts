import {
  type MigrateUpArgs,
  type MigrateDownArgs,
  sql,
} from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "excluded_query_params" varchar;
    ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "url_masks" varchar;
    ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "allowed_event_properties" varchar;
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "websites" DROP COLUMN IF EXISTS "excluded_query_params";
    ALTER TABLE "websites" DROP COLUMN IF EXISTS "url_masks";
    ALTER TABLE "websites" DROP COLUMN IF EXISTS "allowed_event_properties";
  `);
}
