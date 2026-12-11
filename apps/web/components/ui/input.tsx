"use client";
import type { ComponentProps } from "react";
import { DateInput, type DateAvailabilityProps } from "@/components/ui/date-input";

import { cn } from "@/lib/utils";

function Input({ className, type, isDateAllowed, dateUnavailableReason, onCalendarMonthChange, dateAvailabilityLoading, ...props }: ComponentProps<"input"> & DateAvailabilityProps) {
  if (type === "date" || type === "datetime-local" || type === "time") return <DateInput type={type} className={className} {...props} isDateAllowed={isDateAllowed} dateUnavailableReason={dateUnavailableReason} onCalendarMonthChange={onCalendarMonthChange} dateAvailabilityLoading={dateAvailabilityLoading} />;
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
