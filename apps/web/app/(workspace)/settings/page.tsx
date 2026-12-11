import { localizedMetadata } from "@/lib/localization-server";
import { PlatformSettingsWorkspace } from "@/components/platform-settings-workspace";
import { getCurrentSession } from "@/lib/auth-server";

export const generateMetadata = () => localizedMetadata(
  "Settings",
  "System configuration, languages, commercial currencies, and account governance."
);

export default async function SettingsPage() {
  const session = await getCurrentSession();

  return (
    <PlatformSettingsWorkspace
      user={{
        name: session?.user.name ?? "Platform Administrator",
        email: session?.user.email ?? "admin@fourthpiramida.com",
        role: session?.user.role ?? "PLATFORM_ADMIN",
      }}
    />
  );
}
