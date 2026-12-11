"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/localization-provider";
export function useSettingsTab<T extends string>(available: readonly T[], fallback: T) {
  const t = useT(), [active, setActive] = useState<T>(fallback);
  const position = useRef(0);
  useEffect(() => {
    const initialPosition: unknown = window.history.state?.fpSettingsPosition;
    position.current = typeof initialPosition === "number" ? initialPosition : 0;
    window.history.replaceState({ ...window.history.state, fpSettingsPosition: position.current }, "");
    const read = () => { const params = new URLSearchParams(window.location.search), tab = params.get("tab") ?? params.get("section"); setActive(available.includes(tab as T) ? tab as T : fallback); };
    const pop = (event: PopStateEvent) => {
      const nextPosition: unknown = event.state?.fpSettingsPosition;
      if (typeof nextPosition === "number" && nextPosition !== position.current && document.querySelector('[data-unsaved="true"]') &&
        !window.confirm(t("You have unsaved changes. Leave this section and discard them?"))) {
        event.stopImmediatePropagation();
        window.history.go(position.current - nextPosition);
        return;
      }
      if (typeof nextPosition === "number") position.current = nextPosition;
      read();
    };
    read(); window.addEventListener("popstate", pop, true);
    return () => window.removeEventListener("popstate", pop, true);
  }, [available, fallback, t]);
  function change(tab: T) {
    if (tab === active) return;
    if (document.querySelector('[data-unsaved="true"]') && !window.confirm(t("You have unsaved changes. Leave this section and discard them?"))) return;
    const url = new URL(window.location.href); url.searchParams.delete("section"); url.searchParams.set("tab", tab);
    position.current++;
    window.history.pushState({ ...window.history.state, fpSettingsPosition: position.current }, "", url); setActive(tab);
  }
  return [active, change] as const;
}
