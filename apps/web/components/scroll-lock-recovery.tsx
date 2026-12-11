"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Recovers document scrolling when Radix modals or overlays unmount,
 * navigate, or leave behind orphaned `data-scroll-locked` or `overflow: hidden`.
 */
export function ScrollLockRecovery() {
  const pathname = usePathname();

  useEffect(() => {
    function cleanStaleScrollLock() {
      // Check if any open modal/dialog/sheet/alertdialog currently exists in the DOM
      const hasOpenDialog = Boolean(
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-radix-portal] [role="dialog"], [data-slot="dialog-content"], [data-slot="sheet-content"]'
        )
      );

      if (!hasOpenDialog) {
        if (document.body.hasAttribute("data-scroll-locked")) {
          document.body.removeAttribute("data-scroll-locked");
        }
        if (document.body.style.overflow === "hidden") {
          document.body.style.overflow = "";
        }
        if (document.body.style.pointerEvents === "none") {
          document.body.style.pointerEvents = "";
        }
        if (document.documentElement.style.overflow === "hidden") {
          document.documentElement.style.overflow = "";
        }
        if (document.body.style.marginRight) {
          document.body.style.marginRight = "";
        }
      }
    }

    // 1. Check immediately on mount and route changes
    cleanStaleScrollLock();
    const t1 = setTimeout(cleanStaleScrollLock, 50);
    const t2 = setTimeout(cleanStaleScrollLock, 250);

    // 2. React to DOM mutations when dialogs are unmounted or attributes mutate
    const observer = new MutationObserver(() => {
      cleanStaleScrollLock();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-scroll-locked", "style"],
    });

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      observer.disconnect();
    };
  }, [pathname]);

  return null;
}
