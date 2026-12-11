import type { SearchKind } from "@fourth-piramida/access";

// A single navigation handoff stays in this tab's memory. It is never written
// to a URL, browser storage or a cookie, and is consumed by the destination.
const pending = new Map<string, { query: string; kind: SearchKind | "ALL"; expires: number }>();
export function handoffSearch(mode: "platform" | "partner", query: string, kind: SearchKind | "ALL") {
  pending.set(mode, { query: query.slice(0, 100), kind, expires: Date.now() + 30000 });
  const value = pending.get(mode);
  setTimeout(() => { if (pending.get(mode) === value) pending.delete(mode); }, 30000);
}
export function consumeSearchHandoff(mode: "platform" | "partner") {
  const value = pending.get(mode); pending.delete(mode);
  return value && value.expires > Date.now() ? value : null;
}
