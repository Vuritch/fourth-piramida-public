"use client";

import { Compass, MapPin, Palmtree, Ship, Sparkles } from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { T, useT } from "@/components/localization-provider";

type AuthHeroPanelProps = Readonly<{
  portalName: string;
  badgeLabel: string;
  title: string;
  subtitle: string;
}>;

const destinations = [
  { label: "Cairo & Giza", icon: MapPin, className: "text-amber-400" },
  { label: "Nile Cruises", icon: Ship, className: "text-sky-400" },
  { label: "Red Sea Resorts", icon: Palmtree, className: "text-emerald-400" },
  { label: "Luxor & Aswan", icon: Compass, className: "text-amber-300" },
];

export function AuthHeroPanel({ portalName, badgeLabel, title, subtitle }: AuthHeroPanelProps) {
  const t = useT();

  return (
    <section className="relative hidden min-h-screen overflow-hidden border-e border-slate-700/40 bg-gradient-to-br from-[#0b1329] via-[#0d1b38] to-[#070e1c] p-8 text-white lg:flex lg:flex-col xl:p-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 size-[28rem] rounded-full bg-[radial-gradient(circle,rgba(212,175,55,0.20)_0%,rgba(212,175,55,0.05)_45%,transparent_70%)] blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-32 size-[32rem] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.22)_0%,rgba(30,58,138,0.08)_50%,transparent_70%)] blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient_to_right,rgba(212,175,55,0.04)_1px,transparent_1px),linear-gradient_to_bottom,rgba(212,175,55,0.04)_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_40%,#000_50%,transparent_100%)] opacity-80"
      />
      <div className="relative">
        <BrandLogo size="lg" portalName={portalName} variant="on-dark" showStatus={false} />
      </div>
      <div className="relative my-auto max-w-xl space-y-6 py-10">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-amber-300">
            <Sparkles className="size-3" aria-hidden="true" />
            {t(badgeLabel)}
          </span>
          <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-4xl">{t(title)}</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-300">{t(subtitle)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {destinations.map(({ label, icon: Icon, className }) => (
            <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-slate-300">
              <Icon aria-hidden="true" className={`size-3 ${className}`} />
              <T source={label} />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
