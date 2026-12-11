"use client";
import { useEffect, useState } from "react";
import { ErrorRecoveryView } from "@/components/error-recovery-view";
import { loadRecoveryLocale, recoveryLocaleTranslator, type RecoveryLocale } from "@/lib/recovery-locale";
// This boundary replaces the root layout and cannot depend on its providers or CSS.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(JSON.stringify({ event: "global_page_error", digest: error.digest ?? null, name: error.name })); }, [error]);
  const [recovery, setRecovery] = useState<RecoveryLocale>({ locale: "en", direction: "LTR", messages: {} }), [dashboardHref, setDashboardHref] = useState("/"), [dark, setDark] = useState(false);
  useEffect(() => {
    const cookie = (name: string) => { try { return decodeURIComponent(document.cookie.split("; ").find(value => value.startsWith(name + "="))?.slice(name.length + 1) ?? ""); } catch { return ""; } };
    try { setRecovery(loadRecoveryLocale(window.localStorage, cookie("fp_locale"), cookie("fp_dir"))); }
    catch { setRecovery(loadRecoveryLocale({ getItem: () => null }, cookie("fp_locale"), cookie("fp_dir"))); }
    setDashboardHref(window.location.pathname.startsWith("/partner") ? "/partner" : "/");
    let theme: string | null = null;
    try { theme = window.localStorage.getItem("fourth-piramida-theme") ?? "light"; } catch { /* Recovery also works without storage access. */ }
    setDark(theme === "dark" || theme === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);
  return <html lang={recovery.locale} dir={recovery.direction.toLowerCase()} className={dark ? "dark" : undefined}><body style={{ margin: 0 }}>
    <ErrorRecoveryView key={error.digest} retry={retry} reference={error.digest} dashboardHref={dashboardHref} t={recoveryLocaleTranslator(recovery)} />
  </body></html>;
}
