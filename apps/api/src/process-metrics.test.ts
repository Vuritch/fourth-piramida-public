import assert from "node:assert/strict";
import test from "node:test";
import { createProcessMetrics } from "./process-metrics.js";

test("operational metrics have bounded labels and cumulative duration buckets", () => {
  const metrics = createProcessMetrics();
  metrics.observe(200, 25, 2); metrics.observe(429, 500, 1); metrics.observe(503, 12000, 0);
  const result = metrics.snapshot();
  assert.equal(result.requests, 3);
  assert.deepEqual(result.statusCounts, { "2xx": 1, "3xx": 0, "4xx": 1, "5xx": 1, other: 0 });
  assert.equal(result.totalDbOperations, 3);
  assert.equal(result.durationBuckets[0]?.count, 1);
  assert.equal(result.durationBuckets.at(-1)?.count, 2);
  result.statusCounts["2xx"] = 999;
  assert.equal(metrics.snapshot().statusCounts["2xx"], 1);
});
