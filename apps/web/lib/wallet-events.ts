"use client";

/**
 * Broadcasts a wallet update event to both the current window
 * and any other open browser tabs/windows via BroadcastChannel.
 */
export function broadcastWalletUpdated() {
  if (typeof window === "undefined") return;

  // In-window event queued on microtask to avoid updating other components during a render phase
  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent("wallet:updated"));
    window.dispatchEvent(new CustomEvent("finance:updated"));
  });

  // Cross-tab broadcast
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("wallet-channel");
      channel.postMessage("wallet:updated");
      channel.close();
    } catch {
      // BroadcastChannel unavailable in legacy environments
    }
    try {
      const finChannel = new BroadcastChannel("fp_finance_sync");
      finChannel.postMessage("finance:updated");
      finChannel.close();
    } catch {
      // BroadcastChannel unavailable in legacy environments
    }
  }
}
