"use client";
import { useEffect } from "react";
import { showAccessProblem } from "@/lib/access-problem";

let online = false;
export function liveNotificationsConnected() { return online; }
export function LiveNotifications({ userId }: Readonly<{ userId: string }>) {
  useEffect(() => {
    let stopped = false, source: EventSource | null = null, failures = 0, cursor = "";
    let retry: ReturnType<typeof setTimeout> | undefined, sync: ReturnType<typeof setTimeout> | undefined;
    function state(value: boolean) { online = value; window.dispatchEvent(new CustomEvent("notifications:connection")); }
    function bookingsChanged(reason: "server" | "sync") {
      window.dispatchEvent(new CustomEvent("bookings:refresh", { detail: { remote: true, reason } }));
    }
    function connect() {
      if (stopped) return;
      source?.close();
      source = new EventSource(`/api/notifications/stream?chat=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      source.addEventListener("sync", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as { cursor?: string };
          if (!data.cursor?.startsWith(`${userId}:`)) return;
          cursor = data.cursor; failures = 0; state(true);
          if (sync) clearTimeout(sync);
          sync = setTimeout(() => {
            window.dispatchEvent(new CustomEvent("notifications:changed", { detail: { remote: true } }));
            bookingsChanged("sync");
          }, 150);
        } catch { /* A malformed signal never alters inbox data. */ }
      });
      source.addEventListener("bookings-changed", () => bookingsChanged("server"));
      source.addEventListener("chat-changed", event => {
        let kind = "message";
        try { const payload = JSON.parse((event as MessageEvent<string>).data); if (["presence", "read"].includes(payload?.kind)) kind = payload.kind; } catch { /* Older servers emit an empty hint. */ }
        window.dispatchEvent(new CustomEvent("chat:changed", { detail: { kind } }));
      });
      const reconnect = () => {
        source?.close(); state(false);
        if (!stopped && !retry) retry = setTimeout(() => { retry = undefined; connect(); }, Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)) + Math.random() * 500);
      };
      source.onerror = reconnect;
      source.addEventListener("unavailable", reconnect);
      source.addEventListener("access-revoked", () => {
        stopped = true; source?.close(); state(false);
        if (retry) clearTimeout(retry);
        // The stream can be revoked by suspension or changed access while the
        // session itself remains valid. Resolve the reason before guiding recovery.
        void fetch("/api/access-context", { cache: "no-store" }).then(async response => {
          if (response.status === 401) { window.dispatchEvent(new CustomEvent("session:expired")); return; }
          const payload = await response.json().catch(() => null);
          showAccessProblem(payload?.data?.suspended ? "ACCOUNT_SUSPENDED" : payload?.data?.expired ? "ACCESS_EXPIRED" : "ACCESS_CHANGED");
        }).catch(() => showAccessProblem("ACCESS_CHANGED"));
      });
    }
    function focus() { if (!online && !stopped) { if (retry) clearTimeout(retry); retry = undefined; connect(); } }
    function expired() { stopped = true; source?.close(); state(false); if (retry) clearTimeout(retry); }
    connect();
    window.addEventListener("online", focus); window.addEventListener("focus", focus);
    window.addEventListener("session:expired", expired);
    window.addEventListener("access:blocked", expired);
    return () => {
      stopped = true; source?.close(); online = false;
      if (retry) clearTimeout(retry); if (sync) clearTimeout(sync);
      window.removeEventListener("online", focus); window.removeEventListener("focus", focus);
      window.removeEventListener("session:expired", expired);
      window.removeEventListener("access:blocked", expired);
    };
  }, [userId]);
  return null;
}
