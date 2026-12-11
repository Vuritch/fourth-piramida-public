"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export interface AnimatedTabsProps {
  children: ReactNode;
  activeId: string | number;
  className?: string | undefined;
  gliderClassName?: string | undefined;
}

/**
 * 21st.dev inspired Animated Tabs with butter-smooth sliding background glider.
 * Uses hardware-accelerated transform: translate3d + cubic-bezier easing.
 * Eliminates layout recalculations and re-render jank.
 * Automatically recalibrates on window resize and tab changes.
 */
function enhanceTabChild(child: ReactNode, activeId: string | number): ReactNode {
  if (!isValidElement(child)) return child;
  const childElement = child as ReactElement<{
    "data-tab-id"?: string | number;
    className?: string;
    children?: ReactNode;
    role?: string;
    "aria-pressed"?: boolean | "true" | "false";
    "aria-selected"?: boolean | "true" | "false";
    "data-active"?: boolean;
  }>;

  if (childElement.props["data-tab-id"] !== undefined) {
    const active = String(childElement.props["data-tab-id"]) === String(activeId);
    return cloneElement(childElement, {
      className: cn("fp-tab-trigger relative z-10 transition-colors duration-200", childElement.props.className),
      "data-active": active,
      ...(childElement.props.role === "tab"
        ? { "aria-selected": childElement.props["aria-selected"] ?? active }
        : { "aria-pressed": childElement.props["aria-pressed"] ?? active }),
    });
  }

  if (childElement.props.children && typeof childElement.props.children !== "string") {
    return cloneElement(childElement, {
      className: cn("relative z-10", childElement.props.className),
      children: Children.map(childElement.props.children, (nested) => enhanceTabChild(nested, activeId)),
    } as unknown as Partial<typeof childElement.props>);
  }

  return cloneElement(childElement, {
    className: cn("relative z-10 transition-colors duration-200", childElement.props.className),
  });
}

export function AnimatedTabs({
  children,
  activeId,
  className,
  gliderClassName,
}: AnimatedTabsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gliderStyle, setGliderStyle] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
  });

  const updateGlider = () => {
    const container = containerRef.current;
    if (!container) return;

    const activeEl = container.querySelector<HTMLElement>(
      `[data-tab-id="${CSS.escape(String(activeId))}"]`
    );
    if (!activeEl) return;

    setGliderStyle({
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      ready: true,
    });
  };

  useEffect(() => {
    updateGlider();

    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver(() => {
      updateGlider();
    });

    resizeObserver.observe(container);
    const active = container.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(String(activeId))}"]`);
    if (active) resizeObserver.observe(active);
    const directionObserver = new MutationObserver(updateGlider);
    directionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["dir", "lang"] });
    window.addEventListener("resize", updateGlider);

    return () => {
      resizeObserver.disconnect();
      directionObserver.disconnect();
      window.removeEventListener("resize", updateGlider);
    };
  }, [activeId]);

  return (
    <div
      ref={containerRef}
      data-slot="animated-tabs"
      data-glider-ready={gliderStyle.ready}
      className={cn("relative flex items-center", className)}
    >
      {/* Sliding Glider */}
      {gliderStyle.ready && (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${gliderStyle.left}px, ${gliderStyle.top}px, 0)`,
            width: `${gliderStyle.width}px`,
            height: `${gliderStyle.height}px`,
            willChange: "transform, width",
          }}
          className={cn(
            "pointer-events-none absolute top-0 left-0 z-0 rounded-full transition-[transform,width,height] duration-260 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-none shadow-xs",
            gliderClassName,
            "fp-tab-glider",
            "rounded-full!"
          )}
        />
      )}

      {Children.map(children, (child) => enhanceTabChild(child, activeId))}
    </div>
  );
}
