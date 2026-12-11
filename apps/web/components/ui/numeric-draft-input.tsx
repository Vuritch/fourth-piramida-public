"use client";

import { useEffect, useLayoutEffect, useRef, type InputHTMLAttributes } from "react";
import { Input } from "./input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange"> & {
  value: number | null;
  onValueChange: (value: number) => void;
  onClear?: () => void;
  toCanonical?: (value: number) => number;
  formatValue?: (value: number) => string;
};
const identity = (value: number) => value;
const formatNumber = (value: number) => Number.isFinite(value) ? String(value) : "";

/** Native editing preserves empty/intermediate text and caret; canonical values still update immediately. */
export function NumericDraftInput({ value, onValueChange, onClear, toCanonical = identity,
  formatValue = formatNumber, onBlur, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef(value);
  const initialValue = useRef(value === null ? "" : formatValue(value));
  const latest = useRef({ value, formatValue });
  useLayoutEffect(() => {
    latest.current = { value, formatValue };
    if (!Object.is(value, lastEmitted.current)) {
      if (input.current) input.current.value = value === null ? "" : formatValue(value);
      lastEmitted.current = value;
    }
  }, [value, formatValue]);
  useEffect(() => {
    const form = input.current?.form;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function reset() {
      timer = setTimeout(() => {
        const current = latest.current;
        if (input.current) input.current.value = current.value === null ? "" : current.formatValue(current.value);
      }, 0);
    }
    form?.addEventListener("reset", reset);
    return () => { form?.removeEventListener("reset", reset); clearTimeout(timer); };
  }, []);
  return <Input {...props} ref={input} type="number" defaultValue={initialValue.current}
    onChange={event => {
      if (event.currentTarget.value === "" && onClear && !event.currentTarget.validity.badInput) {
        lastEmitted.current = null;
        onClear();
      } else {
        const canonical = toCanonical(event.currentTarget.validity.badInput ? NaN : Number(event.currentTarget.value));
        lastEmitted.current = canonical;
        onValueChange(canonical);
      }
    }}
    onBlur={event => {
      const current = latest.current;
      if (!event.currentTarget.validity.badInput && (current.value === null || Number.isFinite(current.value))) {
        event.currentTarget.value = current.value === null ? "" : current.formatValue(current.value);
      }
      onBlur?.(event);
    }} />;
}
