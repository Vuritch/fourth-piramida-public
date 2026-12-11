"use client";

import { startTransition, useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { Input } from "./input";

type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  delay?: number;
  resetKey?: number;
};

/** Keep keystrokes local; publish only settled queries to expensive workspaces. */
export function SearchInput({ value, onValueChange, delay = 250, resetKey = 0,
  onBlur, onCompositionStart, onCompositionEnd, ...props }: SearchInputProps) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const lastPublished = useRef(value);
  const previousReset = useRef(resetKey);
  const callback = useRef(onValueChange);
  useEffect(() => { callback.current = onValueChange; }, [onValueChange]);

  function cancel() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  function publish(next: string) {
    cancel();
    lastPublished.current = next;
    startTransition(() => callback.current(next));
  }
  function schedule(next: string) {
    cancel();
    if (!composing.current) timer.current = setTimeout(() => publish(next), delay);
  }
  useEffect(() => {
    // Acknowledging an older published query must not overwrite newer typing.
    if (value !== lastPublished.current || previousReset.current !== resetKey) {
      cancel();
      lastPublished.current = value;
      setDraft(value);
    }
    previousReset.current = resetKey;
  }, [value, resetKey]);
  useEffect(() => () => cancel(), []);

  return <Input data-fp-search="" {...props} value={draft}
    onChange={(event) => { const next = event.target.value; setDraft(next); schedule(next); }}
    onBlur={(event) => {
      if (!composing.current && event.target.value !== lastPublished.current) publish(event.target.value);
      onBlur?.(event);
    }}
    onCompositionStart={(event) => { composing.current = true; cancel(); onCompositionStart?.(event); }}
    onCompositionEnd={(event) => { composing.current = false; schedule(event.currentTarget.value); onCompositionEnd?.(event); }} />;
}
