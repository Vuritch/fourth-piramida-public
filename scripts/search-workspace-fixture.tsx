import { createRoot } from "react-dom/client";
import { LocalizationProvider } from "@/components/localization-provider";
import { QuickSearchDialog } from "@/components/quick-search-dialog";
import { BookingMonthCalendar } from "@/components/booking-month-calendar";
import { SearchWorkspace } from "@/components/search-workspace";

const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark", params.has("dark"));
const bootstrap = { locale: "en", defaultLocale: "en", direction: "LTR" as const,
  languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true }], messages: {}, templates: [] };
createRoot(document.getElementById("root")!).render(
  <LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}>
    {params.has("quick") ? <QuickSearchDialog mode="platform" trigger="both" /> : params.has("calendar") ? <BookingMonthCalendar base="/api/platform/bookings" /> : <SearchWorkspace mode="platform" initialQuery={params.get("q") ?? ""} initialKind={params.get("kind") ?? "ALL"} />}
  </LocalizationProvider>,
);
