"use client";

import { ChevronDown, Clock, Languages } from "lucide-react";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { uiDateTimeFormat, languageDisplayName  } from "@/lib/locale-format";

type SchedulePattern = Readonly<{
  weekdays: readonly number[]; departureLocalTime: string;
  startDate: string; endDate: string | null; dateCount: number | null;
}>;
export type TourGuideSchedule = Readonly<{ languageCode: string; patterns: readonly SchedulePattern[] }>;

export function GuideScheduleRow({ pattern, showValidity = true }: Readonly<{ pattern: SchedulePattern; showValidity?: boolean }>) {
  const t = useT(); const { locale } = useLocalization();
  const date = (value: string) => uiDateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z"));
  const weekday = uiDateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const dayNames = new Intl.ListFormat(locale, { style: "short", type: "conjunction" }).format(pattern.weekdays.map((day) => weekday.format(new Date(Date.UTC(2023, 0, 1 + day)))));
  const [hours, minutes] = pattern.departureLocalTime.split(":").map(Number);
  const time = uiDateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1, hours, minutes)));
  const recurring = pattern.startDate !== pattern.endDate;
  return <div className="min-w-0 space-y-1" data-guide-schedule>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="break-words font-medium">{recurring ? pattern.weekdays.length === 7 ? t("Every day") : t("Every {days}", { days: dayNames }) : dayNames}</span>
      <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Clock className="size-3.5 shrink-0" aria-hidden="true" /><time dateTime={pattern.departureLocalTime} className="font-medium text-foreground tabular-nums">{time}</time></span>
    </div>
    {showValidity && <p className="text-xs leading-5 text-muted-foreground"><time dateTime={pattern.startDate}>{date(pattern.startDate)}</time>{pattern.endDate === null ? <> · <span><T source="No end date" /></span></> : recurring && <> – <time dateTime={pattern.endDate}>{date(pattern.endDate)}</time></>}</p>}
  </div>;
}

export function TourGuideAvailability({ schedules }: Readonly<{ schedules: readonly TourGuideSchedule[] }>) {
  const t = useT(); const { locale } = useLocalization();
  const assigned = schedules.filter((schedule) => schedule.patterns.length > 0);
  if (!assigned.length) return null;
  return <section aria-label={t("Guide availability")} className="rounded-2xl border border-border/70 bg-muted/15 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Languages className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><T source="Guide languages" /></h3>
      <span className="text-xs text-muted-foreground"><T source="Tour local time" /></span>
    </div>
    <div className="mt-3 divide-y divide-border/60">
      {assigned.map((schedule) => {
        const language = languageDisplayName(schedule.languageCode, locale, schedule.languageCode);
        return <div key={schedule.languageCode} role="group" aria-label={t("Guide language: {language}", { language })} className="grid min-w-0 gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <div><Badge variant="outline" className="max-w-full whitespace-normal border-primary/15 bg-primary/5 px-3 py-1.5 text-start text-primary">{language}</Badge></div>
          <div className="min-w-0 space-y-3">
            {schedule.patterns.slice(0, 2).map((pattern) => <GuideScheduleRow key={`${pattern.departureLocalTime}/${pattern.startDate}/${pattern.endDate}/${pattern.weekdays}`} pattern={pattern} />)}
            {schedule.patterns.length > 2 && <details className="group">
              <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-1.5 rounded-md py-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                <T source="View {count} more schedules" values={{ count: schedule.patterns.length - 2 }} /><ChevronDown className="size-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="mt-2 space-y-3">{schedule.patterns.slice(2).map((pattern) => <GuideScheduleRow key={`${pattern.departureLocalTime}/${pattern.startDate}/${pattern.endDate}/${pattern.weekdays}`} pattern={pattern} />)}</div>
            </details>}
          </div>
        </div>;
      })}
    </div>
    <p className="mt-3 border-t border-border/60 pt-3 text-xs leading-5 text-muted-foreground"><T source="Choose a date and tour time slot when booking to confirm availability." /></p>
  </section>;
}
