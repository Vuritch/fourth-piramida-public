import { env } from "../env.js";

/** Finish each protected deletion, then yield when the configured run budget ends. */
export function cleanupBudget() {
  const deadline = performance.now() + env.STORAGE_CLEANUP_BUDGET_MS;
  return { batchSize: env.STORAGE_CLEANUP_BATCH_SIZE, maxBatches: env.STORAGE_CLEANUP_MAX_BATCHES,
    available: () => performance.now() < deadline };
}
