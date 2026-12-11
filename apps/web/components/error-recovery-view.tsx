"use client";

import { useId, useState, useTransition } from "react";
import { ArrowLeft, Check, ChevronDown, Copy, FileWarning, RefreshCw, RotateCw } from "lucide-react";

// Keep this view independent of application providers, routing and global CSS:
// the root error boundary must be able to use it when those dependencies fail.
export function ErrorRecoveryView({ retry, reference, dashboardHref, t }: Readonly<{
  retry: () => void; reference?: string | undefined; dashboardHref: string; t: (source: string) => string;
}>) {
  const headingId = useId(), [pending, startRetry] = useTransition();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  async function copyReference() {
    if (!reference) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(reference); setCopyState("copied");
    } catch { setCopyState("failed"); }
  }
  return <main className="fp-recovery" aria-labelledby={headingId} data-error-recovery>
    <style>{`
      .fp-recovery{--fp-bg:var(--background,#f8f6f0);--fp-card:var(--card,#fff);--fp-fg:var(--foreground,#0b1329);--fp-muted:var(--muted-foreground,#5a6378);--fp-soft:var(--muted,#f1ede3);--fp-border:var(--border,#e5e0d2);--fp-primary:var(--primary,#0b1329);--fp-on-primary:var(--primary-foreground,#fff);--fp-ring:var(--ring,#856313);box-sizing:border-box;min-block-size:100svh;inline-size:100%;display:grid;place-items:center;padding:40px 20px;background:var(--fp-bg);color:var(--fp-fg);font-family:var(--font-sans,system-ui,sans-serif);text-align:center}
      .dark .fp-recovery{--fp-bg:var(--background,#0b1329);--fp-card:var(--card,#111c36);--fp-fg:var(--foreground,#f4f1e8);--fp-muted:var(--muted-foreground,#a3adc2);--fp-soft:var(--muted,#16223f);--fp-border:var(--border,#24324f);--fp-primary:var(--primary,#d4af37);--fp-on-primary:var(--primary-foreground,#0b1329);--fp-ring:var(--ring,#d4af37)}
      .fp-recovery *{box-sizing:border-box}.fp-recovery svg{inline-size:18px;block-size:18px;flex-shrink:0}
      .fp-recovery-shell{inline-size:100%;max-inline-size:560px;min-inline-size:0}
      .fp-recovery-brand{margin:0 0 24px;font-size:13px;font-weight:650;letter-spacing:.02em;color:var(--fp-muted)}
      .fp-recovery-card{overflow:hidden;background:var(--fp-card);border:1px solid var(--fp-border);border-radius:24px;box-shadow:0 12px 40px #0b132908}
      .fp-recovery-content{padding:36px 32px 28px}.fp-recovery-icon{display:grid;place-items:center;inline-size:64px;block-size:64px;margin:0 auto 24px;border-radius:20px;background:var(--fp-soft);color:var(--fp-fg)}.fp-recovery-icon svg{inline-size:28px;block-size:28px}
      .fp-recovery h1{margin:0;font-size:clamp(23px,4vw,28px);line-height:1.3;font-weight:700;letter-spacing:-.025em;overflow-wrap:anywhere}
      .fp-recovery-body{max-inline-size:390px;margin:14px auto 26px;font-size:14px;line-height:1.8;color:var(--fp-muted)}
      .fp-recovery-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}.fp-recovery-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-block-size:44px;padding:10px 18px;border:1px solid var(--fp-border);border-radius:12px;background:var(--fp-card);color:var(--fp-fg);font:inherit;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;line-height:1.4;transition:background .15s;white-space:normal}
      .fp-recovery-button:hover{background:var(--fp-soft)}.fp-recovery-button:disabled{cursor:wait;opacity:.65}.fp-recovery-primary{border-color:var(--fp-primary);background:var(--fp-primary);color:var(--fp-on-primary)}.fp-recovery-primary:hover{background:var(--fp-primary);filter:brightness(.95)}
      .fp-recovery button:focus-visible,.fp-recovery a:focus-visible,.fp-recovery summary:focus-visible{outline:2px solid var(--fp-ring);outline-offset:4px}
      .fp-recovery-home{display:inline-flex;align-items:center;justify-content:center;gap:7px;margin-block-start:20px;padding:6px 4px;color:var(--fp-muted);font-size:13px;line-height:1.5;text-decoration:none;border-radius:4px}.fp-recovery-home:hover{color:var(--fp-fg);text-decoration:underline}.fp-recovery-home svg{inline-size:15px;block-size:15px}[dir=rtl] .fp-recovery-home svg{transform:rotate(180deg)}
      .fp-recovery-help{border-block-start:1px solid var(--fp-border);text-align:start}.fp-recovery-help summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:17px 24px;font-size:13px;font-weight:600;cursor:pointer;list-style:none}.fp-recovery-help summary::-webkit-details-marker{display:none}.fp-recovery-help[open] summary svg{transform:rotate(180deg)}
      .fp-recovery-support{padding:0 24px 20px}.fp-recovery-support>p{margin:0 0 14px;color:var(--fp-muted);font-size:12px;line-height:1.8}.fp-recovery-reference{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;border:1px solid var(--fp-border);border-radius:12px;padding:12px 14px;background:var(--fp-bg)}.fp-recovery-reference-label{display:block;margin-block-end:5px;font-size:11px;color:var(--fp-muted)}.fp-recovery code{display:block;max-inline-size:100%;font-size:13px;font-family:ui-monospace,monospace;line-height:1.6;overflow-wrap:anywhere;user-select:all}
      .fp-recovery-copy{min-block-size:36px;padding:7px 10px;font-size:12px}.fp-recovery-support .fp-recovery-copy-status{margin:10px 0 0;color:var(--fp-fg)}.fp-recovery-pending{animation:fp-recovery-spin 1s linear infinite}@keyframes fp-recovery-spin{to{transform:rotate(360deg)}}
      @media(max-width:420px){.fp-recovery{padding:28px 16px}.fp-recovery-content{padding:28px 20px 22px}.fp-recovery-actions{flex-direction:column}.fp-recovery-actions .fp-recovery-button{inline-size:100%}.fp-recovery-help summary{padding:16px 20px}.fp-recovery-support{padding:0 20px 20px}.fp-recovery-reference{padding:12px}.fp-recovery-reference>div{min-inline-size:0;max-inline-size:100%}}
      @media(prefers-reduced-motion:reduce){.fp-recovery-pending{animation:none}.fp-recovery-button{transition:none}}
    `}</style>
    <div className="fp-recovery-shell">
      <p className="fp-recovery-brand">{t("Fourth Piramida")}</p>
      <section className="fp-recovery-card">
        <div className="fp-recovery-content">
          <div className="fp-recovery-icon" aria-hidden="true"><FileWarning /></div>
          <h1 id={headingId}>{t("We couldn't load this page")}</h1>
          <p className="fp-recovery-body">{t("Try again in a moment. If the problem continues, reload the page.")}</p>
          <div className="fp-recovery-actions">
            <button type="button" className="fp-recovery-button fp-recovery-primary" onClick={() => startRetry(() => retry())} disabled={pending} aria-busy={pending}>
              <RefreshCw aria-hidden="true" className={pending ? "fp-recovery-pending" : undefined} />{pending ? t("Trying again…") : t("Try again")}
            </button>
            <button type="button" className="fp-recovery-button" onClick={() => window.location.reload()}><RotateCw aria-hidden="true" />{t("Reload page")}</button>
          </div>
          <a className="fp-recovery-home" href={dashboardHref}><ArrowLeft aria-hidden="true" />{t("Return to dashboard")}</a>
        </div>
        <details className="fp-recovery-help">
          <summary>{t("Need help?")}<ChevronDown aria-hidden="true" /></summary>
          <div className="fp-recovery-support">
            <p>{reference ? t("If this keeps happening, share this reference with Fourth Piramida support.") : t("Tell support which page you were opening and what happened.")}</p>
            {reference && <div className="fp-recovery-reference"><div><span className="fp-recovery-reference-label">{t("Support reference")}</span><code dir="ltr">{reference}</code></div>
              <button className="fp-recovery-button fp-recovery-copy" type="button" onClick={copyReference}>{copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copyState === "copied" ? t("Reference copied") : t("Copy reference")}</button>
            </div>}
            <p className="fp-recovery-copy-status" role="status" aria-live="polite">{copyState === "copied" ? t("Reference copied") : copyState === "failed" ? t("Copy didn't work. Select the reference and copy it manually.") : ""}</p>
          </div>
        </details>
      </section>
    </div>
  </main>;
}
