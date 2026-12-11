"use client";
import { PrivateImage, PrivateFileLink } from "./private-file";
import { UploadPhotoTools } from "@/components/upload-photo-tools";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Dialog } from "radix-ui";
import {
  ArrowDown,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  LoaderCircle,
  Maximize2,
  MessageCircle,
  MessageSquare,
  ShieldCheck,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smile,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { hasPermission } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ApiRequestError, requestErrorMessage } from "@/lib/api-fetch";
import { currentUiLocale } from "@/lib/locale-format";
import { liveNotificationsConnected } from "@/components/live-notifications";
import { cn } from "@/lib/utils";

type ReplyTo = {
  id: string;
  sequence: number;
  body: string;
  senderSide: string;
  senderId?: string | undefined;
  sender: { id: string; name: string };
  attachment: { id: string; fileName: string; mimeType: string } | null;
  deletedAt?: string | null | undefined;
  isDeleted?: boolean | undefined;
} | null;

type Message = {
  id: string;
  sequence: number;
  body: string;
  senderId: string;
  senderSide: string;
  sender: { id: string; name: string };
  createdAt: string;
  deletedAt?: string | null | undefined;
  isDeleted?: boolean | undefined;
  canDelete?: boolean | undefined;
  mutationRevision?: number | undefined;
  reactions?: { userId: string; emoji: string }[] | undefined;
  attachment: { id: string; fileName: string; mimeType: string; byteSize: number } | null;
  replyTo?: ReplyTo;
};
type Conversation = {
  id: string;
  name: string;
  unread: number;
  updatedAt: string;
  latest: { body: string; attachment: { fileName: string } | null; createdAt: string; deletedAt?: string | null | undefined; isDeleted?: boolean | undefined } | null;
};
type Inbox = { items: Conversation[]; nextCursor: string | null; totalUnread: number };
type Timeline = {
  revision: number;
  items: Message[];
  hasOlder: boolean;
  hasNewer: boolean;
  latestSequence: number;
  seenThrough: number;
  name: string;
  online: boolean;
  onlineUntil: string | null;
  typingUntil: string | null;
  typing: string[];
};
type Pending = {
  id: string;
  conversationId: string;
  body: string;
  file?: File | undefined;
  replyToId?: string | null | undefined;
  replyToSnippet?: { name: string; text: string } | null | undefined;
  failed: boolean;
};
type Partner = { id: string; legalName: string; displayName: string | null };
type ChatRefresh = "presence" | "read" | "message";
const refreshPriority = { presence: 0, read: 1, message: 2 };

function mergeMessages(current: Message[], incoming: Message[]) {
  const map = new Map<string, Message>();
  for (const m of current) map.set(m.id, m);
  for (const m of incoming) {
    const prev = map.get(m.id);
    if (prev && (prev.mutationRevision ?? 0) > (m.mutationRevision ?? 0)) continue;
    if (prev && (m.deletedAt || m.isDeleted)) {
      map.set(m.id, { ...prev, ...m, isDeleted: true, body: "", attachment: null });
    } else {
      map.set(m.id, m);
    }
  }
  return [...map.values()].sort((a, b) => a.sequence - b.sequence);
}
const emptyInbox: Inbox = { items: [], nextCursor: null, totalUnread: 0 };
const ChatContext = createContext<ReturnType<typeof useChatController> | null>(null);

function useChatController(mode: "platform" | "partner", userId: string) {
  const access = useAccess(),
    pathname = usePathname(),
    router = useRouter();
  const base = `/api/${mode}/chat`,
    href = mode === "partner" ? "/partner/chat" : "/chat";
  const full = pathname === href;
  const canSend = !!access && hasPermission(access, "chat.send");
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [focusId, setFocusId] = useState("");
  const [inbox, setInbox] = useState<Inbox>(emptyInbox),
    [search, setSearch] = useState(""),
    [unread, setUnread] = useState(false);
  const [loadedInboxKey, setLoadedInboxKey] = useState<string | null>(null);
  const [inboxFailure, setInboxFailure] = useState<{ key: string; message: string } | null>(null);
  const inboxKey = `/conversations?search=${encodeURIComponent(search)}&unread=${unread}`;
  const currentInboxKey = useRef(inboxKey);
  currentInboxKey.current = inboxKey;
  const [timeline, setTimeline] = useState<Timeline | null>(null),
    [messages, setMessages] = useState<Message[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({}),
    [pending, setPending] = useState<Pending[]>([]);
  const [attachmentDrafts, setAttachmentDrafts] = useState<Record<string, File | null>>({});
  const [replyDrafts, setReplyDrafts] = useState<Record<string, Message | null>>({});
  const [partners, setPartners] = useState<Partner[]>([]),
    [choosing, setChoosing] = useState(false),
    [partnerSearch, setPartnerSearch] = useState("");
  const [error, setError] = useState<string | null>(null),
    [blocked, setBlocked] = useState(false),
    [loading, setLoading] = useState(false),
    [olderBusy, setOlderBusy] = useState(false);
  const [connected, setConnected] = useState(false),
    [hasNew, setHasNew] = useState(false);
  const selectedRef = useRef(selected),
    messagesRef = useRef(messages),
    nearBottom = useRef(true),
    readThrough = useRef(new Map<string, number>());
  const readPending = useRef(false),
    refreshBusy = useRef(false),
    refreshAgain = useRef<ChatRefresh | null>(null),
    alive = useRef(true);
  const tabId = useRef(""),
    typingAt = useRef(0),
    generation = useRef(0),
    inboxGeneration = useRef(0),
    pendingDraftRef = useRef("");
  const mutationRevision = useRef(0);
  const mutationPending = useRef(new Set<string>());
  selectedRef.current = selected;
  messagesRef.current = messages;
  const active = open || full;

  const report = useCallback((failure: unknown) => {
    if (!alive.current) return;
    setError(requestErrorMessage(failure));
    if (failure instanceof ApiRequestError && [401, 403].includes(failure.status)) {
      setBlocked(true);
      setMessages([]);
      setTimeline(null);
      setInbox(emptyInbox);
      setLoadedInboxKey(null);
      setDrafts({});
      setPending([]);
    }
  }, []);

  const request = useCallback(
    <V,>(path: string, init?: RequestInit) =>
      apiFetch<V>(`${base}${path}`, init, init?.body instanceof Blob ? 90000 : 30000),
    [base],
  );
  const post = useCallback(
    <V,>(path: string, body: unknown) =>
      request<V>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    [request],
  );

  const loadInbox = useCallback(
    async (cursor?: string) => {
      const token = ++inboxGeneration.current;
      const isCurrent = () => alive.current && token === inboxGeneration.current && inboxKey === currentInboxKey.current;
      try {
        const result = await request<Inbox>(`${inboxKey}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
        if (!isCurrent()) return;
        setInbox(old => ({
          ...result,
          items: cursor ? [...new Map([...old.items, ...result.items].map(c => [c.id, c])).values()] : result.items,
        }));
        setLoadedInboxKey(inboxKey);
        setInboxFailure(null);
      } catch (failure) {
        if (!isCurrent()) return;
        if (failure instanceof ApiRequestError && [401, 403].includes(failure.status)) report(failure);
        else setInboxFailure({ key: inboxKey, message: requestErrorMessage(failure) });
      }
    },
    [request, inboxKey, report],
  );

  const loadUnread = useCallback(async () => {
    const token = ++inboxGeneration.current;
    const result = await request<{ totalUnread: number }>("/unread");
    if (alive.current && token === inboxGeneration.current) setInbox(old => ({ ...old, totalUnread: result.totalUnread }));
  }, [request]);

  const choose = useCallback((id: string) => {
    ++generation.current;
    mutationRevision.current = 0;
    selectedRef.current = id;
    messagesRef.current = [];
    nearBottom.current = true;
    setSelected(id);
    setFocusId("");
    setMessages([]);
    setTimeline(null);
    setError(null);
    setHasNew(false);
    setChoosing(false);
    if (pendingDraftRef.current) {
      const pendingText = pendingDraftRef.current;
      pendingDraftRef.current = "";
      setDrafts(old => ({ ...old, [id]: pendingText }));
    }
  }, []);

  const start = useCallback(
    async (partnerCompanyId?: string) => {
      setLoading(true);
      setError(null);
      try {
        const result = await post<{ id: string }>("/conversations", partnerCompanyId ? { partnerCompanyId } : {});
        choose(result.id);
        if (full) router.replace(`${href}?conversationId=${result.id}`);
        await loadInbox();
        return result.id;
      } catch (failure) {
        report(failure);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [post, choose, loadInbox, report, full, href, router],
  );

  const syncChanges = useCallback(async () => {
    const id = selectedRef.current, token = generation.current;
    if (!id) return;
    let more = true;
    while (more) {
      const result = await request<{ items: Message[]; cursor: number; hasMore: boolean }>(`/conversations/${id}/changes?after=${mutationRevision.current}`);
      if (!alive.current || token !== generation.current || selectedRef.current !== id) return;
      const changes = new Map(result.items.map(m => [m.id, m]));
      const next = messagesRef.current.map(m => {
        const update = changes.get(m.id);
        const value = update && (update.mutationRevision ?? 0) >= (m.mutationRevision ?? 0) ? update : m;
        return value.replyTo && changes.get(value.replyTo.id)?.isDeleted
          ? { ...value, replyTo: { ...value.replyTo, isDeleted: true, body: "", attachment: null } } : value;
      });
      messagesRef.current = next; setMessages(next);
      mutationRevision.current = Math.max(mutationRevision.current, result.cursor);
      more = result.hasMore;
    }
  }, [request]);

  const syncTimeline = useCallback(
    async (initial = false, focusId?: string) => {
      const id = selectedRef.current;
      if (!id) return;
      const token = generation.current;
      let after = initial ? undefined : messagesRef.current.at(-1)?.sequence;
      do {
        const result = await request<Timeline>(
          `/conversations/${id}/messages${focusId ? `?focusId=${focusId}` : after !== undefined ? `?after=${after}` : ""}`,
        );
        if (!alive.current || token !== generation.current || id !== selectedRef.current) return;
        const next = initial ? result.items : mergeMessages(messagesRef.current, result.items);
        if (!initial && result.items.length && !nearBottom.current) setHasNew(true);
        messagesRef.current = next;
        setMessages(next);
        setTimeline({ ...result, hasOlder: (next[0]?.sequence ?? 1) > 1 });
        if (initial) mutationRevision.current = Math.max(mutationRevision.current, result.revision);
        else if (result.revision > mutationRevision.current) await syncChanges();
        setError(null);
        if (!result.hasNewer || !result.items.length || focusId) break;
        after = result.items.at(-1)!.sequence;
        initial = false;
      } while (alive.current && document.visibilityState === "visible");
    },
    [request, syncChanges],
  );

  const syncStatus = useCallback(async () => {
    const id = selectedRef.current, token = generation.current;
    if (!id) return;
    const result = await request<Omit<Timeline, "items" | "hasOlder" | "hasNewer" | "latestSequence">>(`/conversations/${id}/status`);
    if (alive.current && token === generation.current && id === selectedRef.current) {
      setTimeline(old => old && { ...old, ...result });
      if (result.revision > mutationRevision.current) await syncChanges();
    }
  }, [request, syncChanges]);

  const openWithDraft = useCallback(
    async (body: string, partnerCompanyId?: string) => {
      setOpen(true);
      let id = selectedRef.current;
      if (!id) {
        setLoading(true);
        setError(null);
        try {
          const result = await post<{ id: string }>("/conversations", partnerCompanyId ? { partnerCompanyId } : {});
          choose(result.id);
          id = result.id;
          if (full) router.replace(`${href}?conversationId=${result.id}`);
          await loadInbox();
          await syncTimeline(true);
        } catch (failure) {
          report(failure);
        } finally {
          setLoading(false);
        }
      } else {
        await syncTimeline(true);
      }
      if (id) {
        setDrafts(old => ({ ...old, [id]: body }));
      }
    },
    [post, choose, full, href, router, loadInbox, syncTimeline, report],
  );

  const refreshRef = useRef<(kind?: ChatRefresh) => void>(() => {});
  refreshRef.current = (kind = "message") => {
    if (blocked || document.visibilityState !== "visible" || kind === "presence" && !active) return;
    if (refreshBusy.current) {
      if (!refreshAgain.current || refreshPriority[kind] > refreshPriority[refreshAgain.current]) refreshAgain.current = kind;
      return;
    }
    refreshBusy.current = true;
    void Promise.all([
      kind === "presence" ? Promise.resolve() : active ? loadInbox() : loadUnread(),
      active ? kind === "message" ? syncTimeline() : syncStatus() : Promise.resolve(),
    ])
      .catch(report)
      .finally(() => {
        refreshBusy.current = false;
        if (refreshAgain.current && alive.current) {
          const next = refreshAgain.current; refreshAgain.current = null;
          refreshRef.current(next);
        }
      });
  };

  useEffect(() => {
    alive.current = true;
    let scheduled: ChatRefresh | null = null;
    const signal = (event?: Event) => {
      const incoming = (event as CustomEvent<{ kind?: string }> | undefined)?.detail?.kind;
      const kind: ChatRefresh = incoming === "presence" || incoming === "read" ? incoming : "message";
      if (!scheduled || refreshPriority[kind] > refreshPriority[scheduled]) scheduled = kind;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { const next = scheduled ?? "message"; scheduled = null; refreshRef.current(next); }, 120);
    };
    let wasConnected = liveNotificationsConnected();
    const connection = () => { const next = liveNotificationsConnected(); setConnected(next); if (next && !wasConnected) signal(); wasConnected = next; };
    const visibility = () => { if (document.visibilityState === "visible") signal(); };
    let timer = window.setTimeout(signal, 0);
    const interval = window.setInterval(() => signal(), 60000);
    for (const event of ["chat:changed", "focus", "online"])
      window.addEventListener(event, signal);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("notifications:connection", connection);
    connection();
    return () => {
      alive.current = false;
      ++generation.current;
      ++inboxGeneration.current;
      clearTimeout(timer);
      clearInterval(interval);
      for (const event of ["chat:changed", "focus", "online"])
        window.removeEventListener(event, signal);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("notifications:connection", connection);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      if (!blocked) void loadInbox().catch(report);
    }, 250);
    return () => clearTimeout(timer);
  }, [loadInbox, blocked, report, active]);

  useEffect(() => {
    if (!active || blocked) return;
    if (mode === "partner" && !selected) {
      void start();
      return;
    }
    if (!selected) return;
    setLoading(true);
    void syncTimeline(!messagesRef.current.length, focusId || undefined)
      .catch(report)
      .finally(() => setLoading(false));
  }, [active, selected, full, focusId, blocked]); // Requests are keyed by selection, never by inbox refreshes.

  useEffect(() => {
    if (!choosing || blocked) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<Partner[]>(`/partners?search=${encodeURIComponent(partnerSearch)}`, { signal: controller.signal })
        .then(setPartners)
        .catch(e => {
          if (!controller.signal.aborted) report(e);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [choosing, partnerSearch, blocked, request, report]);

  useEffect(() => {
    if (!timeline) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (timeline.typingUntil)
      timers.push(
        setTimeout(
          () => setTimeline(old => old && { ...old, typing: [], typingUntil: null }),
          Math.max(0, Date.parse(timeline.typingUntil) - Date.now()),
        ),
      );
    if (timeline.onlineUntil)
      timers.push(
        setTimeout(
          () => setTimeline(old => old && { ...old, online: false, onlineUntil: null }),
          Math.max(0, Date.parse(timeline.onlineUntil) - Date.now()),
        ),
      );
    return () => timers.forEach(clearTimeout);
  }, [timeline?.typingUntil, timeline?.onlineUntil, selected]);

  const presence = useCallback(
    (typing = false) => {
      if (blocked) return;
      if (!tabId.current) tabId.current = crypto.randomUUID();
      void post("/presence", {
        tabId: tabId.current,
        visible: document.visibilityState === "visible",
        ...(active && selectedRef.current ? { conversationId: selectedRef.current } : {}),
        typing,
      }).catch(report);
    },
    [post, active, blocked, report],
  );

  useEffect(() => {
    if (blocked) return;
    const heartbeat = () => presence();
    heartbeat();
    const interval = setInterval(() => { if (document.visibilityState === "visible") heartbeat(); }, 20000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [presence, selected, blocked]);

  const updateDraft = (body: string) => {
    const id = selectedRef.current;
    if (!id) {
      pendingDraftRef.current = body;
      return;
    }
    setDrafts(old => ({ ...old, [id]: body }));
    if (Date.now() - typingAt.current > 2000) {
      typingAt.current = Date.now();
      presence(body.trim().length > 0);
    }
  };

  const send = async (item?: Pending, file?: File) => {
    const id = item?.conversationId ?? selectedRef.current;
    const body = item?.body ?? (file ? "" : drafts[id ?? ""] ?? "").trim();
    if (!id || !canSend || (!body && !file && !item?.file)) return;
    const activeReply = id ? replyDrafts[id] : null;
    const replyToId = item ? item.replyToId : activeReply?.id;
    const replyToSnippet = item ? item.replyToSnippet : activeReply ? {
      name: activeReply.sender.name,
      text: activeReply.body || activeReply.attachment?.fileName || "",
    } : null;
    const operation: Pending = item
      ? { ...item, failed: false }
      : { id: crypto.randomUUID(), conversationId: id, body, ...(file ? { file } : {}), replyToId, replyToSnippet, failed: false };
    if (
      operation.file &&
      (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(operation.file.type) ||
        operation.file.size > 5 * 1024 * 1024 ||
        !operation.file.size)
    ) {
      setError("Upload a PDF, JPEG, PNG, or WebP file up to 5 MB.");
      return;
    }
    setPending(old => [...old.filter(p => p.id !== operation.id), operation]);
    setError(null);
    if (!item && !file) setDrafts(old => ({ ...old, [id]: "" }));
    if (!item) setReplyDrafts(old => ({ ...old, [id]: null }));
    try {
      const message = operation.file
        ? await request<Message>(`/conversations/${id}/attachments`, {
            method: "POST",
            headers: {
              "content-type": operation.file.type,
              "x-file-name": encodeURIComponent(operation.file.name),
              "x-upload-request-id": operation.id,
              ...(operation.replyToId ? { "x-reply-to-id": operation.replyToId } : {}),
            },
            body: operation.file,
          })
        : await post<Message>(`/conversations/${id}/messages`, {
            requestId: operation.id,
            body: operation.body,
            ...(operation.replyToId ? { replyToId: operation.replyToId } : {}),
          });
      if (!alive.current) return;
      setPending(old => old.filter(p => p.id !== operation.id));
      if (selectedRef.current === id) {
        nearBottom.current = true;
        if (message.sequence <= (messagesRef.current.at(-1)?.sequence ?? 0) + 1) {
          const next = mergeMessages(messagesRef.current, [message]);
          messagesRef.current = next;
          setMessages(next);
        }
      }
      presence(false);
      refreshRef.current();
    } catch (failure) {
      setPending(old => old.map(p => (p.id === operation.id ? { ...p, failed: true } : p)));
      report(failure);
    }
  };

  const loadOlder = async () => {
    const id = selectedRef.current,
      first = messagesRef.current[0];
    if (!id || !first) return;
    const token = generation.current;
    setOlderBusy(true);
    try {
      const result = await request<Timeline>(`/conversations/${id}/messages?before=${first.sequence}`);
      if (token !== generation.current) return;
      const next = mergeMessages(messagesRef.current, result.items);
      messagesRef.current = next;
      setMessages(next);
      setTimeline(old => old && { ...old, hasOlder: result.hasOlder });
    } catch (failure) {
      report(failure);
    } finally {
      setOlderBusy(false);
    }
  };

  const markVisible = (sequence: number) => {
    const id = selectedRef.current;
    if (
      !id ||
      readPending.current ||
      blocked ||
      document.visibilityState !== "visible" ||
      !document.hasFocus() ||
      !document.querySelector("[data-chat-panel]")?.contains(document.activeElement) ||
      sequence <= (readThrough.current.get(id) ?? 0)
    )
      return;
    readPending.current = true;
    void post(`/conversations/${id}/read`, { sequence })
      .then(() => {
        readThrough.current.set(id, sequence);
        refreshRef.current();
      })
      .catch(report)
      .finally(() => {
        readPending.current = false;
      });
  };

  const deleteMessage = useCallback(
    async (messageId: string) => {
      const id = selectedRef.current, token = generation.current, key = `delete:${messageId}`;
      if (!id || mutationPending.current.has(key)) return;
      mutationPending.current.add(key);
      try {
        await request(`/conversations/${id}/messages/${encodeURIComponent(messageId)}`, {
          method: "DELETE",
        });
        if (token === generation.current && id === selectedRef.current) await syncChanges();
        void loadInbox().catch(report);
      } catch (failure) {
        if (token === generation.current && id === selectedRef.current) setError(requestErrorMessage(failure));
      } finally { mutationPending.current.delete(key); }
    },
    [request, loadInbox, report, syncChanges],
  );
  const react = useCallback(async (messageId: string, emoji: string | null) => {
    const id = selectedRef.current, token = generation.current, key = `reaction:${messageId}`;
    if (!id || !canSend || mutationPending.current.has(key)) return;
    mutationPending.current.add(key);
    try {
      const result = await post<Message>(`/conversations/${id}/messages/${messageId}/reaction`, { emoji });
      if (token !== generation.current || id !== selectedRef.current) return;
      const next = mergeMessages(messagesRef.current, [result]); messagesRef.current = next; setMessages(next);
    } catch (failure) {
      if (token === generation.current && id === selectedRef.current) setError(requestErrorMessage(failure));
    } finally { mutationPending.current.delete(key); }
  }, [post, canSend]);

  return {
    mode,
    userId,
    href,
    base,
    full,
    active,
    open,
    setOpen,
    selected,
    choose,
    navigate: (id: string) => {
      choose(id);
      if (full) router.replace(`${href}${id ? `?conversationId=${id}` : ""}`);
    },
    focusId,
    setFocusId,
    inbox: loadedInboxKey === inboxKey ? inbox : { ...emptyInbox, totalUnread: inbox.totalUnread },
    inboxLoaded: loadedInboxKey === inboxKey,
    inboxError: inboxFailure?.key === inboxKey ? inboxFailure.message : null,
    search,
    setSearch,
    unread,
    setUnread,
    timeline,
    messages,
    drafts,
    pending,
    partners,
    choosing,
    setChoosing,
    partnerSearch,
    setPartnerSearch,
    error,
    blocked,
    loading,
    olderBusy,
    connected,
    hasNew,
    setHasNew,
    nearBottom,
    canSend,
    selectedAttachment: selected ? attachmentDrafts[selected] ?? null : null,
    setSelectedAttachment: (file: File | null) => { if (selected) setAttachmentDrafts(current => ({ ...current, [selected]: file })); },
    replyingTo: selected ? replyDrafts[selected] ?? null : null,
    setReplyingTo: (message: Message | null) => { if (selected) setReplyDrafts(current => ({ ...current, [selected]: message })); },
    start,
    openWithDraft,
    send,
    deleteMessage,
    react,
    canDelete: (message: Message) =>
      canSend &&
      !message.isDeleted &&
      !message.deletedAt &&
      (mode === "platform" || message.senderSide === "PARTNER") &&
      (message.canDelete ?? Boolean(access?.owner || message.senderId === userId)),
    updateDraft,
    loadOlder,
    markVisible,
    loadInbox,
    refresh: () => {
      if (mode === "partner" && !selected) void start();
      else refreshRef.current();
    },
    router,
  };
}

export function ChatProvider({
  mode,
  userId,
  children,
  enabled = true,
}: {
  mode: "platform" | "partner";
  userId: string;
  children: ReactNode;
  enabled?: boolean;
}) {
  const access = useAccess();
  const allowed =
    enabled &&
    access &&
    !access.suspended &&
    !access.expired &&
    hasPermission(access, "chat.view") &&
    (access.owner || access.bookingScope === "ALL");
  return allowed ? <EnabledChatProvider mode={mode} userId={userId}>{children}</EnabledChatProvider> : children;
}

function EnabledChatProvider({
  mode,
  userId,
  children,
}: {
  mode: "platform" | "partner";
  userId: string;
  children: ReactNode;
}) {
  const chat = useChatController(mode, userId),
    t = useT();
  const { direction } = useLocalization();
  const isRtl = direction === "RTL";
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = matchMedia("(max-width: 639px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return (
    <ChatContext.Provider value={chat}>
      {children}
      {!chat.full && !chat.blocked && (
        <Dialog.Root open={chat.open} onOpenChange={chat.setOpen} modal={mobile}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              className={cn(
                "fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-40 flex h-11 items-center gap-2 rounded-full",
                "bg-white hover:bg-slate-50/90 text-slate-800 border border-slate-200/90 shadow-md shadow-slate-900/6 hover:shadow-lg hover:shadow-slate-900/10",
                "dark:bg-[#1a2747] dark:hover:bg-[#243657] dark:text-[#e9edef] dark:border-[#24324f] dark:shadow-black/40",
                "px-4 text-[13.5px] font-semibold ring-1 ring-black/5 dark:ring-white/10 hover:-translate-y-0.5 active:translate-y-0 active:scale-98 transition-all duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring cursor-pointer group",
                isRtl
                  ? "left-6 right-auto rtl:left-6 rtl:right-auto"
                  : "right-6 left-auto ltr:right-6 ltr:left-auto"
              )}
              aria-label={t("Chat")}
            >
              <MessageCircle className="size-4.5 text-primary transition-transform duration-200 group-hover:scale-108 shrink-0 rtl:scale-x-[-1]" />
              <span className="tracking-tight font-semibold"><T source="Chat" /></span>
              {chat.inbox.totalUnread > 0 && (
                <span
                  className="fp-primary-action relative grid min-w-4.5 h-4.5 place-items-center rounded-full px-1 text-[10.5px] font-bold shadow-xs animate-in zoom-in-75 duration-150"
                  aria-label={t("Unread messages")}
                >
                  <span className="absolute -inset-0.5 rounded-full bg-primary/20 animate-ping opacity-60 pointer-events-none" />
                  <span className="relative">
                    {Math.min(chat.inbox.totalUnread, 99)}
                    {chat.inbox.totalUnread > 99 ? "+" : ""}
                  </span>
                </span>
              )}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Content
              aria-describedby={undefined}
              dir={isRtl ? "rtl" : "ltr"}
              className={cn(
                "fixed inset-0 z-50 flex flex-col overflow-hidden bg-white dark:bg-[#0d1630] text-foreground outline-none",
                "sm:inset-auto sm:bottom-24 sm:h-[min(660px,calc(100dvh-7.5rem))] sm:w-[420px] sm:rounded-3xl sm:border sm:border-slate-200/90 sm:dark:border-[#222e35] sm:shadow-2xl",
                "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-bottom-2 data-[state=open]:slide-in-from-bottom-2 duration-200 ease-out",
                isRtl
                  ? "sm:left-6 sm:right-auto sm:origin-bottom-left rtl:sm:left-6 rtl:sm:right-auto"
                  : "sm:right-6 sm:left-auto sm:origin-bottom-right ltr:sm:right-6 ltr:sm:left-auto"
              )}
              onInteractOutside={event => event.preventDefault()}
            >
              <Dialog.Title className="sr-only">
                <T source="Chat" />
              </Dialog.Title>
              <ChatPanel />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </ChatContext.Provider>
  );
}

export function useChat() {
  return useContext(ChatContext);
}

export function useChatContext() {
  return useContext(ChatContext);
}

export function ChatWorkspacePage({ conversationId = "", messageId = "" }: { conversationId?: string; messageId?: string }) {
  const chat = useContext(ChatContext);
  useEffect(() => {
    if (!chat || !/^[0-9a-f-]{36}$/i.test(conversationId)) return;
    if (chat.selected !== conversationId) chat.choose(conversationId);
    chat.setFocusId(/^[0-9a-f-]{36}$/i.test(messageId) ? messageId : "");
    if (messageId) chat.nearBottom.current = false;
  }, [conversationId, messageId]);
  const t = useT();
  if (!chat)
    return (
      <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        {t("Chat is available to active partners only.")}
      </p>
    );
  return (
    <section className="h-full w-full flex-1 flex flex-col min-h-0 overflow-hidden bg-white dark:bg-[#0d1630]" aria-label={t("Chat")}>
      <ChatPanel expanded />
    </section>
  );
}

function ChatPanel({ expanded = false }: { expanded?: boolean }) {
  const chat = useContext(ChatContext)!,
    t = useT();
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ items: Message[]; nextCursor: number | null; busy: boolean; error: string }>({ items: [], nextCursor: null, busy: false, error: "" });
  const searchGeneration = useRef(0);
  const searchQuery = inChatSearchQuery.trim();
  useEffect(() => {
    const token = ++searchGeneration.current, controller = new AbortController();
    setSearchResults({ items: [], nextCursor: null, busy: false, error: "" });
    if (!inChatSearchOpen || !chat.selected || !searchQuery) return;
    setSearchResults(old => ({ ...old, busy: true }));
    const timer = setTimeout(() => {
      void apiFetch<{ items: Message[]; nextCursor: number | null }>(`${chat.base}/conversations/${chat.selected}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: searchQuery }), signal: controller.signal })
        .then(result => { if (token === searchGeneration.current && !controller.signal.aborted) setSearchResults({ ...result, busy: false, error: "" }); })
        .catch(failure => { if (token === searchGeneration.current && !controller.signal.aborted) setSearchResults(old => ({ ...old, busy: false, error: requestErrorMessage(failure) })); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [chat.base, chat.selected, inChatSearchOpen, searchQuery]);
  const moreSearchResults = async () => {
    if (!searchResults.nextCursor || searchResults.busy || !chat.selected) return;
    const token = searchGeneration.current;
    setSearchResults(old => ({ ...old, busy: true, error: "" }));
    try {
      const result = await apiFetch<{ items: Message[]; nextCursor: number | null }>(`${chat.base}/conversations/${chat.selected}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: searchQuery, before: searchResults.nextCursor }) });
      if (token === searchGeneration.current) setSearchResults(old => ({ ...result, items: [...new Map([...old.items, ...result.items].map(m => [m.id, m])).values()], busy: false, error: "" }));
    } catch (failure) { if (token === searchGeneration.current) setSearchResults(old => ({ ...old, busy: false, error: requestErrorMessage(failure) })); }
  };
  const list = chat.mode === "platform" && (!chat.selected || expanded || chat.choosing);
  const title = chat.mode === "partner" ? t("Fourth Piramida team") : chat.timeline?.name ?? t("Partner conversations");

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-[#0d1630]" data-chat-panel="">
      {/* Modern WhatsApp-style Header */}
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-200/90 dark:border-[#222e35] bg-white dark:bg-[#111c36] px-4 py-3 text-foreground shadow-2xs">
        {chat.selected && chat.mode === "platform" && (
          <button
            type="button"
            className={cn(
              "rounded-lg p-1.5 text-slate-600 dark:text-[#8696a0] hover:bg-slate-100 dark:hover:bg-[#1a2747] hover:text-foreground dark:hover:text-[#e9edef] transition-colors cursor-pointer",
              expanded && "md:hidden"
            )}
            aria-label={t("Back to conversations")}
            onClick={() => {
              chat.navigate("");
            }}
          >
            <ArrowLeft className="size-4 rtl:rotate-180" />
          </button>
        )}
        <div className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#0b1329]/10 text-[#0b1329] dark:bg-[#1a2747] dark:text-[#d4af37] border border-[#0b1329]/15 dark:border-[#24324f] shadow-2xs font-bold text-xs">
          {chat.selected && chat.timeline?.name ? (
            chat.timeline.name.slice(0, 2).toUpperCase()
          ) : (
            <MessageCircle className="size-5" />
          )}
          {chat.mode === "platform" && chat.timeline && chat.selected && chat.timeline.online && (
            <span className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-[#0b1329]/50 ring-2 ring-white dark:ring-[#111c36]" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-[#e9edef]">
            {chat.selected ? title : t("Partner conversations")}
          </h2>
          {chat.mode === "platform" && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {chat.timeline && chat.selected ? (
                chat.timeline.online ? (
                  <span className="flex items-center gap-1.5 text-[#0b1329] dark:text-[#e6c55a] font-semibold">
                    <span className="size-1.5 rounded-full bg-[#0b1329]/50 inline-block animate-pulse" />
                    <span>{t("Online")}</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-[#8696a0] font-medium">
                    <span className="size-1.5 rounded-full bg-slate-400/80 dark:bg-zinc-500 inline-block" />
                    <span>{t("Offline — leave a message")}</span>
                  </span>
                )
              ) : (
                <span className="text-slate-600 dark:text-[#8696a0]">{t("Live conversations with partners")}</span>
              )}
            </div>
          )}
        </div>
        {chat.selected && (
          <button
            type="button"
            className={cn(
              "rounded-lg p-1.5 transition-colors cursor-pointer",
              inChatSearchOpen
                ? "fp-selected-control"
                : "text-slate-600 dark:text-[#8696a0] hover:bg-slate-100 dark:hover:bg-[#1a2747] hover:text-foreground dark:hover:text-[#e9edef]",
            )}
            aria-label={t("Search in conversation")}
            title={t("Search in conversation")}
            onClick={() => setInChatSearchOpen(o => !o)}
          >
            <Search className="size-4" />
          </button>
        )}
        {!expanded && (
          <Link
            className="rounded-lg p-1.5 text-slate-600 dark:text-[#8696a0] hover:bg-slate-100 dark:hover:bg-[#1a2747] hover:text-foreground dark:hover:text-[#e9edef] transition-colors"
            href={`${chat.href}${chat.selected ? `?conversationId=${chat.selected}` : ""}`}
            aria-label={t("Expand chat")}
          >
            <Maximize2 className="size-4" />
          </Link>
        )}
        {!expanded && (
          <button
            type="button"
            className="rounded-lg p-1.5 text-slate-600 dark:text-[#8696a0] hover:bg-slate-100 dark:hover:bg-[#1a2747] hover:text-foreground dark:hover:text-[#e9edef] transition-colors cursor-pointer"
            aria-label={t("Minimize chat")}
            onClick={() => {
              chat.setOpen(false);
            }}
          >
            <X className="size-4" />
          </button>
        )}
      </header>

      {inChatSearchOpen && chat.selected && (
        <div className="border-b border-slate-200/80 dark:border-[#222e35] bg-slate-50/80 dark:bg-[#111c36] px-3.5 py-2 animate-in slide-in-from-top-1 duration-150 backdrop-blur-xs">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 dark:border-[#24324f] bg-white dark:bg-[#1a2747] px-3 py-1.5 shadow-2xs">
            <Search className="size-3.5 text-slate-400 dark:text-[#8696a0] shrink-0" />
            <input
              type="text"
              className="flex-1 bg-transparent text-xs text-foreground dark:text-[#e9edef] placeholder:text-slate-400 dark:placeholder:text-[#8696a0] outline-none"
              placeholder={t("Search in this conversation…")}
              aria-label={t("Search in conversation")}
              maxLength={200}
              value={inChatSearchQuery}
              onChange={e => setInChatSearchQuery(e.target.value)}
              autoFocus
            />
            {inChatSearchQuery && (
              <button
                type="button"
                className="text-[11px] font-semibold text-slate-500 hover:text-[#0b1329] dark:text-[#8696a0] dark:hover:text-[#e6c55a] cursor-pointer"
                onClick={() => setInChatSearchQuery("")}
              >
                <T source="Clear" />
              </button>
            )}
            <button
              type="button"
              className="rounded-lg p-0.5 text-slate-400 hover:text-foreground hover:bg-slate-100 dark:text-[#8696a0] dark:hover:text-[#e9edef] dark:hover:bg-[#243657] transition-colors cursor-pointer"
              onClick={() => {
                setInChatSearchOpen(false);
                setInChatSearchQuery("");
              }}
              aria-label={t("Close search")}
            >
              <X className="size-3.5" />
            </button>
          </div>
          {searchQuery && <div role="region" className="mt-2 max-h-52 overflow-y-auto" aria-label={t("Message search results")} aria-busy={searchResults.busy}>
            {searchResults.error && <p role="alert" className="p-2 text-xs text-destructive">{t(searchResults.error)}</p>}
            {!searchResults.busy && !searchResults.error && !searchResults.items.length && <p role="status" className="p-2 text-xs text-muted-foreground"><T source="No matching messages." /></p>}
            {searchResults.items.map(message => <button key={message.id} type="button" className="block w-full rounded-lg p-2 text-start text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { chat.nearBottom.current = false; chat.setFocusId(message.id); setInChatSearchOpen(false); }}>
              <span className="font-semibold">{message.sender.name}</span><span className="ms-2 text-muted-foreground">{new Date(message.createdAt).toLocaleString(currentUiLocale())}</span>
              <span className="mt-1 block truncate" dir="auto">{message.body || message.attachment?.fileName}</span>
            </button>)}
            {searchResults.nextCursor && <button type="button" disabled={searchResults.busy} className="p-2 text-xs font-semibold" onClick={() => void moreSearchResults()}><T source="Load more results" /></button>}
            {searchResults.busy && <p role="status" className="p-2 text-xs text-muted-foreground"><T source="Searching messages…" /></p>}
          </div>}
        </div>
      )}

      {!chat.connected && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-500/20 bg-amber-50/60 dark:bg-amber-950/20 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300 font-medium" role="status">
          <LoaderCircle className="size-3.5 animate-spin" />
          <T source="Reconnecting — messages will update automatically" />
        </div>
      )}

      {chat.error && (
        <div role="alert" className="flex items-center gap-2.5 border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-xs text-destructive font-medium">
          <span className="flex-1">{t(chat.error)}</span>
          {!chat.blocked && (
            <button
              type="button"
              className="rounded-md p-1 hover:bg-destructive/20 transition-colors cursor-pointer"
              aria-label={t("Refresh chat")}
              onClick={chat.refresh}
            >
              <RefreshCw className="size-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {list && !chat.blocked && (
          <aside
            className={cn(
              "flex min-h-0 flex-col border-e border-slate-200/90 dark:border-[#222e35] bg-white dark:bg-[#0d1630]",
              expanded && chat.selected ? "hidden w-80 md:w-80 lg:w-[22rem] xl:w-[25rem] 2xl:w-[27rem] shrink-0 md:flex" : "w-full",
              expanded && !chat.selected && "md:w-80 lg:w-[22rem] xl:w-[25rem] 2xl:w-[27rem] shrink-0",
            )}
          >
            <div className="space-y-2 border-b border-slate-200/90 dark:border-[#222e35] p-3">
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-slate-400 dark:text-[#8696a0]" />
                  <input
                    className="w-full rounded-2xl border border-slate-200/80 dark:border-[#24324f] bg-slate-100/70 dark:bg-[#1a2747] ps-9 pe-8 py-2 text-xs text-foreground dark:text-[#e9edef] placeholder:text-slate-500 dark:placeholder:text-[#8696a0] focus:bg-white dark:focus:bg-[#1a2747] focus:border-ring focus:ring-2 focus:ring-ring/15 outline-none transition-all"
                    aria-label={t(chat.choosing ? "Search active partners" : "Search conversations")}
                    placeholder={t(chat.choosing ? "Search active partners" : "Search conversations")}
                    value={chat.choosing ? chat.partnerSearch : chat.search}
                    onChange={e => (chat.choosing ? chat.setPartnerSearch(e.target.value) : chat.setSearch(e.target.value))}
                  />
                  {(chat.choosing ? chat.partnerSearch : chat.search) && (
                    <button
                      type="button"
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-foreground dark:text-[#8696a0] dark:hover:text-[#e9edef] cursor-pointer"
                      onClick={() => (chat.choosing ? chat.setPartnerSearch("") : chat.setSearch(""))}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                {chat.canSend && (
                  <button
                    type="button"
                    className="rounded-2xl fp-primary-action p-2 shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
                    aria-label={t(chat.choosing ? "Back to conversations" : "New chat")}
                    onClick={() => chat.setChoosing(!chat.choosing)}
                  >
                    {chat.choosing ? <X className="size-4" /> : <Plus className="size-4" />}
                  </button>
                )}
              </div>
              {!chat.choosing && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition-all cursor-pointer",
                      !chat.unread
                        ? "fp-selected-control shadow-2xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-[#1a2747] dark:text-[#8696a0] dark:hover:bg-[#243657] dark:hover:text-[#e9edef]",
                    )}
                    onClick={() => chat.setUnread(false)}
                  >
                    <T source="All" />
                  </button>
                  <label
                    className={cn(
                      "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all cursor-pointer select-none",
                      chat.unread
                        ? "fp-selected-control shadow-2xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-[#1a2747] dark:text-[#8696a0] dark:hover:bg-[#243657] dark:hover:text-[#e9edef]",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={chat.unread}
                      onChange={e => chat.setUnread(e.target.checked)}
                      className="sr-only"
                    />
                    <T source="Unread only" />
                    {chat.inbox.totalUnread > 0 && (
                      <span
                        className={cn(
                          "grid size-4 place-items-center rounded-full text-[10px] font-bold",
                          chat.unread ? "fp-selected-badge" : "bg-action text-action-foreground",
                        )}
                      >
                        {chat.inbox.totalUnread}
                      </span>
                    )}
                  </label>
                </div>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto" data-lenis-prevent="">
              {!chat.choosing && chat.inboxError && (
                <div role="alert" className="space-y-2 border-b px-4 py-3 text-sm text-destructive">
                  <p>{t(chat.inboxError)}</p>
                  {chat.inboxLoaded && <p><T source="Showing the last loaded results." /></p>}
                  <button type="button" className="font-medium underline" onClick={() => void chat.loadInbox()}>
                    <T source="Retry" />
                  </button>
                </div>
              )}
              {chat.choosing ? (
                chat.partners.length ? (
                  chat.partners.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={chat.loading}
                      className="flex w-full items-center gap-3 border-b border-slate-200/60 dark:border-[#222e35] px-4 py-3 text-start text-sm hover:bg-slate-50 dark:hover:bg-[#1a2747] transition-colors disabled:opacity-50 cursor-pointer"
                      onClick={() => void chat.start(p.id)}
                    >
                      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700 dark:bg-[#1a2747] dark:text-[#8696a0] font-semibold text-xs border border-slate-200/80 dark:border-[#24324f]">
                        {(p.displayName || p.legalName).slice(0, 2).toUpperCase()}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-[#e9edef] truncate">{p.displayName || p.legalName}</span>
                    </button>
                  ))
                ) : (
                  <p className="p-6 text-center text-sm text-muted-foreground dark:text-[#8696a0]">
                    <T source="No active partners found" />
                  </p>
                )
              ) : chat.inbox.items.length ? (
                chat.inbox.items.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className={cn(
                      "flex w-full items-start gap-3 border-b border-slate-200/60 dark:border-[#222e35] p-3.5 text-start transition-all duration-150 cursor-pointer",
                      chat.selected === c.id
                        ? "bg-[#0b1329]/5 dark:bg-[#d4af37]/15 border-s-3 border-s-[#0b1329] dark:border-s-[#d4af37] shadow-2xs"
                        : "hover:bg-slate-50 dark:hover:bg-[#111c36]",
                    )}
                    onClick={() => chat.navigate(c.id)}
                  >
                    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#0b1329]/10 to-[#0b1329]/5 dark:from-[#1a2747] dark:to-[#243657] font-bold text-[#0b1329] dark:text-[#d4af37] text-xs shadow-2xs border border-[#0b1329]/15 dark:border-[#24324f]">
                      {c.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-[#e9edef]">{c.name}</span>
                        <time className="shrink-0 text-[10.5px] text-slate-600 dark:text-[#8696a0]">
                          {formatConversationTime(c.latest?.createdAt ?? c.updatedAt)}
                        </time>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-slate-600 dark:text-[#8696a0]">
                          {c.latest?.isDeleted || (c.latest && !c.latest.body && !c.latest.attachment) ? (
                            <span className="italic flex items-center gap-1 text-slate-500 dark:text-[#8696a0]">
                              <Ban className="size-3 shrink-0 opacity-70" />
                              <T source="This message was deleted" />
                            </span>
                          ) : (
                            c.latest?.body || c.latest?.attachment?.fileName || t("Start a conversation")
                          )}
                        </span>
                        {c.unread > 0 && (
                          <span className="shrink-0 rounded-full fp-primary-action font-bold px-2 py-0.5 text-[11px] shadow-2xs">
                            {c.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                ))
              ) : chat.inboxError ? null : !chat.inboxLoaded ? (
                <div>
                  <p role="status" className="sr-only"><T source="Loading conversations…" /></p>
                  <div aria-hidden="true">
                    {[0, 1, 2, 3].map(index => (
                      <div key={index} className="flex items-center gap-3 border-b border-border/60 p-3.5">
                        <Skeleton className="size-10 shrink-0 rounded-2xl" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <Skeleton className="h-4 w-2/3" />
                          <Skeleton className="h-3 w-4/5" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 p-8 text-center text-sm text-muted-foreground dark:text-[#8696a0]">
                  <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-[#1a2747] dark:text-[#8696a0] border border-slate-200/80 dark:border-[#24324f]">
                    <MessageCircle className="size-5" />
                  </div>
                  <p className="font-medium text-slate-900 dark:text-[#e9edef]">
                    <T source="No conversations yet" />
                  </p>
                  <p className="text-xs">
                    <T source="Choose New chat to contact a partner" />
                  </p>
                </div>
              )}
              {!chat.choosing && chat.inbox.nextCursor && (
                <button
                  type="button"
                  className="w-full p-3 text-sm font-medium text-slate-700 dark:text-[#8696a0] dark:hover:text-[#e9edef] hover:underline cursor-pointer"
                  onClick={() => void chat.loadInbox(chat.inbox.nextCursor!).catch(() => {})}
                >
                  <T source="Load more conversations" />
                </button>
              )}
            </div>
          </aside>
        )}

        {!chat.blocked && chat.selected && (!chat.choosing || expanded) ? (
          <ChatConversationView searchQuery={inChatSearchOpen ? inChatSearchQuery : ""} />
        ) : chat.mode === "partner" ? (
          !chat.blocked && !chat.error && <div className="min-w-0 flex-1 px-4"><ChatMessageSkeleton /></div>
        ) : expanded ? (
          <div className="hidden flex-1 flex-col items-center justify-center p-8 text-center bg-slate-50/60 dark:bg-[#0a1228]/60 md:flex">
            <div className="max-w-md space-y-4 rounded-3xl border border-slate-200/80 dark:border-[#222e35] bg-white/90 dark:bg-[#0d1630]/90 p-8 shadow-sm backdrop-blur-xs">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-50 to-amber-100/80 text-amber-700 dark:from-[#1a2747] dark:to-[#243657] dark:text-[#d4af37] border border-amber-200/80 dark:border-[#38444d] shadow-2xs">
                <MessageSquare className="size-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-[#e9edef]">
                  <T source="Fourth Piramida Operations Messenger" />
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <T source="Select a partner conversation from the list to view live message threads, resolve booking inquiries, or coordinate logistics in real time." />
                </p>
              </div>
              <div className="pt-2 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-500 dark:text-[#8696a0]">
                <ShieldCheck className="size-3.5 text-[#0b1329] dark:text-[#d4af37]" />
                <T source="Official B2B Channel & Ledger Synchronized" />
              </div>
            </div>
          </div>
        ) : null}

      </div>
    </div>
  );
}

function ChatMessageSkeleton() {
  return (
    <div className="flex flex-col gap-4 py-6">
      <p role="status" className="sr-only"><T source="Loading messages…" /></p>
      <Skeleton className="h-12 w-3/5 max-w-72 rounded-2xl" />
      <Skeleton className="h-16 w-2/3 max-w-80 self-end rounded-2xl" />
      <Skeleton className="h-11 w-1/2 max-w-64 rounded-2xl" />
    </div>
  );
}

function formatMessageTime(value: string) {
  return new Date(value).toLocaleTimeString(currentUiLocale(), {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatConversationTime(value: string) {
  const d = new Date(value);
  const today = new Date();
  if (isSameCalendarDay(value, today.toISOString())) {
    return d.toLocaleTimeString(currentUiLocale(), { hour: "numeric", minute: "2-digit" });
  }
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (isSameCalendarDay(value, yesterday.toISOString())) {
    const locale = currentUiLocale().toLowerCase();
    if (locale.startsWith("ar")) return "أمس";
    if (locale.startsWith("de")) return "Gestern";
    if (locale.startsWith("pl")) return "Wczoraj";
    return "Yesterday";
  }
  return d.toLocaleDateString(currentUiLocale(), { month: "short", day: "numeric" });
}

function isSameCalendarDay(d1: string, d2: string) {
  const a = new Date(d1),
    b = new Date(d2);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatDateDivider(value: string, locale: string) {
  const date = new Date(value);
  const today = new Date();
  const loc = locale.toLowerCase();
  if (isSameCalendarDay(value, today.toISOString())) {
    if (loc.startsWith("ar")) return "اليوم";
    if (loc.startsWith("de")) return "Heute";
    if (loc.startsWith("pl")) return "Dzisiaj";
    return "Today";
  }
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (isSameCalendarDay(value, yesterday.toISOString())) {
    if (loc.startsWith("ar")) return "أمس";
    if (loc.startsWith("de")) return "Gestern";
    if (loc.startsWith("pl")) return "Wczoraj";
    return "Yesterday";
  }
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
  });
}

const EMOJI_CATEGORIES = [
  {
    id: "popular",
    label: "Popular",
    icon: "⭐",
    emojis: ["👍", "❤️", "✅", "😊", "🙏", "🚀", "🎉", "🔥", "🤝", "💡", "👏", "🙌", "✨", "💯"],
  },
  {
    id: "smileys",
    label: "Smileys",
    icon: "😊",
    emojis: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😎", "🥳", "🤔", "🫡", "🤝", "👋", "👌", "✌️", "💪", "🙌", "👏", "🙏"],
  },
  {
    id: "travel",
    label: "Travel",
    icon: "✈️",
    emojis: ["✈️", "🛫", "🛬", "🚗", "🚌", "🚐", "🚖", "🏨", "🗺️", "🧳", "🎟️", "🏖️", "🌅", "🏛️", "🌴", "🛳️", "⛵", "⛰️", "📍", "🧭", "☀️", "📸", "🚢", "🎫"],
  },
  {
    id: "work",
    label: "Work",
    icon: "💼",
    emojis: ["✅", "⏳", "⌛", "📋", "📝", "📎", "💼", "📞", "📧", "💬", "🔔", "💡", "⚠️", "💯", "📁", "📂", "📊", "📈", "🔒", "🔑", "📅", "⏰", "🏷️", "💳"],
  },
];

function ChatConversationView({ searchQuery = "" }: { searchQuery?: string }) {
  const chat = useContext(ChatContext)!,
    t = useT(),
    scroll = useRef<HTMLDivElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    textareaRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const [activeReactionToolbarId, setActiveReactionToolbarId] = useState<string | null>(null);
  const [dismissedToolbarId, setDismissedToolbarId] = useState<string | null>(null);
  const [showEmojis, setShowEmojis] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState("popular");
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; fileName: string; conversationId: string | null; messageId: string } | null>(null);
  const previewScope = `${chat.userId}:${chat.selected ?? ""}`;
  useEffect(() => { setLightboxImage(null); }, [chat.selected]);
  const [flashMessageId, setFlashMessageId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    message: Message;
    x: number;
    y: number;
  } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const scrollToMessage = (targetId: string) => {
    const el = scroll.current?.querySelector(`[data-message-id="${CSS.escape(targetId)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashMessageId(targetId);
      setTimeout(() => setFlashMessageId(prev => (prev === targetId ? null : prev)), 1200);
    }
  };

  const startReply = (msg: Message) => {
    chat.setReplyingTo(msg);
    textareaRef.current?.focus();
  };

  const cancelReply = () => {
    chat.setReplyingTo(null);
  };

  const handleContextMenu = (e: React.MouseEvent, msg: Message) => {
    e.preventDefault();
    e.stopPropagation();
    if (msg.deletedAt || msg.isDeleted) return;
    setActiveReactionToolbarId(null);
    setDismissedToolbarId(msg.id);
    const menuWidth = 160;
    const menuHeight = 130;
    const x = Math.max(10, Math.min(e.clientX, window.innerWidth - menuWidth - 10));
    const y = Math.max(10, Math.min(e.clientY, window.innerHeight - menuHeight - 10));
    setContextMenu({ message: msg, x, y });
    setDeleteConfirmId(null);
  };

  const toggleReaction = (messageId: string, emoji: string) => {
    const own = chat.messages.find(m => m.id === messageId)?.reactions?.find(r => r.userId === chat.userId)?.emoji;
    void chat.react(messageId, own === emoji ? null : emoji);
  };

  useEffect(() => {
    if (!contextMenu) return;
    const handleClose = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-chat-context-menu]")) return;
      setContextMenu(null);
      setDeleteConfirmId(null);
    };
    const handleScroll = () => {
      setContextMenu(null);
      setDeleteConfirmId(null);
    };
    window.addEventListener("click", handleClose, true);
    window.addEventListener("contextmenu", handleClose, true);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("click", handleClose, true);
      window.removeEventListener("contextmenu", handleClose, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        showEmojis &&
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(e.target as Node) &&
        !emojiButtonRef.current?.contains(e.target as Node)
      ) {
        setShowEmojis(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowEmojis(false);
        setActiveReactionToolbarId(null);
        setDismissedToolbarId(null);
        setContextMenu(null);
        setDeleteConfirmId(null);
        if (chat.replyingTo) cancelReply();
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [showEmojis, chat.replyingTo]);

  useEffect(() => {
    if (chat.full) scroll.current?.focus({ preventScroll: true });
  }, [chat.full, chat.selected]);

  const lastId = useRef<string | null>(null),
    prepend = useRef<{ height: number; top: number } | null>(null);
  const draft = chat.drafts[chat.selected!] ?? "",
    pending = chat.pending.filter(p => p.conversationId === chat.selected);
  const markVisibleRef = useRef(chat.markVisible);
  markVisibleRef.current = chat.markVisible;

  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    if (prepend.current) {
      viewport.scrollTop = prepend.current.top + viewport.scrollHeight - prepend.current.height;
      prepend.current = null;
    } else if (chat.messages.length > 0 && (chat.nearBottom.current || lastId.current !== chat.selected)) {
      viewport.scrollTop = viewport.scrollHeight;
    } else if (chat.messages.length === 0) {
      viewport.scrollTop = 0;
    }
    lastId.current = chat.selected;

    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(e => e.isIntersecting && e.intersectionRatio >= 0.8)
          .map(e => Number((e.target as HTMLElement).dataset["readSequence"]));
        if (visible.length) markVisibleRef.current(Math.max(...visible));
      },
      { root: viewport, threshold: [0.8] },
    );
    viewport.querySelectorAll("[data-read-sequence]").forEach(element => observer.observe(element));

    const focused = () => {
      const bounds = viewport.getBoundingClientRect();
      let sequence = 0;
      viewport.querySelectorAll<HTMLElement>("[data-read-sequence]").forEach(element => {
        const r = element.getBoundingClientRect();
        if (r.bottom <= bounds.bottom + 1 && r.top >= bounds.top - 1)
          sequence = Math.max(sequence, Number(element.dataset["readSequence"]));
      });
      if (sequence) markVisibleRef.current(sequence);
    };

    window.addEventListener("focus", focused);
    document.addEventListener("focusin", focused);
    document.addEventListener("visibilitychange", focused);
    focused();

    return () => {
      observer.disconnect();
      window.removeEventListener("focus", focused);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("visibilitychange", focused);
    };
  }, [chat.messages, chat.selected, chat.pending]);

  useEffect(() => {
    const focusId = chat.focusId;
    if (focusId && !chat.loading)
      scroll.current?.querySelector(`[data-message-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: "center" });
  }, [chat.loading, chat.selected, chat.focusId, chat.messages]);

  const attachmentUrl = (id: string) => `${chat.base}/conversations/${chat.selected}/attachments/${id}`;
  const { selectedAttachment, setSelectedAttachment } = chat;
  const [preparingPhoto, setPreparingPhoto] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (chat.canSend) setDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!chat.canSend) return;
    const file = e.dataTransfer.files?.[0];
    if (file) setSelectedAttachment(file);
  };

  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-white dark:bg-[#0d1630]"
      aria-label={t("Conversation")}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragging && chat.canSend && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-white/95 dark:bg-[#0d1630]/95 backdrop-blur-xs border-2 border-dashed border-[#0b1329]/30 dark:border-[#d4af37] m-3 rounded-3xl pointer-events-none animate-in fade-in zoom-in-95 duration-150 shadow-lg">
          <UploadCloud className="size-10 text-[#0b1329] dark:text-[#d4af37]" />
          <p className="text-sm font-semibold text-slate-800 dark:text-[#e9edef]"><T source="Attach a file" /></p>
          <p className="text-xs text-slate-600 dark:text-[#8696a0]"><T source="PDF or image, up to 5 MB" /></p>
        </div>
      )}

      {/* WhatsApp / Messenger Soft Canvas */}
      <div
        ref={scroll}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto p-4 sm:p-5 bg-slate-100/50 dark:bg-[#0a1228] focus-visible:outline-2 focus-visible:outline-ring flex flex-col"
        tabIndex={0}
        aria-label={t("Messages")}
        data-chat-messages=""
        data-lenis-prevent=""
        onScroll={e => {
          const v = e.currentTarget;
          chat.nearBottom.current = v.scrollHeight - v.scrollTop - v.clientHeight < 60;
          if (chat.nearBottom.current) chat.setHasNew(false);
          if (activeReactionToolbarId) {
            setActiveReactionToolbarId(null);
            setDismissedToolbarId(null);
          }
        }}
      >
        {chat.timeline?.hasOlder && (
          <button
            type="button"
            disabled={chat.olderBusy}
            className="mx-auto my-3 flex items-center gap-1.5 rounded-full border border-slate-200/90 dark:border-[#24324f] bg-white dark:bg-[#111c36] px-3.5 py-1 text-xs font-medium text-slate-700 dark:text-[#8696a0] hover:text-foreground dark:hover:text-[#e9edef] shadow-2xs hover:bg-slate-50 dark:hover:bg-[#1a2747] transition-all disabled:opacity-50 active:scale-95 cursor-pointer"
            onClick={() => {
              const v = scroll.current!;
              prepend.current = { height: v.scrollHeight, top: v.scrollTop };
              void chat.loadOlder();
            }}
          >
            {chat.olderBusy && <LoaderCircle className="size-3 animate-spin" />}
            <T source="Load older messages" />
          </button>
        )}

        {!chat.error && !chat.messages.length && (chat.loading || !chat.timeline) && <ChatMessageSkeleton />}

        {!chat.loading && chat.timeline && !chat.messages.length && (
          <div className="my-auto py-2 px-3 flex flex-col items-center justify-center">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200/80 dark:border-[#222e35] bg-white/95 dark:bg-[#111c36]/95 p-5 shadow-2xs backdrop-blur-xs text-center space-y-2.5">
              <div className="relative mx-auto flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0b1329]/10 to-[#0b1329]/5 dark:from-[#1a2747] dark:to-[#243657] text-[#0b1329] dark:text-[#d4af37] border border-[#0b1329]/15 dark:border-[#24324f] font-bold text-sm shadow-2xs">
                {chat.timeline?.name ? chat.timeline.name.slice(0, 2).toUpperCase() : <MessageCircle className="size-6" />}
                {chat.timeline?.online && (
                  <span className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-[#0b1329]/50 ring-2 ring-white dark:ring-[#111c36]" />
                )}
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-[#e9edef] truncate">
                  {chat.timeline?.name || t("Start a conversation")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T source="Send a message to start the conversation." />
                </p>
              </div>
            </div>
          </div>
        )}

        {chat.messages.map((message, idx) => {
          const prev = chat.messages[idx - 1];
          const next = chat.messages[idx + 1];
          const showDateDivider = !prev || !isSameCalendarDay(prev.createdAt, message.createdAt);
          const own = message.senderId === chat.userId,
            sameSide = message.senderSide.toLowerCase() === chat.mode;
          const seen = sameSide && message.sequence <= (chat.timeline?.seenThrough ?? 0);

          const isSameSenderAsPrev =
            prev &&
            prev.senderId === message.senderId &&
            Math.abs(new Date(message.createdAt).getTime() - new Date(prev.createdAt).getTime()) < 300000 &&
            isSameCalendarDay(prev.createdAt, message.createdAt);
          const isSameSenderAsNext =
            next &&
            next.senderId === message.senderId &&
            Math.abs(new Date(next.createdAt).getTime() - new Date(message.createdAt).getTime()) < 300000 &&
            isSameCalendarDay(message.createdAt, next.createdAt);

          const showSenderName = !isSameSenderAsPrev || showDateDivider;
          const isClusterLast = !isSameSenderAsNext || (next && !isSameCalendarDay(message.createdAt, next.createdAt));
          const currentReaction = message.reactions?.find(r => r.userId === chat.userId)?.emoji;
          const reactionSummary = [...new Set(message.reactions?.map(r => r.emoji) ?? [])].map(emoji => {
            const count = message.reactions!.filter(r => r.emoji === emoji).length;
            return `${emoji}${count > 1 ? ` ${count}` : ""}`;
          }).join(" ");
          const isHighlighted = searchQuery && message.body?.toLowerCase().includes(searchQuery.toLowerCase());
          const isToolbarOpen = activeReactionToolbarId === message.id && dismissedToolbarId !== message.id;

          return (
            <div key={message.id}>
              {showDateDivider && (
                <div className="relative my-4 flex items-center justify-center">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200/70 dark:border-[#222e35]" />
                  </div>
                  <span className="relative rounded-full border border-slate-200/90 dark:border-[#222e35] bg-white/95 dark:bg-[#111c36] px-3.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-[#8696a0] shadow-2xs backdrop-blur-xs">
                    {formatDateDivider(message.createdAt, currentUiLocale())}
                  </span>
                </div>
              )}
              <article
                data-message-id={message.id}
                data-sequence={message.sequence}
                className={cn(
                  "relative flex w-full animate-in fade-in-50 slide-in-from-bottom-1 duration-150",
                  own ? "justify-end" : "justify-start",
                  isSameSenderAsPrev && !showDateDivider ? "mt-1" : "mt-3.5",
                  currentReaction && "mb-2.5",
                  isHighlighted && "ring-2 ring-[#0b1329]/40 dark:ring-[#d4af37]/50 rounded-2xl",
                  flashMessageId === message.id && "ring-3 ring-[#0b1329]/70 dark:ring-[#d4af37]/80 rounded-2xl bg-[#0b1329]/10 dark:bg-[#d4af37]/25 transition-all duration-500",
                )}
              >
                <div
                  onDoubleClick={() => startReply(message)}
                  onContextMenu={(e) => handleContextMenu(e, message)}
                  onMouseEnter={() => {
                    if (dismissedToolbarId !== message.id) {
                      setActiveReactionToolbarId(message.id);
                    }
                  }}
                  onMouseLeave={() => {
                    setActiveReactionToolbarId(prev => (prev === message.id ? null : prev));
                    setDismissedToolbarId(prev => (prev === message.id ? null : prev));
                  }}
                  className={cn(
                    "group/bubble relative max-w-[84%] sm:max-w-[75%] px-3.5 py-2 shadow-2xs transition-all duration-150",
                    // Smart WhatsApp tails:
                    own
                      ? isClusterLast
                        ? "rounded-2xl rounded-ee-[4px]"
                        : "rounded-2xl"
                      : isClusterLast
                        ? "rounded-2xl rounded-es-[4px]"
                        : "rounded-2xl",
                    // Colors (ZERO dark color in light theme! WhatsApp Dark emerald / card in dark theme):
                    own
                      ? (message.deletedAt || message.isDeleted
                          ? "bg-slate-100/70 text-slate-500 border border-slate-200/60 dark:!bg-[#1a2747]/40 dark:!text-[#8696a0] dark:!border-[#24324f]/40 shadow-none"
                          : "bg-[#e6e9f2] text-slate-900 border border-[#c9cfdd] dark:!bg-[#4d3f15] dark:!text-white dark:!border-[#4d3f15]/80 shadow-xs")
                      : (message.deletedAt || message.isDeleted
                          ? "bg-slate-100/70 text-slate-500 border border-slate-200/60 dark:!bg-[#1a2747]/40 dark:!text-[#8696a0] dark:!border-[#24324f]/40 shadow-none"
                          : "bg-white text-slate-900 border border-slate-200/80 dark:!bg-[#1a2747] dark:!text-[#e9edef] dark:!border-[#24324f]/60 shadow-xs"),
                  )}
                >
                  {!message.deletedAt && !message.isDeleted && (
                    <>
                      {/* Subtle WhatsApp hover action trigger chevron */}
                      <button
                        type="button"
                        aria-label={t("Message options")}
                        title={t("Message options")}
                        className={cn(
                          "absolute top-1 opacity-0 group-hover/bubble:opacity-100 focus:opacity-100 transition-opacity p-0.5 rounded-md",
                          "hover:bg-black/10 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300 cursor-pointer z-10",
                          own ? "-start-5" : "-end-5"
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleContextMenu(e, message);
                        }}
                      >
                        <ChevronDown className="size-3.5 stroke-[2.5]" />
                      </button>

                      {/* Floating Quick Reaction Toolbar with smooth Pop-Up & Pop-Down Physics */}
                      {chat.canSend && <div
                        data-reaction-toolbar=""
                        data-state={isToolbarOpen ? "open" : "closed"}
                        aria-hidden={!isToolbarOpen}
                        className={cn(
                          "absolute -top-9.5 z-20 flex items-center gap-0.5 rounded-full border border-slate-200/90 dark:border-[#24324f] bg-white/95 dark:bg-[#1a2747] px-1.5 py-1 shadow-lg shadow-slate-900/10 dark:shadow-black/70 backdrop-blur-md",
                          "transition-all duration-200 ease-out",
                          isToolbarOpen
                            ? "opacity-100 scale-100 translate-y-0 pointer-events-auto visible"
                            : "opacity-0 scale-90 translate-y-1.5 pointer-events-none invisible",
                          own ? "end-1" : "start-1",
                        )}
                      >
                        {[
                          { emoji: "👍", key: "thumbs-up" },
                          { emoji: "❤️", key: "heart" },
                          { emoji: "😂", key: "laugh" },
                          { emoji: "😮", key: "surprised" },
                          { emoji: "😢", key: "crying" },
                          { emoji: "🙏", key: "pray" },
                        ].map(({ emoji, key }) => {
                          const isSelected = currentReaction === emoji;
                          return (
                            <button
                              key={emoji}
                              data-reaction-key={key}
                              type="button"
                              className={cn(
                                "relative size-7 rounded-full text-sm flex items-center justify-center cursor-pointer transition-all duration-150 ease-out hover:scale-135 hover:-translate-y-1 active:scale-95 active:translate-y-0",
                                isSelected
                                  ? "bg-[#0b1329]/10 dark:bg-[#d4af37]/30 ring-1.5 ring-[#0b1329] dark:ring-[#d4af37] scale-110"
                                  : "hover:bg-slate-100/90 dark:hover:bg-[#243657]",
                              )}
                              onClick={e => {
                                e.stopPropagation();
                                toggleReaction(message.id, emoji);
                                setActiveReactionToolbarId(null);
                                setDismissedToolbarId(message.id);
                              }}
                              aria-label={emoji}
                            >
                              <span className="leading-none select-none drop-shadow-xs">{emoji}</span>
                            </button>
                          );
                        })}
                        <div className="h-4 w-px bg-slate-200 dark:bg-[#2c3d61] mx-0.5" />
                        <button
                          data-reply-button=""
                          type="button"
                          className="relative size-7 rounded-full text-slate-500 hover:text-[#0b1329] dark:text-[#8696a0] dark:hover:text-[#d4af37] hover:bg-slate-100/90 dark:hover:bg-[#243657] flex items-center justify-center cursor-pointer transition-all duration-150 ease-out hover:scale-120 active:scale-95"
                          onClick={e => {
                            e.stopPropagation();
                            startReply(message);
                            setActiveReactionToolbarId(null);
                            setDismissedToolbarId(message.id);
                          }}
                          aria-label={t("Reply")}
                          title={t("Reply")}
                        >
                          <CornerUpLeft className="size-3.5 stroke-[2.2] rtl:scale-x-[-1]" />
                        </button>
                        {chat.canDelete(message) && <button
                          data-delete-button=""
                          type="button"
                          className="relative size-7 rounded-full text-slate-500 hover:text-rose-600 dark:text-[#8696a0] dark:hover:text-rose-400 hover:bg-slate-100/90 dark:hover:bg-[#243657] flex items-center justify-center cursor-pointer transition-all duration-150 ease-out hover:scale-120 active:scale-95"
                          onClick={e => {
                            e.stopPropagation();
                            handleContextMenu(e, message);
                            setDeleteConfirmId(message.id);
                          }}
                          aria-label={t("Delete")}
                          title={t("Delete")}
                        >
                          <Trash2 className="size-3.5 stroke-[2.2]" />
                        </button>}
                      </div>}
                    </>
                  )}

                  {/* WhatsApp-Style Quoted Message Preview */}
                  {message.replyTo && (
                    <div
                      role="button"
                      tabIndex={0}
                      data-reply-quote=""
                      onClick={e => {
                        e.stopPropagation();
                        scrollToMessage(message.replyTo!.id);
                      }}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          scrollToMessage(message.replyTo!.id);
                        }
                      }}
                      className={cn(
                        "mb-1.5 flex items-start gap-2 rounded-xl p-2 text-start transition-all cursor-pointer border-s-3 shadow-2xs select-none",
                        "border-[#0b1329] dark:border-[#d4af37]",
                        own
                          ? "bg-black/[0.04] dark:bg-black/30 hover:bg-black/[0.08] dark:hover:bg-black/45"
                          : "bg-slate-100/90 dark:bg-black/30 hover:bg-slate-200/80 dark:hover:bg-black/45",
                      )}
                      title={t("Click to jump to quoted message")}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-bold text-[#0b1329] dark:text-[#e6c55a]">
                          {(message.replyTo.senderId ?? message.replyTo.sender?.id) === chat.userId ? t("You") : (message.replyTo.sender?.name ?? t("Sender"))}
                        </span>
                        <span
                          className={cn(
                            "block truncate text-xs mt-0.5 font-normal",
                            own ? "text-slate-700 dark:text-white/80" : "text-slate-600 dark:text-[#8696a0]",
                          )}
                        >
                          {message.replyTo.deletedAt || message.replyTo.isDeleted ? (
                            <span className="italic flex items-center gap-1 text-slate-500 dark:text-[#8696a0]">
                              <Ban className="size-3 stroke-[2] shrink-0 opacity-70" />
                              <T source="This message was deleted" />
                            </span>
                          ) : (
                            message.replyTo.body || (message.replyTo.attachment ? (message.replyTo.attachment.mimeType.startsWith("image/") ? <T source={"📷 {value0}"} values={{ value0: (t("Photo")) }} /> : <T source={"📄 {value0}"} values={{ value0: (message.replyTo.attachment.fileName) }} />) : "")
                          )}
                        </span>
                      </div>
                      {message.replyTo.attachment && !message.replyTo.deletedAt && !message.replyTo.isDeleted && message.replyTo.attachment.mimeType.startsWith("image/") && (
                        <PrivateImage
                          src={`${attachmentUrl(message.replyTo.attachment.id)}?preview=1`}
                          previewScope={previewScope}
                          loading="lazy"
                          placeholderClassName="size-8 min-h-8 rounded-lg bg-muted/60"
                          alt=""
                          className="size-8 rounded-lg object-cover shrink-0 border border-black/10 dark:border-white/10"
                        />
                      )}
                    </div>
                  )}

                  {/* Distinct Sender Name shown only once per cluster for received messages */}
                  {!own && showSenderName && (
                    <p className="mb-1 text-[11.5px] font-bold tracking-tight text-[#0b1329] dark:text-[#e6c55a]">
                      {message.sender.name}
                    </p>
                  )}

                  {/* Deleted Message Tombstone Indicator or Message Content */}
                  {message.deletedAt || message.isDeleted ? (
                    <div className="flex items-center gap-1.5 py-1 text-[13px] italic text-slate-500 dark:text-[#8696a0] select-none" data-deleted-tombstone="">
                      <Ban className="size-3.5 stroke-[2] shrink-0 opacity-70" />
                      <span><T source="This message was deleted" /></span>
                    </div>
                  ) : (
                    <>
                      {/* Message Body */}
                      {message.body && (
                        <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed [overflow-wrap:anywhere]" dir="auto">
                          {message.body}
                        </p>
                      )}

                      {/* Modern Attachment Card */}
                      {message.attachment && (() => {
                    const att = message.attachment;
                    return (
                      <div className="mt-2 space-y-2">
                        {att.mimeType.startsWith("image/") && (
                          <button
                            type="button"
                            onClick={() => setLightboxImage({ url: `${attachmentUrl(att.id)}?preview=1`, fileName: att.fileName, conversationId: chat.selected, messageId: message.id })}
                            className="block overflow-hidden rounded-xl border border-black/10 dark:border-white/10 group/img relative max-w-sm text-start cursor-pointer"
                          >
                            <PrivateImage
                              src={`${attachmentUrl(att.id)}?preview=1`}
                              previewScope={previewScope}
                              alt={att.fileName}
                              placeholderClassName="aspect-[4/3] w-56 max-w-full bg-muted/60"
                              className="max-h-60 w-full rounded-xl object-contain transition-transform duration-200 group-hover/img:scale-101"
                              loading="lazy"
                            />
                            <div className="absolute inset-0 bg-black/20 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center">
                              <span className="rounded-full bg-black/60 p-2 text-white">
                                <Maximize2 className="size-4" />
                              </span>
                            </div>
                          </button>
                        )}
                        <PrivateFileLink
                          className={cn(
                            "flex items-center gap-3 rounded-xl p-2.5 transition-all text-xs font-medium break-all",
                            own
                              ? "bg-white/80 hover:bg-white text-slate-900 border border-[#0b1329]/20 shadow-2xs dark:!bg-[#3d3211] dark:!text-white dark:!border-[#3d3211]"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-900 border border-slate-200 shadow-2xs dark:!bg-[#111c36] dark:!text-[#e9edef] dark:!border-[#24324f]",
                          )}
                          href={attachmentUrl(att.id)}
                        >
                          <div
                            className={cn(
                              "grid size-8 shrink-0 place-items-center rounded-lg",
                              own
                                ? "bg-[#0b1329]/10 text-[#0b1329] dark:bg-[#4d3f15] dark:text-[#f3d982]"
                                : "bg-slate-200/80 text-slate-700 dark:bg-[#1a2747] dark:text-[#8696a0]",
                            )}
                          >
                            <FileText className="size-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{att.fileName}</span>
                            <span className={cn("text-[10px]", own ? "text-slate-600 dark:text-white/70" : "text-slate-600 dark:text-[#8696a0]")}>
                              {t("{size} KB", { size: Math.ceil(att.byteSize / 1024) })}
                            </span>
                          </div>
                          <Download className={cn("size-4 shrink-0 transition-colors", own ? "text-slate-600 dark:text-white/80 hover:text-white" : "text-slate-600 dark:text-[#8696a0] hover:text-[#e6c55a]")} />
                        </PrivateFileLink>
                      </div>
                    );
                  })()}
                </>
              )}

                  {/* Message Timestamp & Seen Status Footer */}
                  <div className={cn("mt-1 flex items-center justify-end gap-1.5 text-[11px]", own ? "text-slate-600 dark:!text-white/70" : "text-slate-600 dark:!text-[#8696a0]")}>
                    <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                    {sameSide && (
                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5",
                          seen ? "text-sky-600 dark:!text-[#53bdeb]" : "text-slate-500 dark:!text-white/60",
                        )}
                        aria-label={t(seen ? "Seen" : "Sent")}
                      >
                        {seen ? <CheckCheck className="size-3.5" /> : <Check className="size-3.5" />}
                        <span className="sr-only">{t(seen ? "Seen" : "Sent")}</span>
                      </span>
                    )}
                  </div>

                  {/* Modern WhatsApp-style Floating Reaction Badge (Single reaction, clean & quiet) */}
                  {reactionSummary && !message.deletedAt && !message.isDeleted && (
                    <button
                      data-reaction-badge=""
                      type="button"
                      disabled={!chat.canSend}
                      onClick={() => { if (currentReaction) toggleReaction(message.id, currentReaction); else setActiveReactionToolbarId(message.id); }}
                      className={cn(
                        "absolute -bottom-2.5 z-10 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 shadow-xs transition-all duration-150 ease-out cursor-pointer select-none",
                        "hover:scale-115 active:scale-90 animate-in zoom-in-75 duration-150",
                        // Light mode:
                        "bg-white/95 text-slate-800 border border-slate-200/90 shadow-slate-900/10 backdrop-blur-xs ring-1 ring-black/5",
                        // Dark mode:
                        "dark:bg-[#16223f] dark:border-[#243657] dark:text-[#e9edef] dark:shadow-black/50 dark:ring-white/5",
                        own ? "end-2" : "start-2",
                      )}
                      title={t(currentReaction ? "Click to remove reaction" : "Reactions")}
                      aria-label={currentReaction ? t("Reaction {emoji}, click to remove", { emoji: currentReaction }) : t("Reactions: {reactions}", { reactions: reactionSummary })}
                    >
                      <span className="text-[13px] leading-none drop-shadow-2xs">{reactionSummary}</span>
                    </button>
                  )}

                  <span data-read-sequence={message.sequence} className="block h-px" aria-hidden="true" />
                </div>
              </article>
            </div>
          );
        })}

        {pending.map(p => (
          <div
            key={p.id}
            className={cn(
              "ms-auto max-w-[84%] sm:max-w-[75%] rounded-2xl p-3 text-sm transition-all duration-200 animate-in fade-in-50",
              p.failed
                ? "border border-destructive/40 bg-destructive/10 text-destructive"
                : "border border-dashed border-[#0b1329]/20 bg-[#0b1329]/5 dark:bg-zinc-800/40 text-slate-700 dark:text-zinc-300",
            )}
          >
            {p.replyToSnippet && (
              <div className="mb-1.5 rounded-xl border-s-3 border-[#0b1329] dark:border-[#d4af37] bg-black/5 dark:bg-black/25 p-2 text-xs">
                <span className="font-bold text-[#0b1329] dark:text-[#e6c55a]">{p.replyToSnippet.name}</span>
                <span className="block truncate text-[11px] opacity-80 mt-0.5">{p.replyToSnippet.text}</span>
              </div>
            )}
            <p className="whitespace-pre-wrap break-words font-medium" dir="auto">
              {p.file?.name || p.body}
            </p>
            <div className="mt-2 flex items-center gap-2 text-xs">
              {p.failed ? (
                <>
                  <span className="font-semibold text-destructive">
                    <T source="Message failed" />
                  </span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-semibold text-destructive hover:underline cursor-pointer"
                    onClick={() => void chat.send(p)}
                  >
                    <RefreshCw className="size-3" />
                    <T source="Retry" />
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1.5 text-[#0b1329] dark:text-[#e6c55a] font-medium">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  <T source="Sending" />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {chat.hasNew && (
        <button
          type="button"
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-white hover:bg-slate-50 text-slate-800 border border-slate-200/90 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700 px-4 py-1.5 text-xs font-semibold shadow-lg transition-all cursor-pointer animate-in fade-in slide-in-from-bottom-2"
          onClick={() => {
            scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: "smooth" });
            chat.nearBottom.current = true;
            chat.setHasNew(false);
          }}
        >
          <ArrowDown className="size-3.5 text-[#0b1329] dark:text-[#d4af37]" aria-hidden="true" />
          <T source="New messages" />
        </button>
      )}

      {/* Clean Animated Typing Indicator */}
      <div
        className={cn(
          "transition-all duration-200 flex items-center bg-slate-100/50 dark:bg-[#0a1228]",
          chat.timeline?.typing.length ? "min-h-7 px-4 py-1 opacity-100" : "h-0 min-h-0 py-0 px-4 opacity-0 overflow-hidden"
        )}
        role="status"
      >
        {chat.timeline?.typing.length ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 dark:border-[#24324f] bg-white dark:bg-[#111c36] px-3 py-1 text-xs text-slate-700 dark:text-[#8696a0] shadow-2xs animate-in fade-in slide-in-from-bottom-1 duration-150">
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-[#0b1329]/50 dark:bg-[#d4af37] animate-bounce [animation-delay:-0.3s]" />
              <span className="size-1.5 rounded-full bg-[#0b1329]/50 dark:bg-[#d4af37] animate-bounce [animation-delay:-0.15s]" />
              <span className="size-1.5 rounded-full bg-[#0b1329]/50 dark:bg-[#d4af37] animate-bounce" />
            </span>
            <span className="font-medium text-slate-800 dark:text-[#e9edef]">{t("{names} is typing…", { names: chat.timeline.typing.join(", ") })}</span>
          </div>
        ) : null}
      </div>

      {/* Modern WhatsApp / Messenger Input Composer */}
      {chat.canSend ? (
        <form
          className="relative border-t border-slate-200/90 dark:border-[#222e35] bg-white dark:bg-[#111c36] px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={e => {
            e.preventDefault();
            if (preparingPhoto) return;
            void chat.send(undefined, selectedAttachment ?? undefined);
            setSelectedAttachment(null);
            cancelReply();
            if (textareaRef.current) textareaRef.current.style.height = "auto";
          }}
        >
          {/* WhatsApp-Style Reply Composer Preview Banner */}
          {chat.replyingTo && (
            <div
              data-replying-banner=""
              className="relative mb-2 flex items-center justify-between gap-3 rounded-2xl bg-slate-100 dark:bg-[#1a2747] p-2.5 border-s-4 border-[#0b1329] dark:border-[#d4af37] shadow-xs animate-in fade-in slide-in-from-bottom-1 duration-150"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0b1329] dark:text-[#e6c55a]">
                  <CornerUpLeft className="size-3.5 stroke-[2.5] rtl:scale-x-[-1]" />
                  <span>
                    <T source="Replying to" /> {chat.replyingTo.senderId === chat.userId ? t("yourself") : chat.replyingTo.sender.name}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-600 dark:text-[#8696a0] mt-0.5">
                  {chat.replyingTo.body || (chat.replyingTo.attachment ? (chat.replyingTo.attachment.mimeType.startsWith("image/") ? t("Photo") : chat.replyingTo.attachment.fileName) : "")}
                </p>
              </div>
              <button
                type="button"
                onClick={cancelReply}
                className="rounded-lg p-1.5 text-slate-400 hover:text-foreground hover:bg-slate-200/70 dark:hover:bg-[#243657] transition-colors cursor-pointer shrink-0"
                aria-label={t("Cancel reply")}
                title={t("Cancel reply")}
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          {selectedAttachment && <div className="mb-2 max-h-72 overflow-auto rounded-xl border border-border bg-background p-3">
            <p className="break-all text-xs font-medium">{selectedAttachment.name}</p>
            <UploadPhotoTools file={selectedAttachment} disabled={preparingPhoto} onBusyChange={setPreparingPhoto} onChange={setSelectedAttachment} />
            <button type="button" disabled={preparingPhoto} className="mt-2 text-xs underline" onClick={() => setSelectedAttachment(null)}><T source="Cancel selection" /></button>
          </div>}
          {/* Modern Floating Emoji Pop-Up Modal */}
          {showEmojis && (
            <div
              ref={emojiPickerRef}
              className="absolute bottom-full mb-3 start-3 sm:start-4 z-30 w-72 sm:w-80 rounded-2xl border border-slate-200/90 dark:border-[#24324f] bg-white/98 dark:bg-[#1a2747] shadow-2xl shadow-slate-900/15 dark:shadow-black/70 backdrop-blur-md overflow-hidden flex flex-col animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-150"
              role="dialog"
              aria-label={t("Emoji picker")}
            >
              {/* Header with Category Tabs & Close Button */}
              <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-[#24324f] px-2.5 py-1.5 bg-slate-50/80 dark:bg-[#111c36]">
                <div className="flex items-center gap-1">
                  {EMOJI_CATEGORIES.map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      className={cn(
                        "rounded-lg px-2 py-1 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1",
                        emojiCategory === cat.id
                          ? "fp-selected-control shadow-2xs"
                          : "text-slate-600 dark:text-[#8696a0] hover:bg-slate-200/70 dark:hover:bg-[#243657] dark:hover:text-[#e9edef]",
                      )}
                      onClick={() => setEmojiCategory(cat.id)}
                      title={t(cat.label)}
                    >
                      <span className="text-sm">{cat.icon}</span>
                      <span className="text-[11px] font-medium hidden sm:inline"><T source={cat.label} /></span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="rounded-lg p-1 text-slate-400 dark:text-[#8696a0] hover:text-foreground dark:hover:text-[#e9edef] hover:bg-slate-200/60 dark:hover:bg-[#243657] transition-colors cursor-pointer"
                  onClick={() => setShowEmojis(false)}
                  aria-label={t("Close emojis")}
                >
                  <X className="size-3.5" />
                </button>
              </div>

              {/* Emoji Grid */}
              <div className="max-h-48 overflow-y-auto p-2.5 grid grid-cols-7 sm:grid-cols-8 gap-1.5" data-lenis-prevent="">
                {(EMOJI_CATEGORIES.find(c => c.id === emojiCategory) ?? EMOJI_CATEGORIES[0]!).emojis.map(emoji => (
                  <button
                    key={emoji}
                    type="button"
                    className="size-8.5 rounded-xl text-lg flex items-center justify-center cursor-pointer transition-all duration-150 ease-out hover:scale-130 hover:bg-[#0b1329]/10 dark:hover:bg-[#243657] active:scale-95 select-none"
                    onClick={() => {
                      chat.updateDraft((draft || "") + emoji);
                      textareaRef.current?.focus();
                    }}
                    aria-label={emoji}
                  >
                    <span className="leading-none drop-shadow-xs">{emoji}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-2 rounded-2xl border border-slate-300/90 dark:border-[#243657] bg-slate-50/80 dark:bg-[#243657] p-1.5 focus-within:border-ring focus-within:bg-white dark:focus-within:bg-[#243657] focus-within:ring-2 focus-within:ring-ring/20 transition-all duration-150">
            <input
              ref={fileInput}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label={t("Attach a file")}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) setSelectedAttachment(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="rounded-xl p-2 text-slate-600 dark:text-[#8696a0] hover:text-[#0b1329] dark:hover:text-[#d4af37] hover:bg-[#0b1329]/5 dark:hover:bg-[#1a2747] transition-all shrink-0 cursor-pointer"
              aria-label={t("Attach a file")}
              title={t("PDF or image, up to 5 MB")}
              onClick={() => fileInput.current?.click()}
            >
              <Paperclip className="size-4.5" />
            </button>
            <button
              ref={emojiButtonRef}
              type="button"
              className={cn(
                "rounded-xl p-2 transition-all shrink-0 cursor-pointer",
                showEmojis
                  ? "fp-selected-control"
                  : "text-slate-600 dark:text-[#8696a0] hover:text-[#0b1329] dark:hover:text-[#d4af37] hover:bg-[#0b1329]/5 dark:hover:bg-[#1a2747]",
              )}
              aria-label={t("Add emoji")}
              title={t("Add emoji")}
              onClick={() => setShowEmojis(s => !s)}
            >
              <Smile className="size-4.5" />
            </button>
            <textarea
              ref={textareaRef}
              className="max-h-36 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-relaxed text-foreground dark:text-[#e9edef] placeholder:text-muted-foreground dark:placeholder:text-[#8696a0] outline-none focus:outline-none"
              dir="auto"
              rows={1}
              maxLength={5000}
              onPaste={e => { const file = e.clipboardData.files?.[0]; if (file) { e.preventDefault(); setSelectedAttachment(file); } }}
              aria-label={t("Write a message")}
              placeholder={t("Write a message")}
              value={draft}
              onChange={e => {
                chat.updateDraft(e.target.value);
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
              }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!preparingPhoto) {
                    void chat.send(undefined, selectedAttachment ?? undefined);
                    setSelectedAttachment(null);
                    cancelReply();
                  }
                  if (textareaRef.current) textareaRef.current.style.height = "auto";
                }
              }}
            />
            <button
              type="submit"
              disabled={preparingPhoto || (!draft.trim() && !selectedAttachment)}
              className="fp-primary-action rounded-full active:scale-95 p-2.5 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-xs shrink-0 cursor-pointer"
              aria-label={t("Send message")}
            >
              <Send className="size-4 rtl:rotate-180" />
            </button>
          </div>
        </form>
      ) : (
        <p className="border-t border-slate-200/90 dark:border-[#222e35] bg-slate-50 dark:bg-[#111c36] p-4 text-center text-xs text-muted-foreground dark:text-[#8696a0] font-medium">
          <T source="You have read-only access to chat" />
        </p>
      )}

      {/* Image Lightbox Modal */}
      {lightboxImage && lightboxImage.conversationId === chat.selected && chat.messages.some(message => message.id === lightboxImage.messageId && message.attachment && !message.deletedAt && !message.isDeleted) && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-2xl bg-white dark:bg-[#111c36] border border-slate-200/90 dark:border-[#222e35] p-2 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/90 dark:border-[#222e35] pb-2 px-2">
              <span className="truncate text-xs font-semibold text-slate-900 dark:text-[#e9edef]">{lightboxImage.fileName}</span>
              <div className="flex items-center gap-1">
                <PrivateFileLink
                  href={lightboxImage.url.split("?")[0]!}
                  download={lightboxImage.fileName}
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-[#8696a0] dark:hover:bg-[#1a2747] dark:hover:text-[#e9edef] transition-colors"
                  aria-label={t("Download image")}
                >
                  <Download className="size-4" />
                </PrivateFileLink>
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-[#8696a0] dark:hover:bg-[#1a2747] dark:hover:text-[#e9edef] transition-colors cursor-pointer"
                  onClick={() => setLightboxImage(null)}
                  aria-label={t("Close preview")}
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <div className="p-2 flex items-center justify-center">
              <PrivateImage src={lightboxImage.url} previewScope={previewScope} alt={lightboxImage.fileName} className="max-h-[75vh] max-w-full rounded-xl object-contain" />
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Style Right-Click / Options Context Menu */}
      {contextMenu && (
        <div
          data-chat-context-menu=""
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-70 min-w-[155px] rounded-xl border border-slate-200/90 dark:border-[#24324f] bg-white/98 dark:bg-[#1a2747] p-1.5 shadow-2xl shadow-slate-900/20 dark:shadow-black/70 backdrop-blur-md animate-in fade-in-0 zoom-in-95 duration-100"
          onClick={e => e.stopPropagation()}
        >
          {deleteConfirmId === contextMenu.message.id ? (
            <div className="p-2 space-y-2 text-xs">
              <p className="font-semibold text-rose-600 dark:text-rose-400">
                <T source="Delete this message?" />
              </p>
              <div className="flex items-center gap-1.5 justify-end pt-1">
                <button
                  type="button"
                  className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 dark:text-[#8696a0] hover:bg-slate-100 dark:hover:bg-[#243657] transition-colors cursor-pointer"
                  onClick={() => setDeleteConfirmId(null)}
                >
                  <T source="Cancel" />
                </button>
                <button
                  type="button"
                  data-confirm-delete-button=""
                  className="px-2.5 py-1 rounded-md text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors shadow-2xs cursor-pointer"
                  onClick={() => {
                    const idToDelete = contextMenu.message.id;
                    setContextMenu(null);
                    setDeleteConfirmId(null);
                    void chat.deleteMessage(idToDelete);
                  }}
                >
                  <T source="Delete" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              {chat.canSend && <button
                type="button"
                data-context-reply=""
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-lg text-slate-700 dark:text-[#d1d7db] hover:bg-[#0b1329]/5 hover:text-[#0b1329] dark:hover:bg-[#d4af37]/20 dark:hover:text-[#d4af37] transition-colors text-start cursor-pointer"
                onClick={() => {
                  startReply(contextMenu.message);
                  setContextMenu(null);
                }}
              >
                <CornerUpLeft className="size-3.5 stroke-[2.2] text-[#0b1329] dark:text-[#d4af37] rtl:scale-x-[-1]" />
                <span><T source="Reply" /></span>
              </button>}

              {chat.canDelete(contextMenu.message) && <button
                type="button"
                data-context-delete=""
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors text-start cursor-pointer"
                onClick={() => {
                  setDeleteConfirmId(contextMenu.message.id);
                }}
              >
                <Trash2 className="size-3.5 stroke-[2.2]" />
                <span><T source="Delete" /></span>
              </button>}

              {contextMenu.message.body && (
                <>
                  <div className="h-px bg-slate-200/80 dark:bg-[#243657] my-1" />
                  <button
                    type="button"
                    data-context-copy=""
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-lg text-slate-700 dark:text-[#d1d7db] hover:bg-slate-100 dark:hover:bg-[#243657] transition-colors text-start cursor-pointer"
                    onClick={() => {
                      void navigator.clipboard.writeText(contextMenu.message.body);
                      setContextMenu(null);
                    }}
                  >
                    <Copy className="size-3.5 stroke-[2]" />
                    <span><T source="Copy text" /></span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
