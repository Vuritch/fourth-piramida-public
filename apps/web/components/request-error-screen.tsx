"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useLocalization } from "@/components/localization-provider";
import { ErrorRecoveryView } from "@/components/error-recovery-view";
import { recoveryTranslator } from "@/lib/error-recovery-messages";
export function RequestErrorScreen({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const pathname = usePathname(), { locale, t } = useLocalization();
  useEffect(() => { console.error(JSON.stringify({ event: "page_error", digest: error.digest ?? null, name: error.name })); }, [error]);
  return <ErrorRecoveryView key={error.digest} retry={retry} reference={error.digest} dashboardHref={pathname?.startsWith("/partner") ? "/partner" : "/"} t={recoveryTranslator(locale, t)} />;
}
