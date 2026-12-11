"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";
import { CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import { T } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { formatStatementAmount, frozenStatementBalance } from "@/lib/statement-balance";
import type { Detail, Mode } from "@/components/statement-workspace";

export function StatementReconciliationPanel({ statement, mode, onReconcile }: {
  statement: Detail; mode: Mode; onReconcile: () => void;
}) {
  const correction = statement.reconciliation;
  if (correction) {
    return (
      <div className="rounded-2xl border border-border/80 bg-muted/20 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600">
              <CheckCircle2 className="size-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-foreground">
                <T source="Balance Reconciled" />
              </h4>
              <p className="text-[11px] text-muted-foreground">
                {correction.actor.name} · {uiDateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(correction.createdAt))}
              </p>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
            <T source="Reconciliation Adjustment" />
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-background border border-border/60 text-xs">
          <div>
            <span className="text-[10px] font-semibold text-muted-foreground block">
              <T source="Original Ending Balance" />
            </span>
            <span className="font-mono font-bold text-muted-foreground line-through">
              {formatStatementAmount(correction.originalClosingBalance)} {statement.currencyCode}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 block">
              <T source="Corrected Ending Balance" />
            </span>
            <span className="font-mono font-black text-foreground">
              {formatStatementAmount(correction.correctedClosingBalance)} {statement.currencyCode}
            </span>
          </div>
        </div>

        <p className="text-xs text-muted-foreground bg-muted/40 p-2.5 rounded-xl border border-border/40">
          <span className="font-semibold text-foreground"><T source="Reason:" /></span> {correction.reason}
        </p>

        <p className="text-[10px] text-muted-foreground flex items-center gap-1.5">
          <ShieldCheck className="size-3 text-muted-foreground/70" />
          <T source="Original balances and frozen lines are preserved. This correction does not change the ledger." />
        </p>
      </div>
    );
  }

  const corrected = frozenStatementBalance(statement);
  if (!statement.issuedAt || statement.status === "VOIDED" || corrected === formatStatementAmount(statement.closingBalance)) return null;

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2.5 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid size-7 place-items-center rounded-lg bg-amber-500/10 text-amber-600">
            <AlertTriangle className="size-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-foreground">
              <T source="Balance Needs Reconciliation" />
            </h4>
            <p className="text-[11px] text-muted-foreground">
              <T source="Starting balance plus frozen lines" />:{" "}
              <strong className="font-mono text-foreground">{corrected} {statement.currencyCode}</strong>
            </p>
          </div>
        </div>
        {mode === "platform" && (
          <Button size="sm" variant="outline" onClick={onReconcile} className="h-8 text-xs font-semibold gap-1.5 border-amber-500/30 hover:bg-amber-500/10 text-amber-700 dark:text-amber-300">
            <T source="Reconcile Balance" />
          </Button>
        )}
      </div>
    </div>
  );
}
