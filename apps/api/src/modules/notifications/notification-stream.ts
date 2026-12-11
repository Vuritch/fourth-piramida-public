import { Client } from "pg";
import type { Request, Response } from "express";
import { hasPermission, type AccessContext } from "@fourth-piramida/access";
import { database } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { env } from "../../env.js";
import { serviceState } from "../../service-state.js";
import type { RequestSession } from "../../authorization.js";
import { resolveAccess, resolveAccesses, assertActive } from "../access/access.service.js";
import { acquireRuntimeLease, releaseRuntimeLease, renewRuntimeLease } from "../../runtime-lease.js";
import { chatAllowed, chatChannel, dispatchChatHint, subscribeChat, type ChatLiveHint } from "../chat/chat-live.js";

const schema = new URL(env.DATABASE_URL).searchParams.get("schema") ?? "public";
const liveSchema = schema;
const notificationChannel = "fourth_piramida_notifications", bookingChannel = "fourth_piramida_bookings";
const bookingEvent = "event: bookings-changed\ndata: {}\n\n";
const maxPendingBookingHints = 2000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BookingHint =
  | { kind: "booking"; partnerCompanyId: string; bookingId: string }
  | { kind: "assignment"; partnerCompanyId: string; bookingId: string; userId: string }
  | { kind: "company"; partnerCompanyId: string }
  | { kind: "product" | "tag"; entityId: string }
  | { kind: "user"; userId: string };
type BookingSocket = { sessionId: string; listener: () => void };

const listeners = new Map<string, Set<() => void>>();
const bookingListeners = new Map<string, Set<BookingSocket>>();
const connections = new Set<() => void>();
const leaseReleases = new Set<Promise<void>>();
let client: Client | null = null, connecting = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let pendingBookingHints: BookingHint[] = [], overflowed = false, bookingTimer: ReturnType<typeof setTimeout> | undefined, dispatching = false;
function hasLiveListeners() {
  return listeners.size > 0 || env.BOOKING_PUSH_ENABLED === "true" && bookingListeners.size > 0;
}
function isUuid(value: unknown): value is string { return typeof value === "string" && uuidPattern.test(value); }
function parseBookingHint(raw: string | undefined): BookingHint | null {
  if (!raw || raw.length > 4096) return null;
  let value: Record<string, unknown>;
  try { value = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (value["v"] !== 1 || value["schema"] !== liveSchema) return null;
  const kind = value["kind"];
  if ((kind === "booking" || kind === "assignment") && isUuid(value["partnerCompanyId"]) && isUuid(value["bookingId"])) {
    if (kind === "assignment") return isUuid(value["userId"])
      ? { kind, partnerCompanyId: value["partnerCompanyId"], bookingId: value["bookingId"], userId: value["userId"] } : null;
    return { kind, partnerCompanyId: value["partnerCompanyId"], bookingId: value["bookingId"] };
  }
  if (kind === "company" && isUuid(value["partnerCompanyId"])) return { kind, partnerCompanyId: value["partnerCompanyId"] };
  if ((kind === "product" || kind === "tag") && isUuid(value["entityId"])) return { kind, entityId: value["entityId"] };
  if (kind === "user" && isUuid(value["userId"])) return { kind, userId: value["userId"] };
  return null;
}
function scheduleBookingDispatch(delay = 100) {
  if (bookingTimer || !bookingListeners.size || serviceState.draining) return;
  bookingTimer = setTimeout(() => { bookingTimer = undefined; void dispatchBookingHints(); }, delay);
  bookingTimer.unref();
}
function queueBookingHint(hint: BookingHint) {
  if (env.BOOKING_PUSH_ENABLED !== "true" || !bookingListeners.size) return;
  if (pendingBookingHints.length >= maxPendingBookingHints) {
    pendingBookingHints = [];
    overflowed = true;
  }
  pendingBookingHints.push(hint);
  scheduleBookingDispatch();
}
function closeLiveConnections() { for (const close of [...connections]) close(); }
function connect() {
  if (client || connecting || !hasLiveListeners() || serviceState.draining) return;
  connecting = true;
  const candidate = new Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5000,
    application_name: `fp-live:${schema}`.slice(0, 63) });
  const lost = () => {
    if (client === candidate) client = null;
    void candidate.end().catch(() => {});
    if (!retry && hasLiveListeners() && !serviceState.draining) {
      retry = setTimeout(() => { retry = undefined; connect(); }, 3000);
      retry.unref();
    }
  };
  candidate.on("error", lost);
  candidate.on("end", lost);
  candidate.on("notification", (message) => {
    if (message.channel === chatChannel) {
      void dispatchChatHint(message.payload, liveSchema).catch(() => {});
      return;
    }
    try {
      if (message.channel === notificationChannel) {
        const payload = JSON.parse(message.payload ?? "") as { schema?: string; recipient?: string };
        if (payload.schema !== liveSchema || !payload.recipient) return;
        for (const listener of listeners.get(payload.recipient) ?? []) listener();
      } else if (message.channel === bookingChannel && env.BOOKING_PUSH_ENABLED === "true") {
        const hint = parseBookingHint(message.payload ?? undefined);
        if (hint) queueBookingHint(hint);
      }
    } catch { /* Invalid wakeups contain no trusted data. Heartbeats still resync. */ }
  });
  void candidate.connect().then(async () => {
    await candidate.query(`LISTEN ${notificationChannel}`);
    await candidate.query(`LISTEN ${chatChannel}`);
    if (env.BOOKING_PUSH_ENABLED === "true") await candidate.query(`LISTEN ${bookingChannel}`);
    if (!hasLiveListeners() || serviceState.draining) { await candidate.end(); return; }
    client = candidate;
    for (const callbacks of listeners.values()) for (const listener of callbacks) listener();
    // PostgreSQL reconnect is a full booking resync even when the notification
    // cursor did not move. The browser coalesces this with any initial signal.
    if (env.BOOKING_PUSH_ENABLED === "true") for (const userId of bookingListeners.keys()) queueBookingHint({ kind: "user", userId });
  }).catch(lost).finally(() => { connecting = false; });
}
function idle() {
  if (hasLiveListeners()) return;
  if (retry) clearTimeout(retry); retry = undefined;
  if (bookingTimer) clearTimeout(bookingTimer); bookingTimer = undefined;
  pendingBookingHints = []; overflowed = false;
  const old = client; client = null; void old?.end().catch(() => {});
}
function subscribe(userId: string, listener: () => void) {
  const set = listeners.get(userId) ?? new Set<() => void>();
  set.add(listener); listeners.set(userId, set); connect();
  return () => {
    set.delete(listener); if (!set.size) listeners.delete(userId);
    idle();
  };
}
function subscribeBookings(userId: string, socket: BookingSocket) {
  const set = bookingListeners.get(userId) ?? new Set<BookingSocket>();
  set.add(socket); bookingListeners.set(userId, set); connect();
  return () => {
    set.delete(socket); if (!set.size) bookingListeners.delete(userId);
    idle();
  };
}
async function dispatchBookingHints() {
  if (dispatching) { scheduleBookingDispatch(50); return; }
  if (!bookingListeners.size || serviceState.draining) { pendingBookingHints = []; overflowed = false; return; }
  const hints = pendingBookingHints.splice(0), over = overflowed; overflowed = false;
  if (!hints.length && !over) return;
  dispatching = true;
  try {
    if (over) { closeLiveConnections(); return; }
    // The shared PG connection may have been created inside the first user's
    // HTTP request. Fan-out uses explicit recipient checks, never that user's
    // inherited request-scoped Prisma filters.
    await requestAccess.exit(() => routeBookingHints(hints));
  } catch (error) {
    console.error(JSON.stringify({ event: "booking_push_dispatch_failed", message: error instanceof Error ? error.message : "unknown" }));
  } finally {
    dispatching = false;
    if (pendingBookingHints.length && bookingListeners.size) scheduleBookingDispatch(50);
  }
}
async function routeBookingHints(hints: BookingHint[]) {
  const userIds = [...bookingListeners.keys()];
  if (!userIds.length) return;
  const accesses = await resolveAccesses(userIds);
  const companyIds = new Set<string>(), normalByCompany = new Map<string, Set<string>>();
  const assignmentTargets = new Map<string, Set<string>>(), assignmentTargetCompanies = new Map<string, Set<string>>();
  const companyHints = new Set<string>();
  const userTargets = new Set<string>(), productIds = new Set<string>(), tagIds = new Set<string>();
  const bookingIds = new Set<string>();
  const addCompanyBooking = (companyId: string, bookingId: string) => {
    const set = normalByCompany.get(companyId) ?? new Set<string>();
    set.add(bookingId); normalByCompany.set(companyId, set);
  };
  for (const hint of hints) {
    if (hint.kind === "booking") { bookingIds.add(hint.bookingId); addCompanyBooking(hint.partnerCompanyId, hint.bookingId); }
    else if (hint.kind === "assignment") {
      bookingIds.add(hint.bookingId); addCompanyBooking(hint.partnerCompanyId, hint.bookingId);
      const set = assignmentTargets.get(hint.userId) ?? new Set<string>();
      set.add(hint.bookingId); assignmentTargets.set(hint.userId, set);
      const companies = assignmentTargetCompanies.get(hint.userId) ?? new Set<string>();
      companies.add(hint.partnerCompanyId); assignmentTargetCompanies.set(hint.userId, companies);
    } else if (hint.kind === "company") companyHints.add(hint.partnerCompanyId);
    else if (hint.kind === "product") productIds.add(hint.entityId);
    else if (hint.kind === "tag") tagIds.add(hint.entityId);
    else if (hint.kind === "user") userTargets.add(hint.userId);
  }
  const assignedUserIds = userIds.filter((id) => {
    const access = accesses.get(id);
    return access && !access.owner && access.bookingScope === "ASSIGNED" && hasPermission(access, "bookings.view");
  });
  const currentBookings = bookingIds.size
    ? await database.booking.findMany({ where: { id: { in: [...bookingIds] } }, select: { id: true, partnerCompanyId: true } })
    : [];
  for (const booking of currentBookings) addCompanyBooking(booking.partnerCompanyId, booking.id);
  const assignments = assignedUserIds.length && bookingIds.size
    ? await database.bookingStaffAssignment.findMany({ where: { userId: { in: assignedUserIds }, bookingId: { in: [...bookingIds] } },
      select: { userId: true, bookingId: true } })
    : [];
  const assignedBookings = new Map<string, Set<string>>();
  for (const row of assignments) {
    const set = assignedBookings.get(row.userId) ?? new Set<string>();
    set.add(row.bookingId); assignedBookings.set(row.userId, set);
  }

  const productCompanies = new Set<string>(), tagCompanies = new Set<string>();
  const productAssigned = new Set<string>(), tagAssigned = new Set<string>();
  if (productIds.size) {
    const affected = await database.booking.findMany({ where: { productId: { in: [...productIds] } },
      select: { partnerCompanyId: true }, distinct: ["partnerCompanyId"] });
    for (const row of affected) productCompanies.add(row.partnerCompanyId);
    if (assignedUserIds.length) {
      const rows = await database.bookingStaffAssignment.findMany({ where: { userId: { in: assignedUserIds },
        booking: { productId: { in: [...productIds] } } }, select: { userId: true }, distinct: ["userId"] });
      for (const row of rows) productAssigned.add(row.userId);
    }
  }
  if (tagIds.size) {
    const affected = await database.booking.findMany({ where: { tagIds: { hasSome: [...tagIds] } },
      select: { partnerCompanyId: true }, distinct: ["partnerCompanyId"] });
    for (const row of affected) tagCompanies.add(row.partnerCompanyId);
    if (assignedUserIds.length) {
      const rows = await database.bookingStaffAssignment.findMany({ where: { userId: { in: assignedUserIds },
        booking: { tagIds: { hasSome: [...tagIds] } } }, select: { userId: true }, distinct: ["userId"] });
      for (const row of rows) tagAssigned.add(row.userId);
    }
  }

  for (const access of accesses.values()) {
    if (access?.partnerCompanyId) companyIds.add(access.partnerCompanyId);
  }
  for (const companyId of normalByCompany.keys()) companyIds.add(companyId);
  for (const companyId of companyHints) companyIds.add(companyId);
  for (const companyId of productCompanies) companyIds.add(companyId);
  for (const companyId of tagCompanies) companyIds.add(companyId);
  const activeCompanies = new Set((companyIds.size
    ? await database.partnerCompany.findMany({ where: { id: { in: [...companyIds] }, status: "ACTIVE" }, select: { id: true } })
    : []).map((company) => company.id));

  const sessionIds = [...bookingListeners.values()].flatMap((sockets) => [...sockets].map((socket) => socket.sessionId));
  const activeSessions = new Set((sessionIds.length
    ? await database.session.findMany({ where: { id: { in: sessionIds }, userId: { in: userIds }, expiresAt: { gt: new Date() } }, select: { id: true } })
    : []).map((session) => session.id));

  const register = (userId: string) => {
    const sockets = bookingListeners.get(userId);
    if (!sockets) return;
    for (const socket of sockets) if (activeSessions.has(socket.sessionId)) socket.listener();
  };
  const permittedCompany = (access: AccessContext, companyId: string | null | undefined) =>
    access.workspace === "PLATFORM" || Boolean(companyId && access.partnerCompanyId === companyId && activeCompanies.has(companyId));

  for (const userId of userIds) {
    const access = accesses.get(userId);
    if (!access || !hasPermission(access, "bookings.view")) continue;
    try { assertActive(access); } catch { continue; }
    const allScope = access.owner || access.bookingScope === "ALL";
    const ownAssignments = assignedBookings.get(userId);
    let notify = false;

    if (access.workspace === "PLATFORM") {
      for (const [companyId, ids] of normalByCompany) {
        if (allScope || ids.size && ownAssignments && [...ids].some((id) => ownAssignments.has(id))) { void companyId; notify = true; break; }
      }
      if (!notify && productCompanies.size && (allScope || productAssigned.has(userId))) notify = true;
      if (!notify && tagCompanies.size && (allScope || tagAssigned.has(userId))) notify = true;
      if (!notify && companyHints.size) notify = true;
      if (!notify && (assignmentTargets.get(userId)?.size ?? 0) > 0) notify = true;
    } else if (access.partnerCompanyId && activeCompanies.has(access.partnerCompanyId)) {
      const companyId = access.partnerCompanyId, ids = normalByCompany.get(companyId);
      if (ids?.size && (allScope || ownAssignments && [...ids].some((id) => ownAssignments.has(id)))) notify = true;
      if (!notify && companyHints.has(companyId)) notify = true;
      if (!notify && productCompanies.has(companyId) && (allScope || productAssigned.has(userId))) notify = true;
      if (!notify && tagCompanies.has(companyId) && (allScope || tagAssigned.has(userId))) notify = true;
      if (!notify && (assignmentTargets.get(userId)?.size ?? 0) > 0 &&
        assignmentTargetCompanies.get(userId)?.has(companyId)) notify = true;
    }
    if (userTargets.has(userId)) notify = true;
    if (!notify) continue;
    if (access.workspace === "PARTNER" && !permittedCompany(access, access.partnerCompanyId)) continue;
    register(userId);
  }
}
export function streamCursor(userId: string, revision: bigint): string { return `${userId}:${revision}`; }
export function readStreamCursor(raw: unknown, userId: string): string | null {
  if (typeof raw !== "string" || raw.length > 80 || !raw.startsWith(`${userId}:`)) return null;
  const value = raw.slice(userId.length + 1);
  return /^(0|[1-9][0-9]{0,18})$/.test(value) ? raw : null;
}
export async function notificationStreamAccess(session: NonNullable<RequestSession>): Promise<boolean> {
  const current = await database.session.findFirst({ where: { id: session.session.id, userId: session.user.id,
    expiresAt: { gt: new Date() } }, select: { user: { select: { role: true, partnerCompanyId: true,
      twoFactorEnabled: true, partnerCompany: { select: { status: true } } } } } });
  const user = current?.user;
  if (!user || user.role !== session.user.role || user.partnerCompanyId !== session.user.partnerCompanyId) return false;
  const access = await resolveAccess(session.user.id);
  if (!access) return false;
  try { assertActive(access); } catch { return false; }
  if (access.workspace === "PLATFORM") return true;
  return Boolean(user.partnerCompanyId) && user.partnerCompany?.status === "ACTIVE";
}
export async function openNotificationStream(request: Request, response: Response) {
  const wantsChat = request.query["chat"] === "1";
  const session = response.locals["authSession"] as NonNullable<RequestSession>;
  if (!await notificationStreamAccess(session)) {
    response.status(403).json({ error: "FORBIDDEN", message: "Notification access is unavailable for this account." }); return;
  }
  if (response.destroyed) return;
  if ((listeners.get(session.user.id)?.size ?? 0) >= 6) {
    response.setHeader("retry-after", "30"); response.status(429).json({ message: "Too many live connections. Please close unused tabs." }); return;
  }
  const lease = await acquireRuntimeLease("notification-stream", session.user.id, 6).catch(() => undefined);
  if (lease === undefined) {
    response.setHeader("retry-after", "5"); response.status(503).json({ error: "LIVE_UNAVAILABLE", message: "Live updates are temporarily unavailable. Please try again shortly." }); return;
  }
  if (!lease) {
    response.setHeader("retry-after", "30"); response.status(429).json({ error: "LIVE_CONNECTION_LIMIT", message: "Too many live connections. Please close unused tabs." }); return;
  }
  if (response.destroyed) { await releaseRuntimeLease(lease.id); return; }
  let leaseRenewedAt = Date.now();
  response.status(200).set({ "content-type": "text/event-stream; charset=utf-8", "cache-control": "private, no-store",
    "x-accel-buffering": "no", "connection": "keep-alive" }); response.flushHeaders();
  let stopped = false, busy = false, queued = false, bookingAfterSync = false;
  let last = readStreamCursor(request.headers["last-event-id"] ?? request.query["cursor"], session.user.id);
  let first = true, chatPending: ChatLiveHint | null = wantsChat ? { kind: "message" } : null, unsubscribe = () => {}, unsubscribeBookings = () => {}, unsubscribeChat = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true; if (timer) clearInterval(timer); unsubscribe(); unsubscribeBookings(); unsubscribeChat();
    connections.delete(stop); response.end();
    const release = releaseRuntimeLease(lease.id).catch(() => {}).finally(() => leaseReleases.delete(release));
    leaseReleases.add(release);
  };
  const sendBookingChanged = () => {
    if (stopped || response.destroyed) return;
    // Keep the first resume/sync event first. Booking screens already fetch on
    // mount, and this booking signal follows the sync immediately.
    if (first) { bookingAfterSync = true; return; }
    if (!response.write(bookingEvent)) stop();
  };
  const pump = async () => {
    if (stopped) return;
    if (busy) { queued = true; return; }
    busy = true;
    try {
      const allowed = await notificationStreamAccess(session);
      if (stopped || response.destroyed) return;
      if (!allowed) {
        response.write(`event: access-revoked\ndata: {}\n\n`); stop(); return;
      }
      if (Date.now() - leaseRenewedAt >= 10000) {
        if (!await renewRuntimeLease(lease.id)) { response.write("event: unavailable\ndata: {}\n\n"); stop(); return; }
        leaseRenewedAt = Date.now();
      }
      const state = await database.notificationFeedState.findUnique({ where: { userId: session.user.id }, select: { revision: true } });
      if (stopped || response.destroyed) return;
      const cursor = streamCursor(session.user.id, state?.revision ?? 0n);
      if (first || cursor !== last) {
        if (!response.write(`id: ${cursor}\nevent: sync\ndata: ${JSON.stringify({ cursor, initial: first })}\n\n`)) { stop(); return; }
        last = cursor; first = false;
      }
      if (bookingAfterSync && env.BOOKING_PUSH_ENABLED === "true") {
        bookingAfterSync = false;
        sendBookingChanged();
      }
      if (chatPending) {
        const hint = chatPending; chatPending = null;
        if (chatAllowed(await resolveAccess(session.user.id)) && !response.write(`event: chat-changed\ndata: ${JSON.stringify(hint)}\n\n`)) { stop(); return; }
      }
    } catch { if (!stopped) { response.write("event: unavailable\ndata: {}\n\n"); stop(); } }
    finally { busy = false; if (queued && !stopped) { queued = false; void pump(); } }
  };
  unsubscribe = subscribe(session.user.id, () => void pump());
  if (wantsChat) unsubscribeChat = subscribeChat(session.user.id, hint => {
    const priority = { presence: 0, read: 1, message: 2 };
    if (!chatPending || priority[hint.kind] > priority[chatPending.kind]) chatPending = hint;
    void pump();
  });
  if (env.BOOKING_PUSH_ENABLED === "true") {
    unsubscribeBookings = subscribeBookings(session.user.id, { sessionId: session.session.id, listener: sendBookingChanged });
    // The first protected page read is independent of this event; the second
    // signal after LISTEN is installed closes the open/LISTEN race.
    queueBookingHint({ kind: "user", userId: session.user.id });
  }
  timer = setInterval(() => {
    if (stopped) return;
    void pump();
    if (!response.write(": heartbeat\n\n")) { stop(); }
  }, 15000);
  timer.unref(); connections.add(stop);
  response.once("close", stop); request.once("aborted", stop);
  void pump();
}
export async function closeNotificationStreams() {
  for (const close of [...connections]) close();
  await Promise.all([...leaseReleases]);
  if (retry) clearTimeout(retry); retry = undefined;
  if (bookingTimer) clearTimeout(bookingTimer); bookingTimer = undefined;
  pendingBookingHints = []; overflowed = false;
  const old = client; client = null; await old?.end().catch(() => {});
}
