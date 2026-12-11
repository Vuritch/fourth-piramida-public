"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";


import { useEffect, useState } from "react";
import {
  AlertCircle,
  Clock,
  Laptop,
  LogOut,
  Monitor,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { T, useLocalization } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useConfirm } from "@/components/confirmation-provider";

type Session = {
  id: string;
  token: string;
  userAgent?: string | null | undefined;
  createdAt: Date;
  updatedAt: Date;
};

export function ActiveSessions() {
  const { t, locale } = useLocalization();
  const confirm = useConfirm();
  const { data: current } = authClient.useSession();
  const [rows, setRows] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    void authClient
      .listSessions()
      .then((result) => {
        if (cancelled) return;
        if (result.error || !result.data) {
          throw new Error(result.error?.message ?? "Active sessions could not be loaded.");
        }
        setRows(result.data);
      })
      .catch(() => {
        if (!cancelled) {
          const msg = t("Active sessions could not be loaded. Please try again.");
          setError(msg);
          if (revision > 0) {
            toast.error(msg);
          }
        }
      });
    return () => {
      cancelled = true;
    };
  }, [revision, t]);

  async function revoke(row: Session) {
    if (saving || !current || row.id === current.session.id) {
      return;
    }

    const confirmed = await confirm({
      title: t("Sign out device?"),
      message: "Sign out this device? Its next request will require signing in again.",
      confirmLabel: t("Sign out device"),
      destructive: true,
    });

    if (!confirmed) {
      return;
    }
    setSaving(row.id);
    setError(null);
    try {
      const result = await authClient.revokeSession({ token: row.token });
      if (result.error) throw new Error(result.error.message);
      setRows((items) => items?.filter((item) => item.id !== row.id) ?? null);
      toast.success(t("Device signed out successfully."));
    } catch {
      const msg = t("This device could not be signed out. Please try again.");
      toast.error(msg);
    } finally {
      setSaving(null);
    }
  }

  const date = uiDateTimeFormat(locale === "und" ? "en" : locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Card className="border-border/80 shadow-xs overflow-hidden">
      <CardHeader className="pb-3 border-b border-border/70 bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <Laptop className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base font-bold text-foreground">
                <T source="Signed-in devices" />
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                <T source="Review your active sessions and sign out devices you no longer use. This device remains signed in." />
              </CardDescription>
            </div>
          </div>

          {rows && (
            <Badge variant="outline" className="text-xs font-semibold gap-1 text-muted-foreground">
              <span>{rows.length}</span>
              <span><T source="Sessions" /></span>
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pt-4">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(error)}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={saving !== null}
              onClick={() => setRevision((value) => value + 1)}
              className="h-7 text-xs"
            >
              <T source="Retry" />
            </Button>
          </div>
        )}

        {!rows && !error && (
          <div className="space-y-3 py-1">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 rounded-xl border border-border/50 p-3.5"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="size-10 rounded-xl" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-32 rounded" />
                    <Skeleton className="h-3 w-48 rounded" />
                  </div>
                </div>
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
            ))}
          </div>
        )}

        {rows?.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            <T source="No active sessions found." />
          </div>
        )}

        <div className="space-y-2.5">
          {rows?.map((row) => {
            const mobile = /Android|iPhone|iPad/i.test(row.userAgent ?? "");
            const browser = /Edg\//.test(row.userAgent ?? "")
              ? "Microsoft Edge"
              : /Firefox\//.test(row.userAgent ?? "")
              ? "Firefox"
              : /Chrome\//.test(row.userAgent ?? "")
              ? "Chrome"
              : /Safari\//.test(row.userAgent ?? "")
              ? "Safari"
              : t("Browser");
            const thisDevice = row.id === current?.session.id;

            return (
              <div
                key={row.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-all ${
                  thisDevice
                    ? "border-emerald-500/30 bg-emerald-500/[0.03] shadow-2xs"
                    : "border-border/70 bg-card hover:bg-muted/30"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`grid size-9.5 place-items-center rounded-xl border shrink-0 ${
                      thisDevice
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "border-border bg-muted/60 text-muted-foreground"
                    }`}
                  >
                    {mobile ? <Smartphone className="size-4.5" /> : <Monitor className="size-4.5" />}
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-foreground">{browser}</p>
                      {thisDevice && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold gap-1 px-1.5 py-0"
                        >
                          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          <T source="This device" />
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Clock className="size-3 text-muted-foreground/70" />
                      <span>{t("Last active: {time}", { time: date.format(new Date(row.updatedAt)) })}</span>
                    </div>
                  </div>
                </div>

                {!thisDevice && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving !== null || !current}
                    onClick={() => void revoke(row)}
                    className="h-8 text-xs font-semibold gap-1.5 text-destructive hover:bg-destructive/10 hover:border-destructive/40 hover:text-destructive"
                  >
                    {saving === row.id ? (
                      <>
                        <RefreshCw className="size-3 animate-spin" />
                        <span><T source="Signing out…" /></span>
                      </>
                    ) : (
                      <>
                        <LogOut className="size-3" />
                        <span><T source="Sign out device" /></span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
