import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { sendPrivateFile } from "../../storage/private-preview.js";
import { queueStorageDeletion, storageNamespaces, validStorageKey } from "../../storage/storage-maintenance.js";
import { reconcileLocalStorage } from "../../storage/storage-reconciliation.js";
import { Router } from "express";
import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { z } from "zod";
import { notifyBookingEvent } from "../bookings/booking-notifications.js";
import { processMetrics } from "../../process-metrics.js";
import { storageSummary } from "../../storage/storage-accounting.js";
import {
  createBookingDocumentStorage,
  createFinanceReceiptStorage,
  createDisputeAttachmentStorage,
  createChatAttachmentStorage,
  identifyDocumentMimeType,
} from "../bookings/booking-document-storage.js";
import { productPhotoStorage } from "../catalog/product-image-storage.js";
import { runOperationalJob, resetOperationalJob, recoverStaleOperationalJobs } from "../../operational-jobs.js";

export const operationsRoutes = Router();
operationsRoutes.use(requireRole("PLATFORM_ADMIN"));
const storageFileSchema = z.object({
  namespace: z.enum(storageNamespaces),
  storageKey: z.string().max(100),
}).refine(({ namespace, storageKey }) => validStorageKey(namespace, storageKey));

operationsRoutes.use("/storage", (_request, response, next) => {
  response.setHeader("cache-control", "private, no-store");
  const access = response.locals["accessContext"] as { owner: boolean; workspace: string } | undefined;
  if (access?.owner && access.workspace === "PLATFORM") next();
  else response.status(403).json({ message: "Only the platform owner can manage stored files." });
});
operationsRoutes.get("/storage", async (_request, response, next) => {
  try {
    if (response.locals["authSession"]?.user.role !== "PLATFORM_ADMIN") { response.status(403).json({ message: "Only platform admins can review storage usage." }); return; }
    response.setHeader("cache-control", "private, no-store"); response.json({ data: await storageSummary() });
  }
  catch (error) { next(error); }
});

operationsRoutes.get("/storage/files", async (request, response, next) => {
  try {
    const rawNamespace = typeof request.query["namespace"] === "string" ? request.query["namespace"] : undefined;
    const namespace = rawNamespace && rawNamespace !== "ALL" ? rawNamespace : undefined;
    const rawPartner = typeof request.query["partnerCompanyId"] === "string" ? request.query["partnerCompanyId"] : undefined;
    const partnerCompanyId = rawPartner && rawPartner !== "ALL" ? rawPartner : undefined;
    const search = typeof request.query["search"] === "string" && request.query["search"].trim() ? request.query["search"].trim() : undefined;
    const page = Math.max(1, parseInt(String(request.query["page"] ?? "1"), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(request.query["pageSize"] ?? "10"), 10) || 10));

    const where: import("@fourth-piramida/database").Prisma.StoredUploadWhereInput = {};
    if (namespace) where.namespace = namespace;
    if (partnerCompanyId) where.partnerCompanyId = partnerCompanyId;
    if (search) where.storageKey = { contains: search, mode: "insensitive" };

    const [items, total] = await Promise.all([
      database.storedUpload.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { storageKey: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      database.storedUpload.count({ where }),
    ]);

    const companyIds = items.flatMap((i) => (i.partnerCompanyId ? [i.partnerCompanyId] : []));
    const companies = companyIds.length > 0 ? await database.partnerCompany.findMany({
      where: { id: { in: companyIds } },
      select: { id: true, legalName: true, displayName: true },
    }) : [];

    const companyMap = new Map(companies.map((c) => [c.id, c.displayName || c.legalName]));

    // Fetch entity connection details for files on the current page
    type ConnectedEntity = {
      kind: "BOOKING" | "TOUR" | "DISPUTE" | "CHAT" | "FINANCE" | "WALLET";
      id: string;
      title: string;
      subtitle?: string | null;
      url: string;
      originalFileName?: string | null;
      status?: string | null;
    };
    const connectionMap = new Map<string, ConnectedEntity>();

    const bookingDocKeys = items.filter((i) => i.namespace === "booking-documents" || i.namespace === "booking_document").map((i) => i.storageKey);
    const chatKeys = items.filter((i) => i.namespace === "chat-attachments" || i.namespace === "chat_attachment").map((i) => i.storageKey);
    const disputeKeys = items.filter((i) => i.namespace === "dispute-attachments" || i.namespace === "dispute_attachment").map((i) => i.storageKey);
    const receiptKeys = items.filter((i) => i.namespace === "finance-receipts" || i.namespace === "finance_receipt").map((i) => i.storageKey);
    const imageKeys = items.filter((i) => i.namespace === "product-images" || i.namespace === "tour_photo").map((i) => i.storageKey);

    const [bookingDocs, chatAttachments, disputeAttachments, financeReceipts, productMediaItems] = await Promise.all([
      bookingDocKeys.length > 0
        ? database.bookingDocument.findMany({
            where: { storageKey: { in: bookingDocKeys } },
            select: {
              storageKey: true,
              originalFileName: true,
              passengerOrdinal: true,
              reviewStatus: true,
              requirement: { select: { title: true } },
              booking: {
                select: {
                  id: true,
                  officialReference: true,
                  leadGuestName: true,
                  approvalStatus: true,
                  product: { select: { id: true, name: true } },
                },
              },
            },
          })
        : [],
      chatKeys.length > 0
        ? database.chatAttachment.findMany({
            where: { storageKey: { in: chatKeys } },
            select: {
              storageKey: true,
              fileName: true,
              message: {
                select: {
                  id: true,
                  conversationId: true,
                  body: true,
                  senderSide: true,
                  conversation: {
                    select: {
                      id: true,
                      partnerCompany: { select: { id: true, displayName: true, legalName: true } },
                    },
                  },
                },
              },
            },
          })
        : [],
      disputeKeys.length > 0
        ? database.disputeAttachment.findMany({
            where: { storageKey: { in: disputeKeys } },
            select: {
              storageKey: true,
              originalFileName: true,
              dispute: {
                select: {
                  id: true,
                  subject: true,
                  status: true,
                  bookingId: true,
                  booking: { select: { id: true, officialReference: true } },
                  partnerCompany: { select: { id: true, displayName: true, legalName: true } },
                },
              },
            },
          })
        : [],
      receiptKeys.length > 0
        ? database.financeReceipt.findMany({
            where: { storageKey: { in: receiptKeys } },
            select: {
              storageKey: true,
              originalFileName: true,
              purpose: true,
              bookingId: true,
              booking: { select: { id: true, officialReference: true, leadGuestName: true } },
              partnerCompanyId: true,
              partnerCompany: { select: { id: true, displayName: true, legalName: true } },
              paymentRequests: {
                select: { id: true, reference: true, amount: true, currencyCode: true, status: true },
              },
            },
          })
        : [],
      imageKeys.length > 0
        ? database.productMedia.findMany({
            where: {
              OR: imageKeys.map((k) => ({
                sourceUrl: { contains: k },
              })),
            },
            select: {
              sourceUrl: true,
              role: true,
              altText: true,
              productId: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  status: true,
                },
              },
            },
          })
        : [],
    ]);

    for (const doc of bookingDocs) {
      const ref = doc.booking?.officialReference || doc.booking?.id || "Booking";
      const desc = doc.booking?.leadGuestName
        ? `${doc.booking.leadGuestName}${doc.booking.product?.name ? ` · ${doc.booking.product.name}` : ""}`
        : (doc.booking?.product?.name ?? doc.requirement?.title ?? "");
      connectionMap.set(doc.storageKey, {
        kind: "BOOKING",
        id: doc.booking?.id ?? "",
        title: ref,
        subtitle: desc || doc.requirement?.title || doc.originalFileName || null,
        url: `/bookings?bookingId=${encodeURIComponent(doc.booking?.id ?? "")}`,
        originalFileName: doc.originalFileName,
        status: doc.booking?.approvalStatus ?? doc.reviewStatus,
      });
    }

    for (const chat of chatAttachments) {
      const p = chat.message?.conversation?.partnerCompany;
      const partnerTitle = p?.displayName || p?.legalName || "Partner Chat";
      connectionMap.set(chat.storageKey, {
        kind: "CHAT",
        id: chat.message?.conversationId ?? "",
        title: partnerTitle,
        subtitle: chat.fileName || (chat.message?.body ? chat.message.body.slice(0, 50) : null),
        url: `/chat?conversationId=${encodeURIComponent(chat.message?.conversationId ?? "")}`,
        originalFileName: chat.fileName,
        status: chat.message?.senderSide,
      });
    }

    for (const d of disputeAttachments) {
      const pName = d.dispute?.partnerCompany?.displayName || d.dispute?.partnerCompany?.legalName || "";
      const bRef = d.dispute?.booking?.officialReference ? ` · Booking ${d.dispute.booking.officialReference}` : "";
      connectionMap.set(d.storageKey, {
        kind: "DISPUTE",
        id: d.dispute?.id ?? "",
        title: d.dispute?.subject ? `Dispute: ${d.dispute.subject}` : "Dispute Claim",
        subtitle: `${pName}${bRef}`.trim() || d.originalFileName || null,
        url: `/disputes?disputeId=${encodeURIComponent(d.dispute?.id ?? "")}`,
        originalFileName: d.originalFileName,
        status: d.dispute?.status,
      });
    }

    for (const r of financeReceipts) {
      const pName = r.partnerCompany?.displayName || r.partnerCompany?.legalName || "";
      if (r.bookingId) {
        connectionMap.set(r.storageKey, {
          kind: "BOOKING",
          id: r.bookingId,
          title: `Booking ${r.booking?.officialReference || r.bookingId}`,
          subtitle: r.booking?.leadGuestName ? `${r.booking.leadGuestName} · Receipt` : (r.originalFileName || r.purpose),
          url: `/bookings?bookingId=${encodeURIComponent(r.bookingId)}`,
          originalFileName: r.originalFileName,
          status: r.purpose,
        });
      } else if (r.paymentRequests && r.paymentRequests.length > 0) {
        const pr = r.paymentRequests[0]!;
        connectionMap.set(r.storageKey, {
          kind: "FINANCE",
          id: pr.id,
          title: `Payment: ${pr.reference}`,
          subtitle: `${pName} · ${Number(pr.amount)} ${pr.currencyCode}`,
          url: `/finance?partnerId=${encodeURIComponent(r.partnerCompanyId)}`,
          originalFileName: r.originalFileName,
          status: pr.status,
        });
      } else {
        connectionMap.set(r.storageKey, {
          kind: "WALLET",
          id: r.partnerCompanyId,
          title: `Wallet Receipt · ${r.purpose}`,
          subtitle: pName || r.originalFileName || null,
          url: `/wallets?partnerCompanyId=${encodeURIComponent(r.partnerCompanyId)}`,
          originalFileName: r.originalFileName,
          status: r.purpose,
        });
      }
    }

    // Fallback for receipts referenced directly on collections or transfers
    const unlinkedReceiptKeys = receiptKeys.filter((k) => !connectionMap.has(k));
    if (unlinkedReceiptKeys.length > 0) {
      const [collections, transfers] = await Promise.all([
        database.bookingCustomerCollection.findMany({
          where: { receiptStorageKey: { in: unlinkedReceiptKeys } },
          select: {
            receiptStorageKey: true,
            bookingId: true,
            reference: true,
            signedAmount: true,
            currencyCode: true,
            booking: { select: { id: true, officialReference: true } },
          },
        }),
        database.partnerMoneyTransfer.findMany({
          where: { receiptStorageKey: { in: unlinkedReceiptKeys } },
          select: {
            receiptStorageKey: true,
            bookingId: true,
            partnerCompanyId: true,
            reference: true,
            amount: true,
            currencyCode: true,
            booking: { select: { id: true, officialReference: true } },
            partnerCompany: { select: { id: true, displayName: true, legalName: true } },
          },
        }),
      ]);

      for (const c of collections) {
        if (c.receiptStorageKey && !connectionMap.has(c.receiptStorageKey)) {
          connectionMap.set(c.receiptStorageKey, {
            kind: "BOOKING",
            id: c.bookingId,
            title: `Booking ${c.booking?.officialReference || c.bookingId}`,
            subtitle: `Collection: ${c.reference ?? ""} (${Number(c.signedAmount)} ${c.currencyCode})`,
            url: `/bookings?bookingId=${encodeURIComponent(c.bookingId)}`,
            originalFileName: null,
            status: "COLLECTION",
          });
        }
      }

      for (const t of transfers) {
        if (t.receiptStorageKey && !connectionMap.has(t.receiptStorageKey)) {
          if (t.bookingId) {
            connectionMap.set(t.receiptStorageKey, {
              kind: "BOOKING",
              id: t.bookingId,
              title: `Booking ${t.booking?.officialReference || t.bookingId}`,
              subtitle: `Transfer: ${t.reference ?? ""} (${Number(t.amount)} ${t.currencyCode})`,
              url: `/bookings?bookingId=${encodeURIComponent(t.bookingId)}`,
              originalFileName: null,
              status: "TRANSFER",
            });
          } else {
            connectionMap.set(t.receiptStorageKey, {
              kind: "FINANCE",
              id: t.partnerCompanyId,
              title: `Transfer: ${t.reference ?? ""}`,
              subtitle: `${t.partnerCompany?.displayName || t.partnerCompany?.legalName || ""} (${Number(t.amount)} ${t.currencyCode})`,
              url: `/finance?partnerId=${encodeURIComponent(t.partnerCompanyId)}`,
              originalFileName: null,
              status: "TRANSFER",
            });
          }
        }
      }
    }

    for (const m of productMediaItems) {
      const matchedKey = imageKeys.find((k) => m.sourceUrl.includes(k));
      if (matchedKey && !connectionMap.has(matchedKey)) {
        const tourTitle = m.product ? `${m.product.name} (${m.product.code})` : "Tour Catalog";
        const roleDesc = m.role === "COVER" ? "Cover photo" : "Gallery photo";
        connectionMap.set(matchedKey, {
          kind: "TOUR",
          id: m.productId,
          title: tourTitle,
          subtitle: `${roleDesc}${m.altText ? ` · ${m.altText}` : ""}`,
          url: `/products?productId=${encodeURIComponent(m.productId)}`,
          originalFileName: null,
          status: m.product?.status ?? m.role,
        });
      }
    }

    const registeredPhotos = new Set(imageKeys.length
      ? (await database.productImageUpload.findMany({ where: { fileName: { in: imageKeys } }, select: { fileName: true } })).map(photo => photo.fileName)
      : []);
    response.json({
      data: {
        items: items.map((i) => ({
          namespace: i.namespace,
          storageKey: i.storageKey,
          byteSize: Number(i.byteSize),
          state: i.state,
          createdAt: i.createdAt.toISOString(),
          checkedAt: i.checkedAt.toISOString(),
          partnerCompanyId: i.partnerCompanyId,
          partnerName: i.partnerCompanyId ? (companyMap.get(i.partnerCompanyId) ?? i.partnerCompanyId) : null,
          connected: connectionMap.get(i.storageKey) ?? null,
          canRequestDeletion: i.state === "STORED" && i.createdAt.getTime() < Date.now() - 86400000
            && storageNamespaces.some(namespace => namespace === i.namespace) && !connectionMap.has(i.storageKey) && !registeredPhotos.has(i.storageKey),
        })),
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (error) { next(error); }
});

operationsRoutes.get("/storage/reconciliation", async (_request, response, next) => {
  try { response.json({ data: await reconcileLocalStorage() }); }
  catch (error) { next(error); }
});

operationsRoutes.delete("/storage/files", async (request, response, next) => {
  try {
    const file = storageFileSchema.safeParse(request.body);
    if (!file.success) { response.status(400).json({ message: "Invalid file deletion request." }); return; }
    const actorId = response.locals["authSession"].user.id as string;
    if (!await queueStorageDeletion(file.data, actorId)) {
      response.status(409).json({ message: "This file is linked to a business record, still being processed, or no longer available." }); return;
    }
    response.status(202).json({ data: { state: "PENDING_RM" } });
  } catch (error) { next(error); }
});

operationsRoutes.post("/storage/files/bulk-delete", async (request, response, next) => {
  try {
    const body = z.object({ files: z.array(storageFileSchema).min(1).max(100) }).safeParse(request.body);
    if (!body.success) { response.status(400).json({ message: "Invalid bulk deletion request." }); return; }
    const actorId = response.locals["authSession"].user.id as string;
    const files = new Map(body.data.files.map(file => [file.namespace + "/" + file.storageKey, file]));
    let queuedCount = 0;
    for (const file of files.values()) if (await queueStorageDeletion(file, actorId)) queuedCount++;
    response.status(202).json({ data: { queuedCount, skippedCount: files.size - queuedCount } });
  } catch (error) { next(error); }
});

operationsRoutes.get("/storage/files/download", bufferedDocumentTransfer(async (request, response, next) => {
  try {
    const namespace = String(request.query["namespace"] ?? "");
    const storageKey = String(request.query["storageKey"] ?? "");

    if (!storageFileSchema.safeParse({ namespace, storageKey }).success) {
      response.status(400).json({ message: "Namespace and storageKey are required." });
      return;
    }

    let storage;
    switch (namespace) {
      case "booking-documents":
      case "booking_document":
        storage = createBookingDocumentStorage();
        break;
      case "finance-receipts":
      case "finance_receipt":
        storage = createFinanceReceiptStorage();
        break;
      case "dispute-attachments":
      case "dispute_attachment":
        storage = createDisputeAttachmentStorage();
        break;
      case "chat-attachments":
      case "chat_attachment":
        storage = createChatAttachmentStorage();
        break;
      case "product-images":
      case "tour_photo":
        storage = productPhotoStorage();
        break;
      default:
        response.status(400).json({ message: "Unsupported storage namespace." });
        return;
    }

    const buffer = await storage.get(storageKey);
    const mime = identifyDocumentMimeType(buffer) ?? "application/octet-stream";
    await sendPrivateFile(request, response, buffer, mime, storageKey, false);
  } catch (error) { next(error); }
}));

operationsRoutes.post("/jobs/:name/run", async (request, response, next) => {
  try {
    const name = String(request.params["name"]);
    const result = await runOperationalJob(name);
    response.json({ data: result });
  } catch (error) { next(error); }
});

operationsRoutes.post("/jobs/:name/reset", async (request, response, next) => {
  try {
    const name = String(request.params["name"]);
    await resetOperationalJob(name);
    response.json({ data: { reset: true } });
  } catch (error) { next(error); }
});

operationsRoutes.post("/jobs/retry-failed", async (_request, response, next) => {
  try {
    const failedJobs = await database.operationalJobState.findMany({
      where: {
        OR: [
          { status: "FAILED" },
          { consecutiveFailures: { gt: 0 } },
        ],
      },
    });

    const results = [];
    for (const job of failedJobs) {
      results.push(await runOperationalJob(job.name));
    }

    response.json({ data: { retriedCount: results.length, results } });
  } catch (error) { next(error); }
});
operationsRoutes.get("/metrics", (_request, response) => {
  response.setHeader("cache-control", "no-store");
  response.json({ data: processMetrics.snapshot() });
});
operationsRoutes.get("/booking-timing-review", async (_request, response, next) => {
  try {
    const rows = await database.booking.findMany({ where: { serviceTimingReviewReason: { not: null },
      approvalStatus: "CONFIRMED", completionStatus: { not: "COMPLETED" }, exceptionStatus: "NONE" }, take: 200,
      orderBy: [{ serviceDate: "asc" }, { id: "asc" }], select: { id: true, officialReference: true,
        serviceDate: true, serviceStartsAt: true, serviceTimingReviewReason: true,
        version: true,
        product: { select: { name: true } } } });
    response.json({ data: rows });
  } catch (error) { next(error); }
});
operationsRoutes.put("/booking-timing-review/:id", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  const body = z.object({ expectedVersion: z.number().int().nonnegative(), start: z.iso.datetime(), durationMinutes: z.number().int().min(1).max(43200), reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
  if (!id.success || !body.success) { response.status(400).json({ message: "Enter the verified tour time slot, duration and a clear review reason." }); return; }
  try {
    const result = await database.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: id.data } });
      if (!booking || booking.version !== body.data.expectedVersion || !booking.serviceTimingReviewReason || booking.serviceEndsAt || booking.completionStatus === "COMPLETED" || booking.exceptionStatus !== "NONE" || booking.approvalStatus !== "CONFIRMED") return null;
      const start = new Date(body.data.start);
      if (booking.serviceStartsAt && start.getTime() !== booking.serviceStartsAt.getTime()) return null;
      const end = new Date(start.getTime() + body.data.durationMinutes * 60000);
      const changed = await tx.booking.updateMany({ where: { id: id.data, version: body.data.expectedVersion, serviceEndsAt: null }, data: {
        serviceStartsAt: start, serviceEndsAt: end, serviceTimingSource: "ADMIN_VERIFIED_HISTORY", serviceTimingReviewReason: null, version: { increment: 1 } } });
      if (!changed.count) return null;
      const event = await tx.administrativeAuditEvent.create({ data: { actorId: response.locals["authSession"].user.id, category: "BOOKING", entityType: "BOOKING", entityId: booking.id,
        action: "LEGACY_TIMING_REVIEW_RESOLVED", detail: JSON.stringify({ originalStart: booking.serviceStartsAt, previousReview: booking.serviceTimingReviewReason, start, end, durationMinutes: body.data.durationMinutes, reason: body.data.reason }) } });
      await notifyBookingEvent(tx,booking,event.id,"Booking service timing verified by admin",start > new Date() ? "BOTH" : "ADMIN");
      return { start, end };
    });
    if (!result) { response.status(409).json({ message: "The booking changed, or the supplied tour time slot differs from its saved history. Reload the review." }); return; }
    response.json({ data: result });
  } catch (error) { next(error); }
});
operationsRoutes.get("/", async (_request, response, next) => {
  try {
    await recoverStaleOperationalJobs();
    const [version, rawJobs] = await Promise.all([
      database.$queryRaw<{ version: string }[]>`SELECT current_setting('server_version') AS version`,
      database.operationalJobState.findMany({ orderBy: { name: "asc" } }),
    ]);
    const jobs = rawJobs.map((job) => {
      let diagnostic: Record<string, unknown> | null = null;
      if (job.lastError) {
        try {
          const parsed = JSON.parse(job.lastError);
          if (parsed && typeof parsed === "object") {
            diagnostic = parsed;
          }
        } catch {
          // Not serialized JSON
        }
      }
      return {
        ...job,
        diagnostic,
      };
    });
    response.json({ data: { environment: process.env["NODE_ENV"] ?? "development", nodeVersion: process.versions.node,
      databaseVersion: version[0]?.version, checkedAt: new Date().toISOString(), jobs, metrics: processMetrics.snapshot(),
      platformMfaRequired: env.REQUIRE_PLATFORM_MFA === "true", privateStorageConfigured: env.DOCUMENT_STORAGE_DRIVER === "filesystem" || Boolean(env.DOCUMENT_S3_BUCKET && env.DOCUMENT_S3_REGION),
      encryptionConfigured: Boolean(env.DATA_ENCRYPTION_KEY) } });
  } catch (error) { next(error); }
});
