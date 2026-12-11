import { readApiData } from "@/lib/api-fetch";

export const guideBase = "/api/platform/catalog";
export type Guide = {
  id: string; name: string; contact: string | null; languageCodes: string[]; isActive: boolean; notes: string | null;
  absences: { id: string; startsAt: string; endsAt: string; reason: string }[];
};
export type GuideTour = { id: string; name: string; code: string };
export type GuideAssignment = {
  id: string; productId: string; serviceDate: string; departureLocalTime: string; languageCode: string; guideId: string;
  startsAt: string; endsAt: string; product: { name: string }; guide: { name: string };
};
export type AssignmentDraft = { productId: string; serviceDate: string; departureLocalTime: string; languageCode: string; guideId: string };
export type GuideCoverage = {
  guideLanguageMode: string; configuredLanguages: string[];
  departures: { localTime: string; assignedLanguages: { languageCode: string; guideId: string | null; guideName: string | null; assignmentId: string | null }[]; missingLanguages: string[] }[];
};
export type GuideBatchResult = { serviceDate?: string; productId?: string; departureLocalTime?: string; languageCode?: string; assignmentId?: string; error?: string };

export type LanguageScheduleSummary = {
  languageCode: string;
  unlimited?: boolean;
  patterns: readonly Readonly<{ weekdays: readonly number[]; departureLocalTime: string;
    startDate: string; endDate: string | null; dateCount: number | null }>[];
  totalCount: number;
  weekdays: number[];
  departureTimes: string[];
  firstDate: string | null;
  lastDate: string | null;
  sampleDates: string[];
};

export type GuideScheduleOverview = {
  productId: string;
  guideLanguageMode: string;
  configuredLanguages: string[];
  departures: string[];
  schedules: LanguageScheduleSummary[];
  totalUpcomingAssignments: number;
};

export async function guideData<T>(response: Response): Promise<T> {
  return readApiData<T>(response, "The guide change could not be saved.");
}
export function guideDate(offset = 0) {
  const date = new Date(); date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
