"use client";
import { requestErrorMessage } from "@/lib/api-fetch";

import { useAccess } from "@/components/access-provider";
import { hasPermission } from "@fourth-piramida/access";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  KeyRound,
  Languages,
  LoaderCircle,
  Lock,
  ShieldCheck,
  User,
  WalletCards,
} from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollableTabs, type TabItem } from "@/components/ui/scrollable-tabs";
import { T, useT } from "@/components/localization-provider";
import { CairoClock } from "@/components/cairo-clock";
import { toast } from "@/components/ui/toast";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import { useSettingsTab } from "@/lib/use-settings-tab";
import { authClient } from "@/lib/auth-client";

const TwoFactorSettings = dynamic(
  () => import("@/components/two-factor-settings").then((module) => module.TwoFactorSettings),
  { loading: () => <TabLoadingSkeleton type="security" /> }
);
const ActiveSessions = dynamic(
  () => import("@/components/active-sessions").then((module) => module.ActiveSessions),
  { loading: () => <TabLoadingSkeleton type="security" /> }
);
const NotificationPreferences = dynamic(
  () => import("@/components/notification-preferences").then((module) => module.NotificationPreferences),
  { loading: () => <TabLoadingSkeleton type="general" /> }
);
const OperationsMonitor = dynamic(
  () => import("@/components/operations-monitor").then((module) => module.OperationsMonitor),
  { loading: () => <TabLoadingSkeleton type="system" /> }
);

const CommercialFxManagement = dynamic(
  () => import("@/components/commercial-fx-management").then((module) => module.CommercialFxManagement),
  { loading: () => <TabLoadingSkeleton type="pricing" /> }
);
const LanguageManagement = dynamic(
  () => import("@/components/language-management").then((module) => module.LanguageManagement),
  { loading: () => <TabLoadingSkeleton type="localization" /> }
);
const PaymentMethodManagement = dynamic(
  () => import("@/components/payment-method-management").then((module) => module.PaymentMethodManagement),
  { loading: () => <TabLoadingSkeleton type="pricing" /> }
);

export type PlatformAdminUser = Readonly<{
  name: string;
  email: string;
  role: string;
}>;

type SettingsTab =
  | "account"
  | "security"
  | "finance"
  | "localization"
  | "notifications"
  | "system";
const settingsTabs: readonly SettingsTab[] = ["account", "security", "finance", "localization", "notifications", "system"];

function ProfileEditForm({ initialName, email }: { initialName: string; email: string }) {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (busy || !trimmed || trimmed === initialName) return;

    setBusy(true);
    try {
      const result = await authClient.updateUser({ name: trimmed });
      if (result.error) {
        throw new Error(result.error.message || t("Unable to update profile."));
      }
      toast.success(t("Profile details updated successfully."));
      router.refresh();
    } catch (cause) {
      toast.error(requestErrorMessage(cause, t("Unable to update profile.")));
    } finally {
      setBusy(false);
    }
  }

  const hasChanges = name.trim() !== initialName && name.trim().length > 0;

  return (
    <form onSubmit={handleSave} className="space-y-4">

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="profile-display-name" className="text-xs font-semibold text-foreground">
            <T source="Display Name" />
          </label>
          <Input
            id="profile-display-name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
            disabled={busy}
            placeholder={t("Enter your display name")}
            className="h-9.5 text-xs"
          />
          <p className="text-[11px] text-muted-foreground">
            <T source="This name is shown across approvals, audits, and dispatch activity." />
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="profile-email-readonly" className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span><T source="Email Address" /></span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-0.5">
              <Check className="size-3" />
              <T source="Verified" />
            </span>
          </label>
          <Input
            id="profile-email-readonly"
            type="email"
            value={email}
            readOnly
            disabled
            className="h-9.5 text-xs bg-muted/50 cursor-not-allowed opacity-80"
          />
          <p className="text-[11px] text-muted-foreground">
            <T source="Primary login email managed by system authentication." />
          </p>
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <Button
          type="submit"
          disabled={busy || !hasChanges}
          className="h-9 px-4 gap-1.5 text-xs font-semibold shadow-xs"
        >
          {busy ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <Check className="size-3.5" />
          )}
          <span><T source="Save Changes" /></span>
        </Button>
      </div>
    </form>
  );
}

export function PlatformSettingsWorkspace({
  user,
}: {
  user: PlatformAdminUser;
}) {
  const translateUi = useT();

  const access = useAccess();
  const allowedTabs = settingsTabs.filter(tab => !access || access.owner || tab === "finance" ? !access || access.owner || hasPermission(access, "financial_settings.view") : tab === "localization" ? hasPermission(access, "languages.view") : tab === "system" ? hasPermission(access, "operations.view") : true);
  const [activeTab, setActiveTab] = useSettingsTab(allowedTabs, "account");

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  async function handlePasswordChange(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (newPassword.length < 12) {
      toast.error(translateUi("New password must be at least 12 characters long."));
      return;
    }

    if (newPassword !== confirmPassword) {
      toast.error(translateUi("Password confirmation does not match."));
      return;
    }

    setSavingPassword(true);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });

      if (result.error) {
        toast.error(result.error.message || translateUi("Password update failed."));
      } else {
        toast.success(translateUi("Password changed successfully. Other sessions revoked."));
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch (err) {
      toast.error(requestErrorMessage(err, translateUi("Network error.")));
    } finally {
      setSavingPassword(false);
    }
  }

  const tabItems: readonly TabItem<SettingsTab>[] = [
    { id: "account", label: translateUi("Profile & Account"), icon: User },
    { id: "security", label: translateUi("Security & Password"), icon: KeyRound },
    { id: "finance", label: translateUi("Finance & Rates"), icon: Coins, badge: "Core" },
    { id: "localization", label: translateUi("Languages & Content"), icon: Languages },
    { id: "notifications", label: translateUi("Alert Preferences"), icon: Bell },
    { id: "system", label: translateUi("System Health"), icon: Cpu },
  ];

  return (
    <div className="space-y-6" data-admin-theme data-settings-theme>
      {/* Top Header */}
      <PageHeader
        variant="banner"
        eyebrow={translateUi("Platform Administration")}
        title={translateUi("System Settings")}
        description={translateUi(
          "Manage administrator profile, financial rules, multi-currency rates, and UI translations."
        )}
        actions={
          <div className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-card/70 px-3.5 py-1.5 text-xs text-foreground shadow-2xs backdrop-blur-sm">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-semibold tracking-wide flex items-center gap-1.5">
              <span className="text-muted-foreground"><T source="Cairo Desk:" /></span>
              <CairoClock fallback="12:00:00" />
              <span className="text-muted-foreground font-normal"><T source="(Africa/Cairo)" /></span>
            </span>
          </div>
        }
      />

      {/* Modern Responsive Scrollable Tabs with Gradient Cues & Mobile Indicator */}
      <ScrollableTabs
        tabs={tabItems.filter(item => allowedTabs.includes(item.id))}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      {/* TAB 1: Profile & Account Information */}
      {activeTab === "account" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Identity Overview Card */}
            <Card className="border-border/80 shadow-xs lg:col-span-5">
              <CardHeader className="gap-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid size-13 place-items-center rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-primary/5 text-primary font-bold text-xl border border-primary/25 shadow-2xs shrink-0">
                      {user.name ? user.name[0]?.toUpperCase() : <T source={"A"} />}
                    </div>
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <CardTitle className="text-xl font-bold tracking-tight text-foreground">
                        {user.name}
                      </CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">
                        {user.email}
                      </CardDescription>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold px-2.5 py-1 text-xs"
                  >
                    <ShieldCheck className="size-3.5 me-1.5 inline" />
                    <T source="Platform Administrator" />
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-1 text-xs">
                <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 space-y-1">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-primary" />
                    <T source="Access Scope" />
                  </p>
                  <p className="font-bold text-foreground">
                    <T source="Global Root Administrator" />
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="Full privileges across tour catalog, finance, and partner accounts." />
                  </p>
                </div>

                <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 space-y-1">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Clock className="size-3.5 text-primary" />
                    <T source="Operations Hub" />
                  </p>
                  <p className="font-bold text-foreground">
                    <T source="Cairo Central Operations (Africa/Cairo)" />
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="All tour time slots and booking cutoffs sync with Egypt local time." />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Modern Edit Profile Details Form */}
            <Card className="border-border/80 shadow-xs lg:col-span-7">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                  <User className="size-4.5 text-primary" />
                  <span><T source="Edit Profile Details" /></span>
                </CardTitle>
                <CardDescription className="text-xs">
                  <T source="Update your public display name and administrator identity." />
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-1">
                <ProfileEditForm initialName={user.name} email={user.email} />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Security & Credentials */}
      {activeTab === "security" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <TwoFactorSettings />
          <ActiveSessions />
          <div className="grid gap-6 md:grid-cols-3">
            <Card className="md:col-span-2 border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                  <Lock className="size-4 text-primary" />
                  <span><T source="Change Password" /></span>
                </CardTitle>
                <CardDescription className="text-xs">
                  <T source="Rotate your administrator credentials. Minimum 12 characters required." />
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-1">
                <form onSubmit={(e) => void handlePasswordChange(e)} className="space-y-3.5 max-w-lg text-xs">
                  <div className="space-y-1">
                    <label htmlFor="admin-current-password" className="font-semibold text-foreground"><T source="Current Password" /></label>
                    <div className="relative">
                      <Input
                        id="admin-current-password" autoComplete="current-password"
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="h-9.5 text-xs ps-8 rounded-xl"
                      />
                      <Lock className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="admin-new-password" className="font-semibold text-foreground"><T source="New Password (12+ characters)" /></label>
                    <div className="relative">
                      <Input
                        id="admin-new-password" autoComplete="new-password"
                        type="password"
                        required
                        minLength={12}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="h-9.5 text-xs ps-8 rounded-xl"
                      />
                      <Lock className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="admin-confirm-password" className="font-semibold text-foreground"><T source="Confirm New Password" /></label>
                    <div className="relative">
                      <Input
                        id="admin-confirm-password" autoComplete="new-password"
                        type="password"
                        required
                        minLength={12}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="h-9.5 text-xs ps-8 rounded-xl"
                      />
                      <Lock className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
                    className="h-9 text-xs font-semibold gap-1.5 mt-2 rounded-xl shadow-xs"
                  >
                    {savingPassword ? <LoaderCircle className="size-3.5 animate-spin" /> : <Lock className="size-3.5" />}
                    <span><T source="Update Password" /></span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-500" />
                  <span><T source="Session Security" /></span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs pt-1">
                <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-1">
                  <p className="font-semibold text-foreground flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-emerald-500" />
                    <T source="Session Invalidation" />
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source="Updating password automatically terminates active logins across other devices." />
                  </p>
                </div>
                <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-1">
                  <p className="font-semibold text-foreground flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5 text-primary" />
                    <T source="Audit Logging" />
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source="All administrative actions are permanently tracked in the Audit Center." />
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 3: Finance, Currencies & Payment Methods */}
      {activeTab === "finance" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <CommercialFxManagement />
          <PaymentMethodManagement />

          <Card className="border-border/80 shadow-xs">
            <CardHeader className="p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                    <WalletCards className="size-5" />
                  </div>
                  <div className="space-y-0.5">
                    <CardTitle className="text-sm font-bold text-foreground">
                      <T source="Partner Payment Terms & Ledger Settlements" />
                    </CardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      <T source="Settlement schedules, net grace periods, and ledger dues are managed per partner agency in the Financial Ledger." />
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                  <Button asChild variant="outline" size="sm" className="h-8 text-xs font-semibold gap-1.5 rounded-xl">
                    <Link href="/partners">
                      <span><T source="View Partners" /></span>
                      <ArrowRight className="size-3" />
                    </Link>
                  </Button>
                  <Button asChild size="sm" className="h-8 text-xs font-semibold gap-1.5 rounded-xl shadow-2xs">
                    <Link href="/finance">
                      <span><T source="Open Financial Ledger" /></span>
                      <ArrowRight className="size-3" />
                    </Link>
                  </Button>
                </div>
              </div>
            </CardHeader>
          </Card>
        </div>
      )}

      {/* TAB 4: Languages & Localization */}
      {activeTab === "localization" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <LanguageManagement />
        </div>
      )}

      {activeTab === "notifications" && <NotificationPreferences />}
      {activeTab === "system" && <OperationsMonitor />}

    </div>
  );
}
