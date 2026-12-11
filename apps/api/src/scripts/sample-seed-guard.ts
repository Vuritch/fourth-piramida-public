import { env } from "../env.js";

export function assertSampleSeedAllowed(databaseUrl = env.DATABASE_URL, environment = process.env["NODE_ENV"], acknowledged = process.env["ALLOW_LOCAL_SAMPLE_SEED"]) {
  const url = new URL(databaseUrl);
  if (environment === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Sample data may only be seeded into a local non-production database.");
  }
  if (acknowledged !== "true") throw new Error("Set ALLOW_LOCAL_SAMPLE_SEED=true only for a disposable local sample database.");
  if (!/^fp_(test|demo)_[a-z0-9_]+$/.test(url.searchParams.get("schema") ?? "")) {
    throw new Error("Sample data requires an isolated fp_demo_* or fp_test_* schema.");
  }
}
