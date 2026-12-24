#!/usr/bin/env node
import postgres from "postgres";

const { ANALYTICS_DB_TYPE, ANALYTICS_DATABASE_URL, DATABASE_URL } = process.env;
if (process.argv.length > 2) {
  console.error("Usage: backfill-sessions (no arguments)");
  process.exit(1);
}
if (ANALYTICS_DB_TYPE && ANALYTICS_DB_TYPE !== "postgresql") {
  console.error("Session backfill only applies to PostgreSQL analytics.");
  process.exit(1);
}

const url = ANALYTICS_DATABASE_URL || DATABASE_URL;
if (!url || !/^postgres(ql)?:\/\//i.test(url)) {
  console.error("Set ANALYTICS_DATABASE_URL or DATABASE_URL to a PostgreSQL URL.");
  process.exit(1);
}

let sql;
try {
  sql = postgres(url, { onnotice: () => {} });
  const result = await sql.file(new URL("./backfill-sessions.sql", import.meta.url));
  console.log(`Sessions restored: ${result.count}`);
} catch {
  // Connection and query errors may contain credentials or event data.
  console.error("Session backfill failed. Check the analytics connection, schema and permissions.");
  process.exitCode = 1;
} finally {
  await sql?.end();
}
