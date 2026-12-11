"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  UserCheck,
  Link2,
  ExternalLink,
  LoaderCircle,
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Check,
  Clock,
  Send,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/access-button";
import { PendingFinancialRequest } from "@/lib/pending-financial-request";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { T, useT } from "@/components/localization-provider";
import { readApiData, fetchApiResponse as fetch, requestErrorMessage } from "@/lib/api-fetch";
import { FormAlert } from "@/components/ui/form-alert";
import { cn } from "@/lib/utils";

export type DisputeAction =
  | "REVIEW"
  | "REQUEST_PARTNER"
  | "RESPOND"
  | "RESOLVE"
  | "REJECT"
  | "REOPEN"
  | "ESCALATE";

export const actionConfigs: Record<
  DisputeAction,
  { label: string; icon: typeof Check }
> = {
  REOPEN: { label: "Reopen Case", icon: Clock },
  ESCALATE: { label: "Request Urgent Review", icon: ShieldAlert },
  REVIEW: { label: "Start Review", icon: Clock },
  REQUEST_PARTNER: { label: "Request Information", icon: Send },
  RESPOND: { label: "Send Reply", icon: Send },
  RESOLVE: { label: "Approve & Resolve Issue", icon: CheckCircle2 },
  REJECT: { label: "Decline Issue", icon: XCircle },
};

export function DisputeCaseControls({
  base,
  id,
  partnerId,
  assignedToUserId,
  correctionLedgerEntryId,
  status,
  allowedActions = [],
  mode = "platform",
  busy: externalBusy = false,
  onAction,
  onSaved,
}: {
  base: string;
  id: string;
  partnerId: string;
  status?: string;
  assignedToUserId?: string | null;
  correctionLedgerEntryId?: string | null;
  allowedActions?: readonly DisputeAction[];
  mode?: "platform" | "partner";
  busy?: boolean;
  onAction?: (
    action: DisputeAction,
    note: string,
    metadata?: {
      resolutionType?: "NO_CORRECTION_NEEDED" | "CORRECTION_LINKED" | "EXTERNAL_ACTION_PENDING" | undefined;
      correctionLedgerEntryId?: string | undefined;
    }
  ) => Promise<boolean | undefined>;
  onSaved: () => Promise<unknown>;
}) {
  const t = useT();
  const request = useRef(new PendingFinancialRequest());
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [entries, setEntries] = useState<{ id: string; label: string }[]>([]);
  const [assignee, setAssignee] = useState(assignedToUserId ?? "");
  const [entry, setEntry] = useState("");
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [resolutionType, setResolutionType] = useState<"NO_CORRECTION_NEEDED" | "CORRECTION_LINKED" | "EXTERNAL_ACTION_PENDING">("NO_CORRECTION_NEEDED");
  const [resolutionCorrectionId, setResolutionCorrectionId] = useState(correctionLedgerEntryId ?? "");
  const [selectedAction, setSelectedAction] = useState<DisputeAction>(
    allowedActions[0] ?? "REVIEW"
  );
  const [internalBusy, setInternalBusy] = useState(false);
  const [error, setError] = useState("");
  const [showLinkSection, setShowLinkSection] = useState(false);

  const canTakeAction = allowedActions.length > 0;
  const canAssign = mode === "platform";
  const [activeTab, setActiveTab] = useState<"action" | "assign">(
    canTakeAction ? "action" : "assign"
  );

  const busy = externalBusy || internalBusy;

  useEffect(() => {
    setAssignee(assignedToUserId ?? "");
  }, [assignedToUserId]);

  useEffect(() => {
    if (allowedActions.length > 0 && !allowedActions.includes(selectedAction)) {
      setSelectedAction(allowedActions[0]!);
    }
  }, [allowedActions, selectedAction]);

  useEffect(() => {
    if (mode !== "platform") return;
    const abort = new AbortController();
    void Promise.all([
      fetch(`${base}/assignees?disputeId=${id}`, { signal: abort.signal }).then(
        readApiData<typeof users>
      ),
      fetch(
        `${base}/corrections?partnerCompanyId=${partnerId}&disputeId=${encodeURIComponent(id)}&search=${encodeURIComponent(
          search
        )}`,
        { signal: abort.signal }
      ).then(readApiData<typeof entries>),
    ])
      .then(([u, e]) => {
        setUsers(u);
        setEntries(e);
      })
      .catch((cause) => {
        if (!abort.signal.aborted)
          setError(
            requestErrorMessage(cause, "Case controls could not be loaded.")
          );
      });
    return () => abort.abort();
  }, [base, id, partnerId, search, mode]);

  async function save(action: "ASSIGN" | "LINK_CORRECTION") {
    const noteToUse = note || actionNote;
    if (noteToUse.trim().length < 10) return;
    setInternalBusy(true);
    setError("");
    try {
      await fetch(`${base}/${id}/actions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          request.current.prepare(`${base}/${id}`, {
            action,
            note: noteToUse.trim(),
            ...(action === "ASSIGN"
              ? { assignedToUserId: assignee || null }
              : { correctionLedgerEntryId: entry }),
          })
        ),
      }).then(readApiData);
      request.current.clear();
      setNote("");
      if (action === "LINK_CORRECTION") {
        setShowLinkSection(false);
      }
      await onSaved();
    } catch (cause) {
      setError(
        requestErrorMessage(
          cause,
          "Case update failed. Reload the case to check its outcome before retrying."
        )
      );
    } finally {
      setInternalBusy(false);
    }
  }

  async function handleExecuteAction() {
    if (!onAction || actionNote.trim().length < 10) return;
    const currentAction = allowedActions.includes(selectedAction)
      ? selectedAction
      : allowedActions[0];
    if (!currentAction) return;

    if (currentAction === "RESOLVE" && mode === "platform") {
      if (resolutionType === "CORRECTION_LINKED" && !resolutionCorrectionId && !correctionLedgerEntryId) {
        setError(t("Select an authorized ledger correction entry to resolve this case with a financial adjustment."));
        return;
      }
      const saved = await onAction(currentAction, actionNote, {
        resolutionType,
        correctionLedgerEntryId: resolutionType === "CORRECTION_LINKED" ? (resolutionCorrectionId || correctionLedgerEntryId || undefined) : undefined,
      });
      if (saved) {
        setActionNote("");
      }
      return;
    }

    const saved = await onAction(currentAction, actionNote);
    if (saved) {
      setActionNote("");
    }
  }

  const currentCfg = actionConfigs[selectedAction] ?? {
    label: selectedAction,
    icon: Check,
  };
  const ActionIcon = currentCfg.icon;

  const showSwitcher = canTakeAction && canAssign;

  return (
    <div className="rounded-2xl border border-border/80 bg-card p-3.5 sm:p-4 space-y-3 text-xs shadow-2xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-border/60">
        <div className="flex items-center gap-2.5">
          <div className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary">
            <SlidersHorizontal className="size-4" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-foreground">
              {mode === "partner" ? <T source="Case Actions" /> : <T source="Case Management" />}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {activeTab === "action" ? (
                mode === "partner" ? (
                  <T source="Send a response or request urgent review for this case." />
                ) : (
                  <T source="Update case status and log notes." />
                )
              ) : (
                <T source="Assign reviewer and manage linked financial adjustments." />
              )}
            </p>
          </div>
        </div>

        {/* Segmented Switcher */}
        {showSwitcher && (
          <div className="flex items-center rounded-xl bg-muted/60 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab("action")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-xs cursor-pointer flex items-center gap-1.5",
                activeTab === "action"
                  ? "bg-background text-foreground shadow-xs font-bold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CheckCircle2 className="size-3.5" />
              <T source="Update Status" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("assign")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-all text-xs cursor-pointer flex items-center gap-1.5",
                activeTab === "assign"
                  ? "bg-background text-foreground shadow-xs font-bold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <UserCheck className="size-3.5" />
              <T source="Assign Team Member" />
            </button>
          </div>
        )}
      </div>

      {error && <FormAlert message={error} onDismiss={() => setError("")} />}

      {/* Mode 1: Status Action */}
      {activeTab === "action" && canTakeAction && (
        <div className="space-y-3">
          {/* Decision B17 Structured Resolution Outcome Selector (Platform Admin resolving dispute) */}
          {selectedAction === "RESOLVE" && mode === "platform" && (
            <div className="space-y-2.5 p-3 rounded-xl bg-muted/40 border border-border/70 text-xs">
              <span className="font-bold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                <T source="Resolution Classification (Decision B17)" />
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setResolutionType("NO_CORRECTION_NEEDED")}
                  className={cn(
                    "p-2.5 rounded-lg border text-start transition-all cursor-pointer space-y-1",
                    resolutionType === "NO_CORRECTION_NEEDED"
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100 font-bold shadow-xs"
                      : "border-border/60 bg-background/50 hover:bg-background text-muted-foreground"
                  )}
                >
                  <p className="text-xs font-bold leading-tight"><T source="No Adjustment Needed" /></p>
                  <p className="text-[10px] leading-relaxed opacity-80"><T source="Records investigated and verified accurate. Zero balance adjustment." /></p>
                </button>

                <button
                  type="button"
                  onClick={() => setResolutionType("CORRECTION_LINKED")}
                  className={cn(
                    "p-2.5 rounded-lg border text-start transition-all cursor-pointer space-y-1",
                    resolutionType === "CORRECTION_LINKED"
                      ? "border-primary bg-primary/10 text-foreground font-bold shadow-xs"
                      : "border-border/60 bg-background/50 hover:bg-background text-muted-foreground"
                  )}
                >
                  <p className="text-xs font-bold leading-tight"><T source="Link Correction Entry" /></p>
                  <p className="text-[10px] leading-relaxed opacity-80"><T source="Valid discrepancy resolved by linking an authorized compensating entry." /></p>
                </button>

                <button
                  type="button"
                  onClick={() => setResolutionType("EXTERNAL_ACTION_PENDING")}
                  className={cn(
                    "p-2.5 rounded-lg border text-start transition-all cursor-pointer space-y-1",
                    resolutionType === "EXTERNAL_ACTION_PENDING"
                      ? "border-amber-500 bg-amber-500/10 text-amber-950 dark:text-amber-100 font-bold shadow-xs"
                      : "border-border/60 bg-background/50 hover:bg-background text-muted-foreground"
                  )}
                >
                  <p className="text-xs font-bold leading-tight"><T source="External Action Pending" /></p>
                  <p className="text-[10px] leading-relaxed opacity-80"><T source="Bank wire or gateway inquiry in progress. Leaves case open under review." /></p>
                </button>
              </div>

              {resolutionType === "CORRECTION_LINKED" && (
                <div className="pt-2 border-t border-border/50 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <Select
                    aria-label={t("Compensating ledger correction")}
                    className="h-8.5 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground flex-1"
                    value={resolutionCorrectionId}
                    onChange={(e) => setResolutionCorrectionId(e.target.value)}
                    disabled={busy}
                  >
                    <option value="">{t("Select authorized compensating ledger entry...")}</option>
                    {entries.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.label}
                      </option>
                    ))}
                  </Select>
                  {entries.length === 0 && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      <T source="No unlinked adjustments found. Create an adjustment in Finance first." />
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="sm:w-52 shrink-0">
            <Select
              aria-label={t("Action")}
              className="w-full h-9.5 rounded-xl border border-input/80 bg-background px-3 text-xs font-semibold shadow-2xs"
              value={allowedActions.includes(selectedAction) ? selectedAction : allowedActions[0]}
              onChange={(e) => setSelectedAction(e.target.value as DisputeAction)}
              disabled={busy}
            >
              {allowedActions.map((item) => (
                <option key={item} value={item}>
                  {t(actionConfigs[item]?.label ?? item)}
                </option>
              ))}
            </Select>
          </div>

          <div className="relative flex-1 min-w-0">
            {(() => {
              const actionPlaceholder =
                selectedAction === "ESCALATE"
                  ? t("Reason for urgent review (min 10 characters)...")
                  : selectedAction === "RESPOND"
                  ? t("Your reply message (min 10 characters)...")
                  : selectedAction === "RESOLVE"
                  ? t("Resolution explanation (min 10 characters)...")
                  : selectedAction === "REJECT"
                  ? t("Reason for declining (min 10 characters)...")
                  : selectedAction === "REOPEN"
                  ? t("Reason for reopening (min 10 characters)...")
                  : selectedAction === "REQUEST_PARTNER"
                  ? t("Information needed from partner (min 10 characters)...")
                  : t("Add a note (min 10 characters)...");
              return (
                <Input
                  aria-label={t("Case Note")}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  maxLength={2000}
                  disabled={busy}
                  placeholder={actionPlaceholder}
                  className="h-9.5 pe-24 text-xs bg-background rounded-xl border-input/80"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && actionNote.trim().length >= 10 && !busy) {
                      e.preventDefault();
                      void handleExecuteAction();
                    }
                  }}
                />
              );
            })()}
            <span
              className={cn(
                "absolute end-3 top-1/2 -translate-y-1/2 text-[10px] font-mono pointer-events-none select-none",
                actionNote.trim().length >= 10
                  ? "text-emerald-600 dark:text-emerald-400 font-bold"
                  : "text-amber-600 dark:text-amber-400"
              )}
            >
              {actionNote.trim().length}<T source="/10 chars min" />
            </span>
          </div>

          <Button
            permission={
              (["RESOLVE", "REJECT", "REVIEW", "REQUEST_PARTNER", "REOPEN"].includes(selectedAction) ||
              (selectedAction === "ESCALATE" && mode === "platform"))
                ? "disputes.resolve"
                : "disputes.edit"
            }
            type="button"
            disabled={busy || actionNote.trim().length < 10 || (selectedAction === "RESOLVE" && mode === "platform" && resolutionType === "CORRECTION_LINKED" && !resolutionCorrectionId && !correctionLedgerEntryId)}
            onClick={() => void handleExecuteAction()}
            className={cn(
              "h-9.5 px-4 text-xs font-semibold gap-1.5 shrink-0 rounded-xl shadow-xs",
              selectedAction === "RESOLVE" && "bg-emerald-600 hover:bg-emerald-700 text-white border-0",
              selectedAction === "REJECT" && "bg-rose-600 hover:bg-rose-700 text-white border-0",
              selectedAction === "REQUEST_PARTNER" && "bg-amber-600 hover:bg-amber-700 text-white border-0",
              selectedAction === "ESCALATE" && "bg-indigo-600 hover:bg-indigo-700 text-white border-0"
            )}
          >
            {busy ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <ActionIcon className="size-3.5" />
            )}
            <span>
              {t(
                actionConfigs[
                  allowedActions.includes(selectedAction) ? selectedAction : allowedActions[0]!
                ]?.label ?? ""
              )}
            </span>
          </Button>
          </div>
        </div>
      )}

      {/* Mode 2: Assign Reviewer */}
      {activeTab === "assign" && canAssign && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="sm:w-52 shrink-0">
            <Select
              aria-label={t("Assigned Admin")}
              className="w-full h-9.5 rounded-xl border border-input/80 bg-background px-3 text-xs font-semibold shadow-2xs"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              disabled={busy || status === "RESOLVED" || status === "REJECTED"}
            >
              <option value="">{t("Unassigned")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="relative flex-1 min-w-0">
            <Input
              aria-label={t("Reason for case update")}
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("Reason for assignment (min 10 chars)...")}
              disabled={busy || status === "RESOLVED" || status === "REJECTED"}
              className="h-9.5 pe-24 text-xs bg-background rounded-xl border-input/80"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && note.trim().length >= 10 && !busy) {
                  e.preventDefault();
                  void save("ASSIGN");
                }
              }}
            />
            <span
              className={cn(
                "absolute end-3 top-1/2 -translate-y-1/2 text-[10px] font-mono pointer-events-none select-none",
                note.trim().length >= 10
                  ? "text-emerald-600 dark:text-emerald-400 font-bold"
                  : "text-amber-600 dark:text-amber-400"
              )}
            >
              {note.trim().length}<T source="/10 chars min" />
            </span>
          </div>

          <Button
            permission="disputes.resolve"
            size="sm"
            aria-label={t("Save assignment")}
            disabled={
              busy ||
              note.trim().length < 10 ||
              status === "RESOLVED" ||
              status === "REJECTED"
            }
            onClick={() => void save("ASSIGN")}
            className="h-9.5 px-4 text-xs font-semibold gap-1.5 shrink-0 rounded-xl shadow-xs"
          >
            {busy ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <UserCheck className="size-3.5" />
            )}
            <span>
              <T source="Save assignment" />
            </span>
          </Button>
        </div>
      )}

      {/* Financial Correction Section (Platform Admin) */}
      {mode === "platform" && (
        <div className="pt-2 border-t border-border/50 text-xs">
          {correctionLedgerEntryId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                <Link2 className="size-3.5" />
                <T source="Linked to Ledger Correction Entry" />
              </span>
              <Link
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                href={`/finance?partnerId=${partnerId}&tab=ledger&entryId=${correctionLedgerEntryId}`}
              >
                <span>
                  <T source="Inspect linked correction" />
                </span>
                <ExternalLink className="size-3" />
              </Link>
            </div>
          ) : !showLinkSection ? (
            <div className="flex items-center justify-between text-[11px] pt-0.5">
              <span className="text-muted-foreground font-medium">
                <T source="Authorized Financial Correction" />
              </span>
              <button
                type="button"
                onClick={() => setShowLinkSection(true)}
                className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline cursor-pointer select-none"
              >
                <Link2 className="size-3" />
                <span>
                  <T source="Link financial correction" />
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-2 p-2.5 rounded-xl bg-muted/30 border border-border/60">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-foreground">
                  <T source="Authorized Financial Correction" />
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowLinkSection(false);
                    setEntry("");
                    setSearch("");
                  }}
                  className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <T source="Cancel" />
                </button>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("Filter financial corrections by memo/ref...")}
                  className="h-8.5 text-xs bg-background flex-1 rounded-lg"
                />
                <Select
                  aria-label={t("Financial correction")}
                  className="h-8.5 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground sm:w-64"
                  value={entry}
                  onChange={(e) => setEntry(e.target.value)}
                  disabled={busy}
                >
                  <option value="">{t("Select a correction entry")}</option>
                  {entries.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </Select>
                <Button
                  permission="disputes.resolve"
                  size="sm"
                  variant="default"
                  aria-label={t("Link financial correction")}
                  disabled={busy || !entry || (note || actionNote).trim().length < 10}
                  onClick={() => void save("LINK_CORRECTION")}
                  className="h-8.5 text-xs font-semibold gap-1.5 shrink-0 rounded-lg"
                >
                  {busy ? (
                    <LoaderCircle className="size-3 animate-spin" />
                  ) : (
                    <Link2 className="size-3" />
                  )}
                  <span>
                    <T source="Link financial correction" />
                  </span>
                </Button>
              </div>
              {(note || actionNote).trim().length < 10 && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                  <T source="Note: Linking a correction requires at least 10 characters in the note field above." />
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
