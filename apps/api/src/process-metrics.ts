const boundaries = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
/** Fixed labels keep telemetry bounded and exclude URLs, tenant IDs and personal data. */
export function createProcessMetrics() {
  const started = Date.now();
  let requests = 0, totalDurationMs = 0, totalDbOperations = 0;
  const statuses = { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0, other: 0 };
  const buckets = boundaries.map((upperBoundMs) => ({ upperBoundMs, count: 0 }));
  return {
    observe(status: number, durationMs: number, dbOperations: number) {
      requests++; totalDurationMs += Math.max(0, durationMs); totalDbOperations += Math.max(0, dbOperations);
      const key = `${Math.floor(status / 100)}xx` as keyof typeof statuses;
      if (key in statuses) statuses[key]++; else statuses.other++;
      for (const bucket of buckets) if (durationMs <= bucket.upperBoundMs) bucket.count++;
    },
    snapshot() { return { scope: "current API process since startup", uptimeSeconds: Math.floor((Date.now() - started) / 1000),
      requests, statusCounts: { ...statuses }, totalDurationMs: Math.round(totalDurationMs), totalDbOperations,
      durationBuckets: buckets.map((bucket) => ({ ...bucket })), memoryBytes: { rss: process.memoryUsage().rss, heapUsed: process.memoryUsage().heapUsed } }; },
  };
}
export const processMetrics = createProcessMetrics();
