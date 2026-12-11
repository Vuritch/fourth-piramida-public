"use client";

import { useLayoutEffect, useMemo, useRef } from "react";

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const prototype = Object.getPrototypeOf(left);
  if (prototype !== Object.getPrototypeOf(right) ||
      !Array.isArray(left) && prototype !== Object.prototype && prototype !== null) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(key => Object.hasOwn(right, key) && sameValue(
    (left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

/** Compare every field: an unchanged version/id alone never means unchanged business data. */
export function reconcileRecords<T extends { id: string }>(previous: readonly T[], incoming: readonly T[]): readonly T[] {
  const byId = new Map(previous.map(record => [record.id, record]));
  const result = incoming.map(record => {
    const old = byId.get(record.id);
    return old && sameValue(old, record) ? old : record;
  });
  return previous.length === result.length && result.every((record, index) => record === previous[index])
    ? previous : result;
}

export function useStableRecords<T extends { id: string }>(records: readonly T[]): readonly T[] {
  const previous = useRef<readonly T[]>([]);
  const stable = useMemo(() => reconcileRecords(previous.current, records), [records]);
  // Only committed results become the comparison baseline; interrupted renders cannot replace it.
  useLayoutEffect(() => { previous.current = stable; }, [stable]);
  return stable;
}
