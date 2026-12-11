"use client";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";

import { useEffect, useState } from "react";

export type AdminLanguage = Readonly<{
  code: string;
  name: string;
  nativeName: string;
  direction: "LTR" | "RTL";
  isEnabled: boolean;
  isDefault: boolean;
  requireBusinessContent: boolean;
}>;

export function useAdminLanguages(): readonly AdminLanguage[] {
  const [languages, setLanguages] = useState<readonly AdminLanguage[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/platform/languages", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Languages unavailable");
        return response.json() as Promise<{ data: AdminLanguage[] }>;
      })
      .then((body) => { if (active) setLanguages(body.data); })
      .catch(() => { if (active) setLanguages([]); });
    return () => { active = false; };
  }, []);
  return languages;
}
