import { setTimeout as sleep } from "node:timers/promises";

const startupRetryDelays = [250, 1000, 2000];

export async function runJobWithStartupRetry(
  run: (markWorkStarted: () => void) => Promise<unknown>,
  isStopping: () => boolean,
  onRetry: (error: unknown, attempt: number, delayMs: number) => void,
  retryDelays: readonly number[] = startupRetryDelays,
) {
  for (let attempt = 0; !isStopping(); attempt++) {
    let workStarted = false;
    try {
      await run(() => { workStarted = true; });
      return;
    } catch (error) {
      const delay = retryDelays[attempt];
      if (workStarted || delay === undefined || isStopping()) throw error;
      onRetry(error, attempt + 1, delay);
      await sleep(delay);
    }
  }
}
