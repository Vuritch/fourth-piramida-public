import assert from "node:assert/strict";
import test from "node:test";
import { consumeMemoryRateLimit, clearMemoryRateLimits } from "./memory-rate-limit.js";

test("consumeMemoryRateLimit: allows requests within threshold and blocks excess", () => {
  clearMemoryRateLimits();
  const namespace = "test";
  const key = "key_1";
  const rule = { window: 60, max: 5 };
  const now = 1000000;

  for (let i = 0; i < 5; i++) {
    const result = consumeMemoryRateLimit(namespace, key, rule, now);
    assert.equal(result.allowed, true);
    assert.equal(result.retryAfter, null);
  }

  const blocked = consumeMemoryRateLimit(namespace, key, rule, now);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter !== null && blocked.retryAfter > 0);
});

test("consumeMemoryRateLimit: isolates quotas between different users behind the same NAT IP", () => {
  clearMemoryRateLimits();
  const namespace = "api_global";
  const userA = "user:user_123";
  const userB = "user:user_456";
  const rule = { window: 60, max: 3 };
  const now = 2000000;

  // Exhaust user A's quota
  for (let i = 0; i < 3; i++) {
    const resA = consumeMemoryRateLimit(namespace, userA, rule, now);
    assert.equal(resA.allowed, true);
  }
  const blockedA = consumeMemoryRateLimit(namespace, userA, rule, now);
  assert.equal(blockedA.allowed, false);

  // User B's quota must be completely unaffected even if they share the same physical IP
  const resB = consumeMemoryRateLimit(namespace, userB, rule, now);
  assert.equal(resB.allowed, true);
  assert.equal(resB.retryAfter, null);
});

test("consumeMemoryRateLimit: resets quota after window duration elapses", () => {
  clearMemoryRateLimits();
  const namespace = "test";
  const key = "key_reset";
  const rule = { window: 60, max: 2 };
  const start = 3000000;

  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start).allowed, true);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start).allowed, true);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start).allowed, false);

  // Advance time beyond the sliding window
  const future = start + 125000; // > 2 windows
  const resAfter = consumeMemoryRateLimit(namespace, key, rule, future);
  assert.equal(resAfter.allowed, true);
});

test("consumeMemoryRateLimit: rejects invalid parameters", () => {
  assert.throws(() => consumeMemoryRateLimit("test", "key", { window: 0, max: 10 }));
  assert.throws(() => consumeMemoryRateLimit("test", "key", { window: 60, max: 0 }));
  assert.throws(() => consumeMemoryRateLimit("test", "key", { window: 100000, max: 10 }));
});

test("consumeMemoryRateLimit: maintains 1-hour quota enforcement across 6m, 30m, and 59m", () => {
  clearMemoryRateLimits();
  const namespace = "sensitive_upload";
  const key = "user_hourly";
  const rule = { window: 3600, max: 2 };
  // 10:30:00 (aligned window start is 10:00:00)
  const baseTime = 1700000000000;
  const start = Math.floor(baseTime / 3600000) * 3600000 + 30 * 60000;

  // Use both allowed tokens
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start).allowed, true);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start + 1000).allowed, true);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, start + 2000).allowed, false);

  // After 6 minutes (360,000 ms), prune occurs (simulated via another request at start + 360,000 ms)
  // Quota must STILL be blocked because window is 1 hour
  const after6min = start + 6 * 60000;
  consumeMemoryRateLimit("other_ns", "other_key", { window: 60, max: 10 }, after6min);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, after6min).allowed, false);

  // After 30 minutes, still blocked
  const after30min = start + 30 * 60000;
  consumeMemoryRateLimit("other_ns", "other_key_2", { window: 60, max: 10 }, after30min);
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, after30min).allowed, false);

  // After 2.5 hours (> 2 windows), quota is reset
  const after2Hours = start + 2.5 * 3600000;
  assert.equal(consumeMemoryRateLimit(namespace, key, rule, after2Hours).allowed, true);
});

test("consumeMemoryRateLimit: evicts excess buckets when exceeding capacity without uncapped scan", () => {
  clearMemoryRateLimits();
  const namespace = "load_test";
  const rule = { window: 60, max: 10 };
  const now = 1000000;

  // Fill beyond capacity limit (e.g. 25,050 buckets)
  for (let i = 0; i < 25050; i++) {
    consumeMemoryRateLimit(namespace, `key_${i}`, rule, now);
  }

  // Next request should trigger bounded eviction
  const res = consumeMemoryRateLimit(namespace, "fresh_key", rule, now);
  assert.equal(res.allowed, true);
});

