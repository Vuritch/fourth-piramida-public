import assert from "node:assert/strict";
import { test } from "node:test";
import { BookingRefreshScheduler } from "../apps/web/lib/booking-refresh-coordinator.ts";

function fixture(context, request = async () => {}, onError) {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const calls = [];
  const scheduler = new BookingRefreshScheduler({ onError, request: async signal => {
    calls.push({ signal, at: Date.now() });
    await request(signal);
  } });
  context.after(() => scheduler.dispose());
  return { scheduler, calls, tick: async ms => {
    context.mock.timers.tick(ms);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  } };
}

test("ten nearby remote hints produce one refresh cycle", async context => {
  const { scheduler, calls, tick } = fixture(context);
  for (let index = 0; index < 10; index++) scheduler.invalidate();
  await tick(299); assert.equal(calls.length, 0);
  await tick(1); assert.equal(calls.length, 1);
  await tick(2000); assert.equal(calls.length, 1);
});

test("a remote event during initial work retains one rate-limited follow-up", async context => {
  let finish;
  const { scheduler, calls, tick } = fixture(context, () => new Promise(resolve => { finish = resolve; }));
  scheduler.refreshNow("initial"); await tick(0);
  for (let index = 0; index < 20; index++) scheduler.invalidate();
  await tick(300); assert.equal(calls.length, 1);
  finish(); await tick(0);
  assert.equal(calls.length, 1, "initial urgency must not bypass the remote rate cap");
  await tick(999); assert.equal(calls.length, 1);
  await tick(1); assert.equal(calls.length, 2);
  finish(); await tick(0);
});

test("sustained updates remain bounded and eventually reconcile", async context => {
  const { scheduler, calls, tick } = fixture(context);
  for (let index = 0; index < 100; index++) { scheduler.invalidate(); await tick(100); }
  await tick(1500);
  assert.ok(calls.length > 1 && calls.length <= 11);
  for (let index = 1; index < calls.length; index++) assert.ok(calls[index].at - calls[index - 1].at >= 1000);
  assert.equal(scheduler.isDirty, false);
});

test("hidden tabs start no reads and reconcile once on return", async context => {
  const { scheduler, calls, tick } = fixture(context);
  scheduler.invalidate(); scheduler.setVisible(false);
  scheduler.refreshNow("local"); scheduler.invalidate("fallback");
  await tick(65000); assert.equal(calls.length, 0);
  scheduler.setVisible(true); scheduler.setVisible(true); await tick(0);
  assert.equal(calls.length, 1);
  await tick(2000); assert.equal(calls.length, 1);
});

test("query changes abort obsolete work without overlapping the replacement", async context => {
  const { scheduler, calls, tick } = fixture(context, signal => new Promise(resolve => {
    signal.addEventListener("abort", resolve, { once: true });
  }));
  scheduler.refreshNow("initial"); await tick(0);
  scheduler.queryChanged(); assert.equal(calls[0].signal.aborted, true);
  await tick(0); await tick(0);
  assert.equal(calls.length, 2); assert.equal(calls[1].signal.aborted, false);
});

test("disposing cancels pending work and aborts an active request", async context => {
  const { scheduler, calls, tick } = fixture(context, signal => new Promise(resolve => {
    signal.addEventListener("abort", resolve, { once: true });
  }));
  scheduler.refreshNow(); await tick(0); scheduler.invalidate(); scheduler.dispose();
  assert.equal(calls[0].signal.aborted, true);
  await tick(5000); assert.equal(calls.length, 1);
});

test("a failed read reports the failure and recovers without a retry loop", async context => {
  const failure = new Error("offline"), errors = [];
  const { scheduler, calls, tick } = fixture(context, async () => { if (calls.length === 1) throw failure; }, error => errors.push(error));
  scheduler.refreshNow(); await tick(0); await tick(5000);
  assert.equal(calls.length, 1);
  scheduler.invalidate(); await tick(300);
  assert.equal(calls.length, 2); assert.equal(scheduler.isRunning, false);
  assert.deepEqual(errors, [failure]);
});
