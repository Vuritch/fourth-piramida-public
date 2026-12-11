"use client";

import { PendingFinancialRequest } from "@/lib/pending-financial-request";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  LoaderCircle,
  Lock,
  MessageSquare,
  Send,
  Users,
  X,
} from "lucide-react";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { cn } from "@/lib/utils";

type Message = Readonly<{
  id: string;
  body: string;
  visibility: "SHARED" | "INTERNAL";
  createdAt: string;
  createdBy: { name: string; role: string | null };
}>;

type Props = Readonly<{
  mode: "partner" | "platform";
  bookingId?: string | undefined;
  statementId?: string | undefined;
  disputeId?: string | undefined;
  highlightMessageId?: string | null | undefined;
}>;

const data = readApiData;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return ((parts[0][0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
}

export function BusinessMessagePanel({ mode, bookingId, statementId, disputeId, highlightMessageId }: Props) {
  const translateUi = useT();
  const sendIdentity = useRef(new PendingFinancialRequest());
  const [latestConversationKey, setLatestConversationKey] = useState<string | null>(null);
  const conversationKey = `${bookingId ?? ""}:${statementId ?? ""}:${disputeId ?? ""}:${highlightMessageId ?? ""}`;
  const focusLinkedMessage = latestConversationKey !== conversationKey;
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const requestSequence = useRef(0);
  type MessagePage = { items: readonly Message[]; nextCursor: string | null };

  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<"SHARED" | "INTERNAL">("SHARED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const base = `/api/${mode}/messages`;
  const query = bookingId
    ? `bookingId=${encodeURIComponent(bookingId)}`
    : statementId
    ? `statementId=${encodeURIComponent(statementId)}`
    : `disputeId=${encodeURIComponent(disputeId ?? "")}`;

  useEffect(() => {
    let active = true;
    ++requestSequence.current;
    setLoading(true);
    setMessages([]);
    setNextCursor(null);
    setBody("");
    setError(null);

    fetch(`${base}?${query}&paged=1&limit=50${highlightMessageId && focusLinkedMessage ? `&focusId=${encodeURIComponent(highlightMessageId)}` : ""}`, { cache: "no-store" })
      .then(data<MessagePage>)
      .then((value) => {
        if (active) {
          setMessages(value.items);
          setNextCursor(value.nextCursor);
          setLoading(false);
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("notifications:changed"));
          }
          setTimeout(() => {
            if (highlightMessageId && focusLinkedMessage) {
              const el = document.getElementById(`message-${highlightMessageId}`);
              if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "center" });
                return;
              }
            }
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
          }, 120);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(requestErrorMessage(cause, "Unable to load messages."));
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [base, query, highlightMessageId, focusLinkedMessage]);

  useEffect(() => {
    if (!highlightMessageId || !focusLinkedMessage || loading) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(`message-${highlightMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [highlightMessageId, focusLinkedMessage, loading, messages]);

  async function loadOlder() {
    if (!nextCursor || loadingOlder) return;
    const sequence = requestSequence.current;
    setLoadingOlder(true);
    try {
      const page = await fetch(
        `${base}?${query}&paged=1&limit=50&cursor=${encodeURIComponent(nextCursor)}`,
        { cache: "no-store" }
      ).then(data<MessagePage>);
      if (sequence !== requestSequence.current) return;
      setMessages((current) => {
        const ids = new Set(current.map((message) => message.id));
        return [...page.items.filter((message) => !ids.has(message.id)), ...current];
      });
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (sequence === requestSequence.current)
        setError(requestErrorMessage(cause, "Unable to load messages."));
    } finally {
      setLoadingOlder(false);
    }
  }

  async function post() {
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const sequence = requestSequence.current;
      const message = await fetch(base, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sendIdentity.current.prepare(base, {
          bookingId: bookingId ?? null,
          statementId: statementId ?? null,
          disputeId: disputeId ?? null,
          visibility: mode === "partner" ? "SHARED" : visibility,
          body: body.trim(),
        })),
      }).then(data<Message>);

      if (sequence !== requestSequence.current) return;
      sendIdentity.current.clear();
      setLatestConversationKey(conversationKey);
      setBody("");
      setMessages((current) => current.some(m=>m.id===message.id) ? current : [...current, message]);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 50);
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to post message."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-sm">
      {/* Partner Communication Badge */}
      {mode === "partner" && (
        <div className="flex items-center justify-end text-[11px] text-muted-foreground pb-1">
          <span className="font-medium text-muted-foreground inline-flex items-center gap-1">
            <Users className="size-3" />
            <T source="Direct to Fourth Piramida" />
          </span>
        </div>
      )}

      {highlightMessageId && focusLinkedMessage && <Button size="sm" variant="outline" onClick={()=>setLatestConversationKey(conversationKey)}><T source="Viewing a linked message. Load latest conversation" /></Button>}
      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/10 p-3 text-xs text-destructive font-medium flex items-center justify-between gap-2 shadow-2xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="size-4 shrink-0 text-destructive" />
            <p className="leading-relaxed break-words">{translateUi(String(error ?? ""))}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded p-0.5 hover:bg-destructive/20 text-destructive/80 hover:text-destructive transition-colors shrink-0"
            aria-label={translateUi("Dismiss error")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CHAT FEED CONTAINER                                                       */}
      {/* ========================================================================= */}
      <div className="space-y-3 rounded-2xl border border-border/80 bg-muted/15 p-4 min-h-[240px] max-h-[420px] overflow-y-auto">
        {/* Load older button */}
        {nextCursor && !loading && (
          <div className="flex justify-center pb-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingOlder}
              onClick={() => void loadOlder()}
              className="h-7 text-xs font-medium rounded-full shadow-2xs gap-1.5"
            >
              {loadingOlder ? (
                <>
                  <LoaderCircle className="size-3 animate-spin" />
                  <T source="Loading…" />
                </>
              ) : (
                <T source="Load older messages" />
              )}
            </Button>
          </div>
        )}

        {/* LOADING SKELETON */}
        {loading ? (
          <div className="space-y-3 py-2 animate-pulse">
            <div className="flex items-start gap-3">
              <div className="size-8 rounded-xl bg-muted-foreground/20 shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-[75%]">
                <div className="h-3 w-28 bg-muted-foreground/20 rounded" />
                <div className="h-14 bg-muted/60 rounded-2xl border border-border/50" />
              </div>
            </div>
            <div className="flex items-start justify-end gap-3">
              <div className="space-y-1.5 flex-1 max-w-[75%] flex flex-col items-end">
                <div className="h-3 w-24 bg-muted-foreground/20 rounded" />
                <div className="h-16 w-full bg-muted/60 rounded-2xl border border-border/50" />
              </div>
              <div className="size-8 rounded-xl bg-muted-foreground/20 shrink-0" />
            </div>
            <div className="flex items-start gap-3">
              <div className="size-8 rounded-xl bg-muted-foreground/20 shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-[65%]">
                <div className="h-3 w-20 bg-muted-foreground/20 rounded" />
                <div className="h-10 bg-muted/60 rounded-2xl border border-border/50" />
              </div>
            </div>
          </div>
        ) : messages.length === 0 ? (
          /* EMPTY STATE */
          <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
            <div className="size-12 rounded-2xl bg-muted/80 grid place-items-center text-muted-foreground shadow-2xs">
              <MessageSquare className="size-5" />
            </div>
            <p className="text-xs font-bold text-foreground">
              <T source="No messages yet." />
            </p>
            <p className="text-[11px] text-muted-foreground max-w-xs leading-relaxed">
              {mode === "platform"
                ? translateUi("Send a message to the partner agency or leave a private internal note for staff.")
                : translateUi("Send an operational question or note directly to the Fourth Piramida operations team.")}
            </p>
          </div>
        ) : (
          /* MESSAGE BUBBLES */
          messages.map((message) => {
            const isInternal = message.visibility === "INTERNAL";
            const isHighlighted = highlightMessageId === message.id;
            const initials = getInitials(message.createdBy.name);
            const formattedDate = uiDateTimeFormat(currentUiLocale(), {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(message.createdAt));
            const isAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(message.createdBy.role ?? "");

            return (
              <div
                key={message.id}
                id={`message-${message.id}`}
                tabIndex={isHighlighted ? -1 : undefined}
                className={cn(
                  "rounded-2xl border p-3.5 space-y-2 text-xs transition-all shadow-2xs",
                  isInternal
                    ? "border-amber-500/35 bg-amber-500/[0.06] text-amber-950 dark:text-amber-100"
                    : isAdmin
                    ? "border-primary/20 bg-card text-card-foreground"
                    : "border-purple-500/25 bg-card text-card-foreground",
                  isHighlighted &&
                    "ring-2 ring-[#d4af37] ring-offset-2 ring-offset-background shadow-md bg-[#d4af37]/10 dark:bg-[#d4af37]/15"
                )}
              >
                {/* Message Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={cn(
                        "size-7 rounded-xl font-bold text-[11px] grid place-items-center shrink-0 border",
                        isInternal
                          ? "bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/30"
                          : isAdmin
                          ? "bg-primary/10 text-primary border-primary/20"
                          : "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20"
                      )}
                      aria-hidden="true"
                    >
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-bold text-foreground truncate">
                          {message.createdBy.name}
                        </p>
                        <span
                          className={cn(
                            "text-[10px] font-semibold px-1.5 py-0.2 rounded border",
                            isAdmin
                              ? "bg-primary/10 text-primary border-primary/20"
                              : "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20"
                          )}
                        >
                          {isAdmin ? <T source="Platform Admin" /> : <T source="Agency Partner" />}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Clock className="size-2.5" />
                        {formattedDate}
                      </p>
                    </div>
                  </div>

                  {/* Visibility Tag & Highlight Tag */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isHighlighted && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#d4af37] text-[#0b1329] shadow-2xs motion-safe:animate-pulse">
                        <Check className="size-2.5" />
                        <T source="Selected" />
                      </span>
                    )}
                    {isInternal ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                        <Lock className="size-2.5" />
                        <T source="Internal Only (Staff)" />
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/60">
                        <Users className="size-2.5" />
                        <T source="Shared with Partner" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Message Body */}
                <p className="whitespace-pre-wrap break-words leading-relaxed text-xs pt-1 font-normal text-foreground/90">
                  {message.body}
                </p>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ========================================================================= */}
      {/* MODERN COMPOSER                                                           */}
      {/* ========================================================================= */}
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        {/* Admin Visibility Segmented Switcher */}
        {mode === "platform" && (
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/50">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <T source="Visibility" />
            </span>
            <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-xl border border-border/60">
              <button
                type="button"
                onClick={() => setVisibility("SHARED")}
                disabled={busy}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer",
                  visibility === "SHARED"
                    ? "bg-background text-foreground shadow-2xs border border-border/40"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Users className="size-3 text-sky-500" />
                <span><T source="Message Partner" /></span>
              </button>
              <button
                type="button"
                onClick={() => setVisibility("INTERNAL")}
                disabled={busy}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer",
                  visibility === "INTERNAL"
                    ? "bg-amber-500/20 text-amber-900 dark:text-amber-200 shadow-2xs border border-amber-500/30"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Lock className="size-3 text-amber-600 dark:text-amber-400" />
                <span><T source="Internal Note" /></span>
              </button>
            </div>
          </div>
        )}

        {/* Textarea */}
        <div className="space-y-1.5">
          <textarea
            id="business-message-composer"
            className={cn(
              "min-h-24 w-full rounded-xl border p-3 text-xs leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 resize-none transition-all",
              visibility === "INTERNAL" && mode === "platform"
                ? "bg-amber-500/[0.03] border-amber-500/30 focus-visible:ring-amber-500"
                : "bg-background border-input focus-visible:ring-primary"
            )}
            placeholder={
              mode === "partner"
                ? translateUi("Type an operational message to Fourth Piramida...")
                : visibility === "INTERNAL"
                ? translateUi("Type a private note for internal staff (partner will not see this)...")
                : translateUi("Type a message to the partner agency...")
            }
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && body.trim() && !busy) {
                event.preventDefault();
                void post();
              }
            }}
            maxLength={5000}
            disabled={busy}
          />
        </div>

        {/* Composer Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="tabular-nums font-mono">
              {body.length} / 5000
            </span>
            <span>•</span>
            <span className="hidden sm:inline">
              <T source="Press ⌘+Enter to send" />
            </span>
          </div>

          <Button permission={statementId ? "statements.respond" : disputeId ? "disputes.edit" : "bookings.messages"}
            type="button"
            disabled={busy || !body.trim()}
            onClick={() => void post()}
            className={cn(
              "h-9 px-4 text-xs font-semibold gap-1.5 shadow-2xs transition-all",
              visibility === "INTERNAL" && mode === "platform"
                ? "bg-amber-600 hover:bg-amber-700 text-white"
                : ""
            )}
          >
            {busy ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Send className="size-3.5" />
            )}
            <span>
              {mode === "partner" ? (
                <T source="Send to Fourth Piramida" />
              ) : visibility === "INTERNAL" ? (
                <T source="Save Internal Note" />
              ) : (
                <T source="Send to Partner" />
              )}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}
