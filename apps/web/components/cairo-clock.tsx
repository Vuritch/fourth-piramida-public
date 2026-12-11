"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";


import { useEffect, useState } from "react";
import { useLocalization } from "@/components/localization-provider";

/** Keep the one-second clock update inside this small subtree. */
export function CairoClock({ fallback }: Readonly<{ fallback: string }>) {
  const { locale } = useLocalization();
  const [time, setTime] = useState("");

  useEffect(() => {
    const format = uiDateTimeFormat(locale, {
      timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const update = () => setTime(format.format(new Date()));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [locale]);

  return <>{time || fallback}</>;
}
