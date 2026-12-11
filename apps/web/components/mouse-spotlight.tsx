"use client";

import type { PointerEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SpotlightCard({
  children,
  className,
  spotlightColor = "rgba(212, 175, 55, 0.12)",
  borderColor = "rgba(212, 175, 55, 0.45)",
  size = 450,
}: Readonly<{
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
  borderColor?: string;
  size?: number;
}>) {
  function moveSpotlight(event: PointerEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    if (element.dataset["spot"] !== "on") return;
    const rect = element.getBoundingClientRect();
    element.style.setProperty("--mouse-x", String(event.clientX - rect.left) + "px");
    element.style.setProperty("--mouse-y", String(event.clientY - rect.top) + "px");
  }

  return (
    <div
      onPointerEnter={event => {
        if (event.pointerType === "mouse" && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          event.currentTarget.dataset["spot"] = "on";
        }
      }}
      onPointerMove={moveSpotlight}
      onPointerLeave={event => { delete event.currentTarget.dataset["spot"]; }}
      className={cn(
        "group/spotlight relative rounded-2xl border border-border/80 bg-card transition-all duration-300 overflow-hidden",
        className
      )}
    >
      {/* Spotlight Border Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px z-10 rounded-2xl opacity-0 motion-safe:transition-opacity group-data-[spot=on]/spotlight:opacity-100 [@media(hover:none)]:opacity-25"
        style={{
          background: `radial-gradient(${size * 0.75}px circle at var(--mouse-x, 50%) var(--mouse-y, 35%), ${borderColor}, transparent 70%)`,
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
          WebkitMaskComposite: "xor",
          padding: "1px",
        }}
      />

      {/* Surface Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-0 motion-safe:transition-opacity group-data-[spot=on]/spotlight:opacity-100 [@media(hover:none)]:opacity-25"
        style={{
          background: `radial-gradient(${size}px circle at var(--mouse-x, 50%) var(--mouse-y, 35%), ${spotlightColor}, transparent 80%)`,
        }}
      />

      <div className="relative z-10 h-full flex flex-col">{children}</div>
    </div>
  );
}

/**
 * Micro-tilt card: adds a subtle 3D hover response to featured cards and destinations.
 */
export function TiltCard({
  children,
  className,
  maxTilt = 3,
}: Readonly<{
  children: ReactNode;
  className?: string;
  maxTilt?: number;
}>) {
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.dataset["tilt"] !== "on") return;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const rotateX = ((y - centerY) / centerY) * -maxTilt;
    const rotateY = ((x - centerX) / centerX) * maxTilt;
    el.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-3px)`;
  };

  return (
    <div
      onPointerEnter={event => {
        if (event.pointerType === "mouse" && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          event.currentTarget.dataset["tilt"] = "on";
        }
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={event => {
        delete event.currentTarget.dataset["tilt"];
        event.currentTarget.style.removeProperty("transform");
      }}
      className={cn("motion-safe:transition-transform motion-safe:duration-200 ease-out", className)}
    >
      {children}
    </div>
  );
}
