import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Mastra and its stores pull in native bindings (DuckDB, libSQL) and dynamic
  // requires that must not be bundled by Next's server compiler.
  serverExternalPackages: [
    "@mastra/core",
    "@mastra/memory",
    "@mastra/libsql",
    "@mastra/duckdb",
    "@mastra/clickhouse",
    "@mastra/observability",
    "@mastra/evals",
    "@mastra/loggers",
    "@libsql/client",
    "@duckdb/node-api",
    "pino",
    "pino-pretty",
  ],
};

export default nextConfig;
