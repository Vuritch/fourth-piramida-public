import { createHash } from "node:crypto";

import { database, databaseSchemaSql } from "./database.js";

type RateLimitResult = Readonly<{ allowed: boolean; retryAfter: number | null }>;
type Row = Readonly<{ attempts: number; retry_after: number }>;

function hashKey(namespace: string, key: string): string {
  return createHash("sha256").update(`fourth-piramida:${namespace}-rate-limit:${key}`).digest("hex");
}

/** One PostgreSQL upsert is the concurrency boundary shared by all API instances. */
export async function consumeAuthRateLimit(
  key: string, rule: Readonly<{ window: number; max: number }>,
): Promise<RateLimitResult> {
  return consumeRateLimit("auth", key, rule);
}

export async function consumeRateLimit(
  namespace: string, key: string, rule: Readonly<{ window: number; max: number }>,
): Promise<RateLimitResult> {
  if (!Number.isInteger(rule.window) || rule.window < 1 || rule.window > 86400 ||
    !Number.isInteger(rule.max) || rule.max < 1 || rule.max > 100000) {
    throw new Error("Invalid authentication rate-limit rule.");
  }
  const rows = await database.$queryRawUnsafe<Row[]>(`
    INSERT INTO ${databaseSchemaSql}.auth_rate_limits AS current_limit (key, attempts, expires_at)
    VALUES ($1::char(64), 1, now() + make_interval(secs => $2::integer))
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN current_limit.expires_at <= now() THEN 1
        ELSE LEAST(current_limit.attempts + 1, 1000000) END,
      expires_at = CASE WHEN current_limit.expires_at <= now()
        THEN now() + make_interval(secs => $2::integer) ELSE current_limit.expires_at END
    RETURNING attempts, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - now())))::integer) AS retry_after`,
  hashKey(namespace, key), rule.window);
  const row = rows[0];
  if (!row) throw new Error("Authentication rate limit could not be recorded.");
  const allowed = row.attempts <= rule.max;
  return { allowed, retryAfter: allowed ? null : row.retry_after };
}

export async function pruneExpiredAuthRateLimits(): Promise<void> {
  await database.$executeRawUnsafe(`DELETE FROM ${databaseSchemaSql}.auth_rate_limits WHERE expires_at < now() - interval '1 day'`);
  await database.runtimeLease.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}
