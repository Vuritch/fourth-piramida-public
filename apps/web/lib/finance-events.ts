"use client";

/**
 * Broadcasts a finance update event to both the current window
 * and any other open browser tabs/windows via BroadcastChannel.
 */
export function broadcastFinanceUpdated() {
  if (typeof window === "undefined") return;

  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent("finance:updated"));
    window.dispatchEvent(new CustomEvent("wallet:updated"));
  });

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("fp_finance_sync");
      channel.postMessage("finance:updated");
      channel.close();
    } catch {}
    try {
      const walletChannel = new BroadcastChannel("wallet-channel");
      walletChannel.postMessage("wallet:updated");
      walletChannel.close();
    } catch {}
  }
}
