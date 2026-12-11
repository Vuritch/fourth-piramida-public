import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/noto-sans-arabic/wght.css";

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";

import { ThemeProvider } from "@/components/theme-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocalizationProvider, type LocalizationBootstrap } from "@/components/localization-provider";
import { SessionExpiryNotice } from "@/components/session-expiry-notice";
import { ScrollLockRecovery } from "@/components/scroll-lock-recovery";
import { localizationForPage, serverLocalization, translateServer } from "@/lib/localization-server";

import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const bootstrap = await serverLocalization();
  return { title: { default: "Fourth Piramida", template: "%s | Fourth Piramida" },
    description: translateServer("Fourth Piramida B2B tour operations platform.", bootstrap) };
}

type RootLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default async function RootLayout({ children }: RootLayoutProps) {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const cookieLocale = cookieStore.get("fp_locale")?.value ?? null;
  const bootstrap: LocalizationBootstrap | null = await serverLocalization();
  const locale = bootstrap?.locale ?? cookieLocale ?? "und";
  const direction = bootstrap?.direction.toLowerCase() ??
    (cookieStore.get("fp_dir")?.value === "rtl" ? "rtl" : "ltr");
  return (
    <html lang={locale} dir={direction} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: "document.documentElement.classList.add('has-js');",
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <ThemeProvider
          {...(nonce ? { nonce } : {})}
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          disableTransitionOnChange
          storageKey="fourth-piramida-theme"
        >
          <LocalizationProvider initialLocale={locale} initialDirection={direction === "rtl" ? "RTL" : "LTR"} initialBootstrap={localizationForPage(bootstrap, requestHeaders.get("x-fp-page-path"))}>
            <ConfirmationProvider>
              <ToastProvider>
                <TooltipProvider delayDuration={180}>
                  <SessionExpiryNotice />
                  <ScrollLockRecovery />
                  {children}
                </TooltipProvider>
              </ToastProvider>
            </ConfirmationProvider>
          </LocalizationProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
