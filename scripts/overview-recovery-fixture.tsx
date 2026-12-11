import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PlatformOverview } from "@/components/platform-overview";
import { LiveNotifications } from "@/components/live-notifications";
import { LocalizationProvider } from "@/components/localization-provider";

const bootstrap = { locale: "en", defaultLocale: "en", direction: "LTR" as const,
  languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true }], messages: {}, templates: [] };
const root = createRoot(document.getElementById("root")!);
root.render(<StrictMode><LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}>
  <LiveNotifications userId="overview-fixture" /><PlatformOverview />
</LocalizationProvider></StrictMode>);
