export interface MemoryRateLimitRule {
  /** Window duration in seconds */
  window: number;
  /** Max requests allowed within window */
  max: number;
}

export interface MemoryRateLimitResult {
  allowed: boolean;
  retryAfter: number | null;
}

interface SlidingBucket {
  currentCount: number;
  previousCount: number;
  currentWindowStart: number;
  expiresAt: number;
}

const memoryBuckets = new Map<string, SlidingBucket>();
const MAX_MEMORY_BUCKETS = 25_000;
let lastPruneTime = 0;

function pruneMemoryBuckets(now: number): void {
  const isTimePrune = now - lastPruneTime >= 60_000;
  const isOverCapacity = memoryBuckets.size >= MAX_MEMORY_BUCKETS;

  if (!isTimePrune && !isOverCapacity) {
    return;
  }

  lastPruneTime = now;
  for (const [key, bucket] of memoryBuckets.entries()) {
    if (now >= bucket.expiresAt) {
      memoryBuckets.delete(key);
    }
  }

  if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
    const targetSize = Math.floor(MAX_MEMORY_BUCKETS * 0.9);
    const toDelete = memoryBuckets.size - targetSize;
    let deleted = 0;
    for (const key of memoryBuckets.keys()) {
      memoryBuckets.delete(key);
      deleted += 1;
      if (deleted >= toDelete) break;
    }
  }
}

/**
 * Fast, bounded in-memory sliding window rate limiter.
 * Avoids database round-trips and PostgreSQL write lock contention on general API traffic.
 */
export function consumeMemoryRateLimit(
  namespace: string,
  key: string,
  rule: MemoryRateLimitRule,
  now = Date.now(),
): MemoryRateLimitResult {
  if (!Number.isInteger(rule.window) || rule.window < 1 || rule.window > 86400 ||
      !Number.isInteger(rule.max) || rule.max < 1 || rule.max > 100000) {
    throw new Error("Invalid memory rate-limit rule.");
  }

  pruneMemoryBuckets(now);

  const bucketKey = `${namespace}:${key}`;
  const windowMs = rule.window * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const expiresAt = windowStart + 2 * windowMs;
  const existing = memoryBuckets.get(bucketKey);

  if (!existing) {
    memoryBuckets.set(bucketKey, {
      currentCount: 1,
      previousCount: 0,
      currentWindowStart: windowStart,
      expiresAt,
    });
    return { allowed: true, retryAfter: null };
  }

  if (existing.currentWindowStart === windowStart) {
    existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
    const timeIntoWindow = now - windowStart;
    const previousWeight = 1 - (timeIntoWindow / windowMs);
    const estimatedCount = existing.currentCount + (existing.previousCount * previousWeight);

    if (estimatedCount >= rule.max) {
      const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    }

    existing.currentCount += 1;
    return { allowed: true, retryAfter: null };
  }

  if (existing.currentWindowStart === windowStart - windowMs) {
    existing.previousCount = existing.currentCount;
    existing.currentCount = 1;
    existing.currentWindowStart = windowStart;
    existing.expiresAt = expiresAt;

    const timeIntoWindow = now - windowStart;
    const previousWeight = 1 - (timeIntoWindow / windowMs);
    const estimatedCount = 1 + (existing.previousCount * previousWeight);

    if (estimatedCount > rule.max) {
      const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    }

    return { allowed: true, retryAfter: null };
  }

  // More than one full window elapsed; reset entirely
  existing.previousCount = 0;
  existing.currentCount = 1;
  existing.currentWindowStart = windowStart;
  existing.expiresAt = expiresAt;
  return { allowed: true, retryAfter: null };
}

export function clearMemoryRateLimits(): void {
  memoryBuckets.clear();
  lastPruneTime = 0;
}
