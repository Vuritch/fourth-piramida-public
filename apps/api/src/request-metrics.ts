import { AsyncLocalStorage } from "node:async_hooks";

export type RequestMetrics = { dbOperations: number; dbOperationMs: number; dbSlowOperations: number };
export const requestMetrics = new AsyncLocalStorage<RequestMetrics>();

// Durations include pool wait and may overlap when operations execute concurrently.
export async function measureDatabaseOperation<T>(work: () => Promise<T>): Promise<T> {
  const metrics = requestMetrics.getStore();
  if (!metrics) return work();
  const start = performance.now();
  metrics.dbOperations++;
  try { return await work(); }
  finally { const duration = performance.now() - start;
    metrics.dbOperationMs += duration;
    if (duration >= 100) metrics.dbSlowOperations++;
  }
}
