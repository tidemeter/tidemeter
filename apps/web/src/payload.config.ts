import { fileURLToPath } from "url";
import path from "path";
import { buildConfig, defaultLoggerOptions } from "payload";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { runMigrations, runClickHouseMigrations } from "@tidemeter/analytics";
import { buildEmailAdapter } from "./lib/email";
import { isDemoMode } from "./lib/demo";
import { startAnalyticsExpiry } from "./lib/analytics-expiry";
import { startReports } from "./lib/reports/worker";
import { trafficExclusions } from "./lib/ingestion/ip";
import { getSessionSaltSecret, privacyRules } from "./lib/ingestion/privacy";
import { Users } from "./payload/collections/users";
import { Websites } from "./payload/collections/websites";
import { Teams } from "./payload/collections/teams";
import { TeamMembers } from "./payload/collections/team-members";
import { ApiKeys } from "./payload/collections/api-keys";
import { Funnels } from "./payload/collections/funnels";
import { ReportSubscriptions } from "./payload/collections/report-subscriptions";
import { migrations } from "./migrations";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Use Drizzle "push" (auto-diff DDL on boot) only outside production.
 * In production we apply versioned migrations from `prodMigrations` so
 * schema changes are explicit, reviewable, and safe across replicas.
 *
 * `PAYLOAD_DB_PUSH` selects push vs migrations in development. The adapter
 * always runs prodMigrations in production and does not push there, even
 * when this flag is true. Legacy push databases need a verified baseline.
 */
function shouldUsePush(): boolean {
  if (process.env.PAYLOAD_DB_PUSH === "true") return true;
  if (process.env.PAYLOAD_DB_PUSH === "false") return false;
  return process.env.NODE_ENV !== "production";
}

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(__dirname),
    },
    meta: {
      titleSuffix: "— TideMeter",
    },
  },

  collections: [
    Users,
    Websites,
    Teams,
    TeamMembers,
    ApiKeys,
    Funnels,
    ReportSubscriptions,
  ],

  editor: lexicalEditor(),

  secret: process.env.PAYLOAD_SECRET || "dev-only-insecure-secret-change-me",

  email: buildEmailAdapter(),

  logger: {
    destination: defaultLoggerOptions,
    options: {
      hooks: {
        logMethod(args, method) {
          // Drizzle includes the full row in the error message and stack.
          const [entry] = args;
          const error =
            entry && typeof entry === "object" && "err" in entry
              ? entry.err
              : entry;
          if (error instanceof Error && "query" in error && "params" in error) {
            return method.call(this, "Database query failed");
          }
          return method.apply(this, args);
        },
      },
    },
  },

  onInit: async (payload) => {
    if (process.env.NODE_ENV === "production" && !process.env.PAYLOAD_SECRET) {
      throw new Error("PAYLOAD_SECRET must be set in production");
    }
    // Fail readiness before serving traffic with invalid collection rules.
    getSessionSaltSecret();
    privacyRules();
    trafficExclusions();

    // In production, Drizzle "push" is disabled (see db config below) and
    // schema changes are applied via the prodMigrations array. Pass the
    // imported migrations directly so the adapter doesn't try to read
    // .ts source files at runtime (Next.js standalone bundles ship JS
    // only, so a filesystem scan would fail).
    if (!shouldUsePush()) {
      try {
        // Pass the imported migrations directly so the adapter doesn't
        // try to read .ts source files at runtime. The Migration type on
        // payload.db.migrate uses `args: unknown` while prodMigrations
        // uses MigrateUpArgs/MigrateDownArgs — these are structurally
        // compatible at runtime, so a single cast is safe.
        await payload.db.migrate({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          migrations: migrations as any,
        });
      } catch (err) {
        console.error("[payload:onInit] Payload migration failed:", err);
        throw err;
      }
    }

    const analyticsDbType = process.env.ANALYTICS_DB_TYPE || "postgresql";

    if (analyticsDbType === "clickhouse") {
      try {
        await runClickHouseMigrations({
          url: process.env.CLICKHOUSE_URL || "http://localhost:8123",
          database: process.env.CLICKHOUSE_DATABASE || "tidemeter_analytics",
          username: process.env.CLICKHOUSE_USER || "default",
          password: process.env.CLICKHOUSE_PASSWORD || "",
          // Use the Payload Postgres DB to coordinate concurrent runners
          // across replicas via a session-scoped advisory lock.
          coordinatorDatabaseUrl: process.env.DATABASE_URL || undefined,
        });
      } catch (err) {
        console.error("[payload:onInit] ClickHouse migration failed:", err);
        throw err;
      }
    } else {
      const analyticsDbUrl =
        process.env.ANALYTICS_DATABASE_URL || process.env.DATABASE_URL || "";
      if (analyticsDbUrl) {
        try {
          await runMigrations(analyticsDbUrl);
        } catch (err) {
          console.error("[payload:onInit] Analytics migration failed:", err);
          throw err;
        }
      }
    }

    if (isDemoMode()) {
      try {
        const { seedDemoData } = await import("./lib/seed-demo");
        await seedDemoData(payload);
      } catch (err) {
        console.error("[payload:onInit] Demo seed failed:", err);
        throw err;
      }
    } else {
      startAnalyticsExpiry();
      startReports(payload);
    }
  },

  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || "",
    },
    push: shouldUsePush(),
    prodMigrations: migrations,
  }),

  typescript: {
    outputFile: path.resolve(__dirname, "payload-types.ts"),
  },
});
