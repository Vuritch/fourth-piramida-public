"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/** Stable event handler which reads the last committed form, never an obsolete draft. */
export function useCommittedCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
  const current = useRef(callback);
  useLayoutEffect(() => { current.current = callback; }, [callback]);
  return useCallback((...args: Args) => current.current(...args), []);
}
