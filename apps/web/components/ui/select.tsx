"use client";

import { Children, Fragment, isValidElement, memo, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Select as RadixSelect } from "radix-ui";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { useLocalization } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

type Option = { value: string; text: string; disabled: boolean };
const emptyValue = "__fp_empty_option__";

// Keep Radix's closed option collection mounted for keyboard/typeahead support,
// while allowing unchanged option content to skip parent typing renders.
const OptionItems = memo(function OptionItems({ options }: { options: readonly Option[] }) {
  const { t } = useLocalization();
  return options.map((option) => (
    <RadixSelect.Item
      key={option.value || emptyValue}
      value={option.value || emptyValue}
      disabled={option.disabled}
      textValue={option.text}
      data-value={option.value}
      className="relative flex min-h-9.5 cursor-pointer select-none items-center rounded-xl py-2 ps-3.5 pe-9 text-xs sm:text-sm font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982] data-[state=checked]:font-semibold data-[disabled]:pointer-events-none data-[disabled]:opacity-40"
    >
      <RadixSelect.ItemText>{t(option.text)}</RadixSelect.ItemText>
      <RadixSelect.ItemIndicator className="absolute end-3 text-[#8a6d1f] dark:text-[#d4af37]">
        <Check className="size-4 stroke-[2.5]" />
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  ));
});

function sameOptions(previous: readonly Option[], next: readonly Option[]) {
  return previous.length === next.length && previous.every((option, index) => {
    const other = next[index]!;
    return option.value === other.value && option.text === other.text && option.disabled === other.disabled;
  });
}

/** Keeps the existing form contract while the visible control uses an accessible popup. */
export function Select({ children, value, defaultValue, onChange, className, id, disabled, ...props }: ComponentProps<"select">) {
  const { t, direction } = useLocalization();
  const generatedId = useId();
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [invalid, setInvalid] = useState(false);
  function textOf(node: ReactNode): string {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join("");
    if (!isValidElement<{ children?: ReactNode; source?: string; values?: Record<string, string | number> }>(node)) return "";
    return node.props.source ? t(node.props.source, node.props.values) : textOf(node.props.children);
  }
  const collected = useMemo(() => {
    const options: Option[] = [];
    function collect(nodes: ReactNode, groupDisabled = false) {
    Children.forEach(nodes, (node) => {
      if (!isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>(node)) return;
      if (node.type === Fragment || node.type === "optgroup") { collect(node.props.children, groupDisabled || !!node.props.disabled); return; }
      if (node.type !== "option") return;
      const text = textOf(node.props.children);
      options.push({ value: String(node.props.value ?? text), text, disabled: groupDisabled || !!node.props.disabled });
    });
    }
    collect(children);
    return options;
  }, [children, t]);
  const stableOptions = useRef(collected);
  if (!sameOptions(stableOptions.current, collected)) stableOptions.current = collected;
  const options = stableOptions.current;
  const unique = useMemo(() => {
    const seen = new Set<string>();
    return options.filter((option) => {
      if (seen.has(option.value)) return false;
      seen.add(option.value);
      return true;
    });
  }, [options]);
  const initialValue = String(defaultValue ?? options.find((option) => !option.disabled)?.value ?? "");
  const [localValue, setLocalValue] = useState(initialValue);
  const current = value === undefined ? localValue : String(value);
  useEffect(() => {
    const form = native.current?.form;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    function reset() {
      // Native reset runs after the reset event; restore the bridge afterwards
      // so the visible selection and submitted form value stay consistent.
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        setLocalValue(initialValue); setInvalid(false);
        if (native.current) native.current.value = value === undefined ? initialValue : String(value);
      }, 0);
    }
    form?.addEventListener("reset", reset);
    return () => { clearTimeout(resetTimer); form?.removeEventListener("reset", reset); };
  }, [initialValue, value]);
  const selected = options.find((option) => option.value === current);
  return <>
    <RadixSelect.Root value={current || emptyValue} disabled={!!disabled} dir={direction === "RTL" ? "rtl" : "ltr"}
      onValueChange={(next) => {
        // Radix's form bridge can emit an empty change before asynchronously
        // loaded options register. Our empty choice has an explicit sentinel.
        if (!next || next === (current || emptyValue) || !unique.some((option) => (option.value || emptyValue) === next)) return;
        if (!native.current) return;
        native.current.value = next === emptyValue ? "" : next;
        native.current.dispatchEvent(new Event("change", { bubbles: true }));
      }}>
      <RadixSelect.Trigger
        id={id ?? generatedId}
        ref={trigger}
        data-value={current}
        aria-label={props["aria-label"]}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        aria-required={props.required}
        aria-invalid={invalid || props["aria-invalid"]}
        className={cn(
          "group inline-flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-input/80 bg-background px-3 py-2 text-start text-xs sm:text-sm font-medium shadow-2xs outline-none transition-all hover:border-ring/50 hover:bg-muted/10 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:min-w-0 [&>span]:truncate aria-[invalid=true]:border-destructive",
          className
        )}
      >
        <RadixSelect.Value>{selected ? t(selected.text) : current}</RadixSelect.Value>
        <RadixSelect.Icon>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          className="z-[100] max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
        >
          <RadixSelect.ScrollUpButton className="flex h-7 items-center justify-center text-muted-foreground">
            <ChevronUp className="size-4" />
          </RadixSelect.ScrollUpButton>
          <RadixSelect.Viewport className="p-1.5 space-y-0.5">
            <OptionItems options={unique} />
          </RadixSelect.Viewport>
          <RadixSelect.ScrollDownButton className="flex h-7 items-center justify-center text-muted-foreground">
            <ChevronDown className="size-4" />
          </RadixSelect.ScrollDownButton>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
    <select {...props} id={`${id ?? generatedId}-native`} data-slot="select-native" ref={native} disabled={disabled} value={current}
      tabIndex={-1} aria-hidden="true" aria-label={undefined} aria-labelledby={undefined} className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0"
      onInvalid={(event) => { event.preventDefault(); setInvalid(true); trigger.current?.focus(); props.onInvalid?.(event); }}
      onChange={(event) => { setLocalValue(event.target.value); setInvalid(false); onChange?.(event); }}>{children}</select>
  </>;
}
