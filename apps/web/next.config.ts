import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // The manual backfill runs outside Next.js, so its files are not traced automatically.
  outputFileTracingIncludes: {
    "/*": [
      "../../packages/analytics/scripts/backfill-sessions.{mjs,sql}",
      "../../packages/analytics/node_modules/postgres/package.json",
      "../../packages/analytics/node_modules/postgres/src/**/*.js",
    ],
  },
  transpilePackages: [
    "@tidemeter/ui",
    "@tidemeter/analytics",
    "@tidemeter/tracker",
  ],
  serverExternalPackages: [
    "@clickhouse/client",
    "postgres",
    "clickhouse-migrations",
  ],
};

export default withPayload(nextConfig);
