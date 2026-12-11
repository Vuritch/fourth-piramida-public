"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";
import { dateControlDisplay, parseDateControl } from "@/lib/date-display";

import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ComponentProps, type KeyboardEvent } from "react";
import { Popover } from "radix-ui";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { useT, useLocalization } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const inputClasses = "flex h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25";
const iso = (date: Date) => date.toISOString().slice(0, 10);
const dayDate = (value: string) => new Date(`${value}T12:00:00Z`);
const addDays = (value: string, count: number) => { const date = dayDate(value); date.setUTCDate(date.getUTCDate() + count); return iso(date); };
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dayDate(value); return !Number.isNaN(date.getTime()) && iso(date) === value;
}
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);

export type DateAvailabilityProps = {
  isDateAllowed?: ((date: string) => boolean) | undefined;
  dateUnavailableReason?: ((date: string) => string) | undefined;
  onCalendarMonthChange?: ((month: string) => void) | undefined;
  dateAvailabilityLoading?: boolean | undefined;
};
export function DateInput({ type = "date", className, value, defaultValue, onChange, id, isDateAllowed, dateUnavailableReason, onCalendarMonthChange, dateAvailabilityLoading, ...props }: ComponentProps<"input"> & DateAvailabilityProps) {
  const translateUi = useT();
  const { t, locale, direction } = useLocalization();
  const generatedId = useId(), inputId = id ?? generatedId;
  const input = useRef<HTMLInputElement>(null), canonical = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string | null>(null);
  const initial = String(value ?? defaultValue ?? "");
  const [draft, setDraft] = useState(initial), [open, setOpen] = useState(false);
  const [focusDay, setFocusDay] = useState(() => validDate(initial.slice(0, 10)) ? initial.slice(0, 10) : today());
  const [month, setMonth] = useState(focusDay.slice(0, 7));
  const [hour, setHour] = useState(initial.slice(type === "time" ? 0 : 11, type === "time" ? 2 : 13) || "09");
  const [minute, setMinute] = useState(initial.slice(type === "time" ? 3 : 14, type === "time" ? 5 : 16) || "00");
  const calendar = type !== "time", clock = type !== "date";
  const minimum = String(props.min ?? ""), maximum = String(props.max ?? "");
  const formatValid = (next: string) => !next || (type === "date" ? validDate(next) : type === "time" ? validTime(next) : validDate(next.slice(0, 10)) && next[10] === "T" && validTime(next.slice(11)));
  const inBounds = (next: string) => !next || ((!minimum || next >= minimum) && (!maximum || next <= maximum));
  const dateAllowed = (day: string) => (!minimum || day >= minimum.slice(0, 10)) && (!maximum || day <= maximum.slice(0, 10)) && (!isDateAllowed || isDateAllowed(day));
  useEffect(() => { if (open && calendar) onCalendarMonthChange?.(month); }, [open, calendar, month, onCalendarMonthChange]);
  useEffect(() => {
    if (value !== undefined && String(value) !== lastEmitted.current) {
      setDraft(String(value));
      lastEmitted.current = String(value);
    }
  }, [value]);
  useEffect(() => {
    const time = type === "time" ? draft : draft.slice(11);
    if (clock && validTime(time)) { setHour(time.slice(0, 2)); setMinute(time.slice(3, 5)); }
  }, [draft, type, clock]);
  useEffect(() => {
    input.current?.setCustomValidity(!formatValid(draft) ? t("Enter a valid date or time.") : !inBounds(draft) ? t("Choose a date or time within the allowed range.") : draft && calendar && !dateAllowed(draft.slice(0, 10)) ? dateUnavailableReason?.(draft.slice(0, 10)) || t("This date is unavailable.") : "");
  }, [draft, type, minimum, maximum, t, isDateAllowed, dateUnavailableReason]);
  useEffect(() => {
    const form = input.current?.form;
    function reset() { setDraft(String(defaultValue ?? "")); setOpen(false); }
    form?.addEventListener("reset", reset); return () => form?.removeEventListener("reset", reset);
  }, [defaultValue]);
  function emit(next: string) {
    setDraft(next);
    emitCanonical(next);
    if (!input.current) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input.current, type === "time" ? next : dateControlDisplay(next));
    input.current.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function emitCanonical(next: string) {
    lastEmitted.current = next;
    if (!canonical.current) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(canonical.current, next);
    canonical.current.dispatchEvent(new Event("input", { bubbles: true }));
    canonical.current.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function chooseDay(day: string) {
    if (!dateAllowed(day)) return;
    setFocusDay(day); setMonth(day.slice(0, 7));
    if (type === "date") { emit(day); setOpen(false); }
    else emit(`${day}T${hour}:${minute}`);
  }
  function moveMonth(count: number) { const date = dayDate(`${month}-01`); date.setUTCMonth(date.getUTCMonth() + count); setMonth(iso(date).slice(0, 7)); }
  function gridKey(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const offsets: Record<string, number> = { ArrowLeft: direction === "RTL" ? 1 : -1, ArrowRight: direction === "RTL" ? -1 : 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(event.key in offsets)) return;
    event.preventDefault(); let next = addDays(day, offsets[event.key]!);
    // Skip disabled dates in the requested direction, keeping keyboard navigation useful.
    for (let attempt = 0; !dateAllowed(next) && attempt < 61; attempt++) next = addDays(next, offsets[event.key]!);
    if (!dateAllowed(next)) return;
    setFocusDay(next); setMonth(next.slice(0, 7));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
  }
  // Closed controls are common in retained form sections and table filters.
  const calendarData = useMemo(() => {
    if (!open || !calendar) return null;
    const resolvedLocale = locale === "und" ? "en" : locale;
    const first = `${month}-01`, start = addDays(first, -(dayDate(first).getUTCDay() + 6) % 7);
    const weekCount = addDays(start, 35).slice(0, 7) === month ? 6 : 5;
    const monthFormat = uiDateTimeFormat(resolvedLocale, { month: "short", timeZone: "UTC" });
    const weekdayFormat = uiDateTimeFormat(resolvedLocale, { weekday: "short", timeZone: "UTC" });
    const dayFormat = uiDateTimeFormat(resolvedLocale, { dateStyle: "full", timeZone: "UTC" });
    return {
      weekCount,
      days: Array.from({ length: weekCount * 7 }, (_, index) => {
        const day = addDays(start, index);
        return { day, label: dayFormat.format(dayDate(day)) };
      }),
      months: Array.from({ length: 12 }, (_, index) => monthFormat.format(new Date(Date.UTC(2026, index, 1)))),
      weekdays: Array.from({ length: 7 }, (_, index) => weekdayFormat.format(dayDate(addDays("2026-10-05", index)))),
      monthLabel: uiDateTimeFormat(resolvedLocale, { month: "long", year: "numeric", timeZone: "UTC" }).format(dayDate(first)),
    };
  }, [open, calendar, month, locale]);
  return <Popover.Root open={open} onOpenChange={(next) => {
    setOpen(next);
    if (next) {
      let day = validDate(draft.slice(0, 10)) ? draft.slice(0, 10) : today();
      if (minimum && validDate(minimum.slice(0, 10)) && day < minimum.slice(0, 10)) day = minimum.slice(0, 10);
      if (maximum && validDate(maximum.slice(0, 10)) && day > maximum.slice(0, 10)) day = maximum.slice(0, 10);
      setFocusDay(day);
      setMonth(day.slice(0, 7));
      input.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    }
  }}>
    <div className="relative min-w-0">
      <input {...props} name={undefined} dir="ltr" id={inputId} ref={input} type="text" inputMode={type === "time" ? "numeric" : "text"} value={type === "time" ? draft : dateControlDisplay(draft)}
        placeholder={props.placeholder ?? (type === "date" ? translateUi("DD-MM-YYYY") : type === "time" ? translateUi("HH:mm") : translateUi("DD-MM-YYYY HH:mm"))}
        className={cn(inputClasses, "pe-11", className)} data-slot="input" data-date-control={type}
        onInput={(event) => props.onInput?.(event)}
        onInputCapture={(event) => {
          const next = parseDateControl(event.currentTarget.value, type) ?? event.currentTarget.value;
          setDraft(next);
          // An incomplete draft remains invalid for submission, but should not
          // clear dependent booking fields until a valid date or explicit clear.
          if (formatValid(next)) {
            lastEmitted.current = next;
            // Capture the typed value before controlled-input restoration in
            // nested dialog roots can put the previous value back.
            emitCanonical(next);
          }
          props.onInputCapture?.(event);
        }}
        onBlur={(event) => {
          // Button-based editors also need an invalid finished draft to reach
          // their validation, rather than submitting the previous valid date.
          const next = parseDateControl(event.target.value, type);
          if (next === null || !formatValid(next)) emitCanonical("");
          props.onBlur?.(event);
        }}
        onClick={() => { if (!open && !props.disabled && !props.readOnly) setOpen(true); }}
        onKeyDown={(event) => { props.onKeyDown?.(event); if (event.key === "ArrowDown" && event.altKey) { event.preventDefault(); setOpen(true); } }} />
      <Popover.Trigger asChild><button type="button" disabled={props.disabled || props.readOnly} aria-label={t(calendar ? "Open calendar" : "Choose time")}
        className="absolute end-1 top-1 flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
        {calendar ? <CalendarDays className="size-4" aria-hidden="true" /> : <Clock className="size-4" aria-hidden="true" />}
      </button></Popover.Trigger>
      <input ref={canonical} name={props.name} disabled={props.disabled} type="text" defaultValue={initial} tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute h-px w-px opacity-0" onInputCapture={(event) => onChange?.(event as unknown as ChangeEvent<HTMLInputElement>)} />
    </div>
    {open && <Popover.Portal>
      <Popover.Content
        align="start"
        side="bottom"
        sideOffset={4}
        collisionPadding={16}
        avoidCollisions={true}
        aria-label={t(calendar ? "Choose date" : "Choose time")}
        onCloseAutoFocus={(event) => { event.preventDefault(); input.current?.focus(); }}
        className={cn(
          "z-[80] max-w-[calc(100vw-1.5rem)] rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95",
          calendar ? "w-[17.5rem]" : "w-56"
        )}
      >
        {calendarData && (
          <>
            <div className="mb-2 flex items-center justify-between gap-1">
              <Button
                size="icon"
                variant="ghost"
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t("Previous month")}
                onClick={() => moveMonth(-1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <div className="flex items-center gap-1.5 min-w-0">
                <Select
                  aria-label={t("Month")}
                  value={month.slice(5)}
                  onChange={(event) => setMonth(`${month.slice(0, 4)}-${event.target.value}`)}
                  className="h-7 w-auto rounded-md border border-input bg-background px-2 py-0 text-xs font-semibold shadow-2xs focus-visible:ring-1"
                >
                  {calendarData.months.map((label, index) => (
                    <option key={index} value={String(index + 1).padStart(2, "0")}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label={t("Year")}
                  value={month.slice(0, 4)}
                  onChange={(event) => setMonth(`${event.target.value}-${month.slice(5)}`)}
                  className="h-7 w-auto rounded-md border border-input bg-background px-2 py-0 text-xs font-semibold shadow-2xs focus-visible:ring-1"
                >
                  {Array.from({ length: 21 }, (_, index) => Number(month.slice(0, 4)) - 10 + index)
                    .filter((year) => year > 0 && year < 10000)
                    .map((year) => (
                      <option key={year} value={String(year).padStart(4, "0")}>
                        {year}
                      </option>
                    ))}
                </Select>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t("Next month")}
                onClick={() => moveMonth(1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            <div ref={grid} role="grid" aria-label={calendarData.monthLabel} className="space-y-0.5">
              <div role="row" className="grid grid-cols-7 mb-0.5">
                {calendarData.weekdays.map((label, index) => (
                  <span
                    role="columnheader"
                    key={index}
                    className="flex h-6 items-center justify-center text-center text-[11px] font-medium text-muted-foreground"
                  >
                    {label}
                  </span>
                ))}
              </div>
              {Array.from({ length: calendarData.weekCount }, (_, week) => (
                <div role="row" key={week} className="grid grid-cols-7">
                  {calendarData.days.slice(week * 7, week * 7 + 7).map(({ day, label }) => {
                    const isCurrentMonth = day.slice(0, 7) === month;
                    const isSelected = draft.slice(0, 10) === day;
                    const isToday = day === today();
                    const allowed = dateAllowed(day);

                    return (
                      <div role="gridcell" aria-selected={isSelected} key={day} className="flex items-center justify-center p-0.5">
                        <button
                          type="button"
                          data-day={day}
                          disabled={!allowed}
                          tabIndex={focusDay === day || !dateAllowed(focusDay) && calendarData.days.find(item => dateAllowed(item.day))?.day === day ? 0 : -1}
                          aria-label={label}
                          title={!allowed ? dateUnavailableReason?.(day) : undefined}
                          aria-current={isToday ? "date" : undefined}
                          onKeyDown={(event) => gridKey(event, day)}
                          onClick={() => chooseDay(day)}
                          className={cn(
                            "flex size-8 max-w-full items-center justify-center rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-20",
                            !isCurrentMonth && "text-muted-foreground/35 hover:text-muted-foreground/60",
                            isCurrentMonth && !isSelected && "text-foreground hover:bg-muted",
                            isDateAllowed && allowed && !isSelected && "bg-primary/10 text-primary",
                            isToday && !isSelected && "font-semibold ring-1 ring-inset ring-primary/40 text-primary",
                            isSelected && "fp-selected-control font-semibold shadow-2xs"
                          )}
                        >
                          {Number(day.slice(8))}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {isDateAllowed && <p role="status" className="mt-2 text-xs text-muted-foreground">{dateAvailabilityLoading ? t("Loading available dates…") : calendarData.days.some(day => day.day.startsWith(month) && dateAllowed(day.day)) ? t("Highlighted dates are available for booking.") : t("No available dates this month.")}</p>}
          </>
        )}

        {clock && (
          <div className={cn("space-y-1.5", calendar && "mt-2 border-t border-border/80 pt-2")}>
            <p className="text-xs font-medium text-foreground">{t("Time")}</p>
            <div className="flex items-center gap-1.5">
              <Select
                aria-label={t("Hour")}
                value={hour}
                onChange={(event) => {
                  setHour(event.target.value);
                  emit(type === "time" ? `${event.target.value}:${minute}` : `${validDate(draft.slice(0, 10)) ? draft.slice(0, 10) : focusDay}T${event.target.value}:${minute}`);
                }}
                className="h-7 text-xs"
              >
                {Array.from({ length: 24 }, (_, index) => (
                  <option key={index} value={String(index).padStart(2, "0")}>
                    {String(index).padStart(2, "0")}
                  </option>
                ))}
              </Select>
              <span aria-hidden="true" className="text-xs font-semibold text-muted-foreground">:</span>
              <Select
                aria-label={t("Minute")}
                value={minute}
                onChange={(event) => {
                  setMinute(event.target.value);
                  emit(type === "time" ? `${hour}:${event.target.value}` : `${validDate(draft.slice(0, 10)) ? draft.slice(0, 10) : focusDay}T${hour}:${event.target.value}`);
                }}
                className="h-7 text-xs"
              >
                {Array.from({ length: 60 }, (_, index) => (
                  <option key={index} value={String(index).padStart(2, "0")}>
                    {String(index).padStart(2, "0")}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-border/80 pt-2 text-xs">
          {calendar && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs font-medium hover:bg-muted"
              disabled={!dateAllowed(today())}
              onClick={() => chooseDay(today())}
            >
              {t("Today")}
            </Button>
          )}
          {!props.required && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                emit("");
                setOpen(false);
              }}
            >
              {t("Clear")}
            </Button>
          )}
          {clock && (
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs font-medium ms-auto"
              onClick={() => {
                emit(type === "time" ? `${hour}:${minute}` : `${focusDay}T${hour}:${minute}`);
                setOpen(false);
              }}
            >
              {t("Done")}
            </Button>
          )}
        </div>
      </Popover.Content>
    </Popover.Portal>}
  </Popover.Root>;
}
