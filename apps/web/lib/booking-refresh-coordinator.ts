export type BookingRefreshReason = "initial" | "query" | "remote" | "foreground" | "fallback" | "manual" | "local";
type TimerHandle = ReturnType<typeof setTimeout>;
type SchedulerOptions = {
  request: (signal: AbortSignal) => Promise<void>;
  debounceMs?: number;
  maxWaitMs?: number;
  minIntervalMs?: number;
  now?: () => number;
  setTimer?: (callback: () => void, delay: number) => TimerHandle;
  clearTimer?: (timer: TimerHandle) => void;
  onError?: (error: unknown) => void;
};

/**
 * One coordinator for every automatic booking-data read. Automatic signals
 * coalesce for 300 ms, never wait longer than one second, and run at most once
 * per second. At most one request is active and one follow-up is retained.
 */
export class BookingRefreshScheduler {
  private readonly request: SchedulerOptions["request"];
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly setTimer: NonNullable<SchedulerOptions["setTimer"]>;
  private readonly clearTimer: NonNullable<SchedulerOptions["clearTimer"]>;
  private readonly onError: ((error: unknown) => void) | undefined;
  private visible = true;
  private disposed = false;
  private dirty = false;
  private immediate = false;
  private running = false;
  private timer: TimerHandle | undefined;
  private timerDue = 0;
  private firstDirtyAt = 0;
  private lastCompletedAt = -Infinity;
  private controller: AbortController | null = null;

  constructor(options: SchedulerOptions) {
    this.request = options.request;
    this.debounceMs = options.debounceMs ?? 300;
    this.maxWaitMs = options.maxWaitMs ?? 1000;
    this.minIntervalMs = options.minIntervalMs ?? 1000;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? ((callback, delay) => setTimeout(callback, delay));
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
    this.onError = options.onError;
  }

  get isRunning() { return this.running; }
  get isDirty() { return this.dirty; }

  /** A remote/server event: debounce and coalesce, but do not refresh forever. */
  invalidate(_reason: BookingRefreshReason = "remote") {
    if (this.disposed) return;
    if (!this.firstDirtyAt) this.firstDirtyAt = this.now();
    this.dirty = true;
    if (this.visible) this.schedule(false);
  }

  /** Initial/query/manual/local actions: run as soon as the coordinator is free. */
  refreshNow(_reason: BookingRefreshReason = "manual") {
    if (this.disposed) return;
    this.dirty = true;
    this.immediate = true;
    if (!this.firstDirtyAt) this.firstDirtyAt = this.now();
    if (this.visible) this.schedule(true);
  }

  queryChanged() {
    if (this.disposed) return;
    this.abortActive();
    this.cancelTimer();
    this.dirty = true;
    this.immediate = true;
    this.firstDirtyAt = this.now();
    if (this.visible) this.schedule(true);
  }

  setVisible(value: boolean) {
    if (this.disposed || this.visible === value) return;
    this.visible = value;
    if (!value) {
      this.cancelTimer();
      this.abortActive();
      // A hidden tab has no automatic booking-data reads. Keep a single dirty
      // marker so one reconciliation happens when it is foregrounded.
      return;
    }
    this.refreshNow("foreground");
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelTimer();
    this.abortActive();
    this.dirty = false;
    this.immediate = false;
  }

  private abortActive() {
    if (!this.controller) return;
    const controller = this.controller;
    this.controller = null;
    controller.abort();
  }

  private cancelTimer() {
    if (this.timer === undefined) return;
    this.clearTimer(this.timer);
    this.timer = undefined;
    this.timerDue = 0;
  }

  private schedule(immediate: boolean) {
    if (!this.visible || this.disposed) return;
    const now = this.now();
    let due: number;
    if (immediate) {
      due = now;
    } else {
      const debounced = now + this.debounceMs;
      const bounded = this.firstDirtyAt + this.maxWaitMs;
      due = Math.max(Math.min(debounced, bounded), this.lastCompletedAt + this.minIntervalMs);
    }
    if (this.timer !== undefined) {
      if (this.timerDue <= due) return;
      this.clearTimer(this.timer);
    }
    this.timerDue = due;
    const delay = Math.max(0, due - now);
    this.timer = this.setTimer(() => {
      this.timer = undefined;
      this.timerDue = 0;
      if (!this.visible || this.disposed || !this.dirty) return;
      if (this.now() < due) { this.schedule(this.immediate); return; }
      void this.run();
    }, delay);
  }

  private async run() {
    if (!this.visible || this.disposed || !this.dirty) return;
    if (this.running) return;
    this.cancelTimer();
    this.running = true;
    this.dirty = false;
    // Urgency belongs to the work we are starting, not to remote hints that
    // arrive while it runs. Those follow-ups must still respect the rate cap.
    this.immediate = false;
    this.firstDirtyAt = 0;
    const controller = new AbortController();
    this.controller = controller;
    try {
      await this.request(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) this.onError?.(error);
    } finally {
      if (this.controller === controller) this.controller = null;
      this.running = false;
      this.lastCompletedAt = this.now();
      if (this.dirty && this.visible) {
        const immediate = this.immediate;
        this.immediate = false;
        this.schedule(immediate);
      } else {
        this.immediate = false;
      }
    }
  }
}

