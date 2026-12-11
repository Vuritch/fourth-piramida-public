import { localizedMetadata } from "@/lib/localization-server";
import { PartnerSettingsWorkspace } from "@/components/partner-settings-workspace";

export const generateMetadata = () => localizedMetadata(
  "Settings",
  "Agency company profile, contact details, currency settlement, and preferences."
);

export default function PartnerSettingsPage() {
  return <PartnerSettingsWorkspace />;
}
