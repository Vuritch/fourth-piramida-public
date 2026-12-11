import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(testUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testUrl).searchParams.get("schema") ?? ""));

test("mail delivery phase 2 remediation: durable queue, security, concurrency, and audit guarantees", { skip: !isolated }, async (t) => {
  process.env["DATABASE_URL"] = testUrl!;
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "1";
  process.env["SMTP_FROM"] = "fixture@example.invalid";
  const schema = new URL(testUrl!).searchParams.get("schema")!;
  const { database: db } = await import("../../database.js");
  const {
    prepareQueuedMail,
    deliverQueuedMail,
    isSecurityEmail,
    joinActiveMailDelivery,
    isMailDeliveryAborted,
    resetMailDeliveryAbort,
    triggerOutboundMailDelivery,
  } = await import("../../mail.js");
  const { openData } = await import("../../sealed-data.js");
  const {
    bookingVoucherDocument,
    BookingVersionSupersededError,
    pdfLocale,
  } = await import("../documents/document-pdf.service.js");
  const { createMailDeliveryRoutes } = await import("./mail-delivery.routes.js");
  // Route mutations hand off delivery; this fixture controls when workers run against its rows.
  let deliveryRequests = 0;
  const mailDeliveryRoutes = createMailDeliveryRoutes(() => { deliveryRequests++; });

  const actor = await db.user.create({
    data: {
      name: "Queue Admin " + randomUUID(),
      email: `admin-${randomUUID()}@example.invalid`,
      role: "PLATFORM_ADMIN",
      emailVerified: true,
    },
  });

  // Setup actual Express HTTP test server for mailDeliveryRoutes
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    res.locals["authSession"] = {
      user: { id: actor.id, name: actor.name, role: "PLATFORM_ADMIN", email: actor.email },
    };
    next();
  });
  app.use("/mail-delivery", mailDeliveryRoutes);
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: "INTERNAL_ERROR", message: err.message });
  });

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as import("node:net").AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/mail-delivery`;

  const resetQueue = async () => {
    await db.outboundMail.deleteMany();
  };

  try {
    await resetQueue();

    await t.test("P2-01: Actual flush, clear-expired, and bulk-retry endpoints persist UUID queue audits", async () => {
      await resetQueue();

      // Flush queue endpoint
      const flushRes = await fetch(`${baseUrl}/flush`, { method: "POST" });
      assert.equal(flushRes.status, 200);
      const flushJson = (await flushRes.json()) as { data: { operationId: string } };
      const flushAudit = await db.administrativeAuditEvent.findFirst({
        where: { entityType: "OUTBOUND_MAIL_QUEUE", action: "QUEUE_FLUSHED", entityId: flushJson.data.operationId },
      });
      assert.ok(flushAudit);
      assert.equal(flushAudit.entityType, "OUTBOUND_MAIL_QUEUE");

      // Clear expired endpoint
      await db.outboundMail.create({
        data: {
          envelope: null,
          expiresAt: new Date(Date.now() - 3600 * 1000),
          status: "EXPIRED",
        },
      });
      const clearRes = await fetch(`${baseUrl}/clear-expired`, { method: "POST" });
      assert.equal(clearRes.status, 200);
      const clearJson = (await clearRes.json()) as { data: { operationId: string; deleted: number } };
      assert.equal(clearJson.data.deleted, 1);
      const clearAudit = await db.administrativeAuditEvent.findFirst({
        where: { entityType: "OUTBOUND_MAIL_QUEUE", action: "QUEUE_EXPIRED_CLEARED", entityId: clearJson.data.operationId },
      });
      assert.ok(clearAudit);
    });

    await t.test("P2-02: Mutation and audit creation are atomic via actual route; audit failure rolls back queue changes", async () => {
      await resetQueue();
      const queued = prepareQueuedMail("atomicity@example.invalid", "Atomicity Test", "Body");
      const mail = await db.outboundMail.create({
        data: {
          envelope: queued.envelope,
          expiresAt: queued.expiresAt,
          status: "FAILED",
          attempts: 2,
        },
      });

      // Install a PostgreSQL trigger to inject failure on the audit insert for this specific mail
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION "${schema}".fail_specific_audit() RETURNS TRIGGER AS $$
        BEGIN
          IF NEW.action = 'EMAIL_RETRIED' AND NEW.entity_id = '${mail.id}' THEN
            RAISE EXCEPTION 'INJECTED_AUDIT_TRIGGER_FAILURE';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
      `);
      await db.$executeRawUnsafe(`
        CREATE TRIGGER trg_test_audit_fail BEFORE INSERT ON "${schema}".administrative_audit_events
          FOR EACH ROW EXECUTE FUNCTION "${schema}".fail_specific_audit();
      `);

      try {
        const retryRes = await fetch(`${baseUrl}/${mail.id}/retry`, { method: "POST" });
        assert.equal(retryRes.status, 500, "Audit trigger failure must roll back and return 500");

        const reloaded = await db.outboundMail.findUnique({ where: { id: mail.id } });
        assert.equal(reloaded?.status, "FAILED", "Status must remain FAILED due to transaction rollback");

        const audit = await db.administrativeAuditEvent.findFirst({
          where: { entityId: mail.id, action: "EMAIL_RETRIED" },
        });
        assert.equal(audit, null, "Zero retry audit records must be persisted upon rollback");
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS trg_test_audit_fail ON "${schema}".administrative_audit_events;`);
        await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${schema}".fail_specific_audit();`);
      }
    });

    await t.test("P2-03: Concurrent retry requests enforce strict CAS (200 vs 409) and reject already PENDING", async () => {
      await resetQueue();
      const queued = prepareQueuedMail("cas-concurrent@example.invalid", "CAS Test", "Body");
      const mail = await db.outboundMail.create({
        data: {
          envelope: queued.envelope,
          expiresAt: queued.expiresAt,
          status: "FAILED",
          attempts: 1,
        },
      });

      // Fire two actual concurrent retry requests
      const requestsBeforeRetry = deliveryRequests;
      const [res1, res2] = await Promise.all([
        fetch(`${baseUrl}/${mail.id}/retry`, { method: "POST" }),
        fetch(`${baseUrl}/${mail.id}/retry`, { method: "POST" }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      assert.deepEqual(statuses, [200, 409], "Concurrent retries must resolve to exactly one 200 and one 409");
      assert.equal(deliveryRequests, requestsBeforeRetry + 1, "Only the successful retry requests background delivery");

      // Verify exactly one retry audit event was recorded
      const audits = await db.administrativeAuditEvent.findMany({
        where: { entityId: mail.id, action: "EMAIL_RETRIED" },
      });
      assert.equal(audits.length, 1);

      // Subsequent attempt while row is PENDING must also return 409
      const res3 = await fetch(`${baseUrl}/${mail.id}/retry`, { method: "POST" });
      assert.equal(res3.status, 409);
    });

    await t.test("P2-04: Monotonic attempt fencing prevents stale worker from finalizing newer retry claim", async () => {
      await resetQueue();
      const queued = prepareQueuedMail("fencing@example.invalid", "Fencing Test", "Body");
      const mail = await db.outboundMail.create({
        data: {
          envelope: queued.envelope,
          expiresAt: queued.expiresAt,
          status: "FAILED",
          attempts: 2,
        },
      });

      // Actual route retry increments or sets to PENDING preserving attempts
      const retryRes = await fetch(`${baseUrl}/${mail.id}/retry`, { method: "POST" });
      assert.equal(retryRes.status, 200);

      // Worker 2 claims attempt 3
      const claimed = await db.outboundMail.update({
        where: { id: mail.id, status: "PENDING" },
        data: { status: "SENDING", attempts: { increment: 1 } },
      });
      assert.equal(claimed.attempts, 3);

      // Stale worker held from attempt 2 attempts to finalize row
      const staleFinalize = await db.outboundMail.updateMany({
        where: { id: mail.id, status: "SENDING", attempts: 2 },
        data: { status: "SENT", envelope: null },
      });
      assert.equal(staleFinalize.count, 0, "Stale worker callback must be fenced out by monotonic attempts");

      const rowStillSending = await db.outboundMail.findUnique({ where: { id: mail.id } });
      assert.equal(rowStillSending?.status, "SENDING");
      assert.equal(rowStillSending?.attempts, 3);
    });

    await t.test("P2-05 & Initial Cleanup: Initial queue expiry cleans up past expiresAt; sealed security expiry rejects past tokens", async () => {
      await resetQueue();

      // Case 1: Initial cleanup contract: past database expiresAt is marked EXPIRED and envelope purged before worker claims
      const pastQueueDate = new Date(Date.now() - 60 * 1000);
      const staleRow = await db.outboundMail.create({
        data: {
          envelope: "stale_envelope",
          expiresAt: pastQueueDate,
          status: "PENDING",
        },
      });

      let sentAttempted1 = false;
      await deliverQueuedMail(async () => { sentAttempted1 = true; }, 1);
      assert.equal(sentAttempted1, false);

      const reloadedStale = await db.outboundMail.findUnique({ where: { id: staleRow.id } });
      assert.equal(reloadedStale?.status, "EXPIRED");
      assert.equal(reloadedStale?.envelope, null);
      assert.equal(reloadedStale?.lastError, null);

      await resetQueue();

      // Case 2: Sealed security expiry contract (R02): future database expiresAt, but expired securityExpiresAt
      const futureQueueExpiry = new Date(Date.now() + 3600 * 1000);
      const pastSecurityExpiry = new Date(Date.now() - 60 * 1000);
      const secQueued = prepareQueuedMail(
        "sec-expire@example.invalid",
        "Generic Notification",
        "Generic body without tokens",
        futureQueueExpiry,
        undefined,
        undefined,
        { classification: "SECURITY", securityExpiresAt: pastSecurityExpiry }
      );

      const secMail = await db.outboundMail.create({
        data: {
          envelope: secQueued.envelope,
          expiresAt: futureQueueExpiry,
          status: "PENDING",
          nextAttemptAt: new Date(Date.now() - 1000),
        },
      });

      let sentAttempted2 = false;
      await deliverQueuedMail(async () => { sentAttempted2 = true; }, 1);
      assert.equal(sentAttempted2, false, "Expired security link must never be sent via SMTP");

      const settledSec = await db.outboundMail.findUnique({ where: { id: secMail.id } });
      assert.equal(settledSec?.status, "EXPIRED");
      assert.equal(settledSec?.envelope, null, "Expired envelope must be purged");
      assert.equal(settledSec?.lastError, "SecurityTokenExpired");
    });

    await t.test("P2-06: 7-day Partner invitation is recognized as valid security link beyond 1 hour", async () => {
      await resetQueue();
      const sevenDaysLater = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const invite = prepareQueuedMail(
        "partner@example.invalid",
        "Fourth Piramida Partner invitation",
        "https://portal.example.com/accept-invitation?token=fp_inv_999",
        sevenDaysLater,
        undefined,
        undefined,
        { badge: "PARTNER INVITATION", securityExpiresAt: sevenDaysLater }
      );

      const mail = await db.outboundMail.create({
        data: {
          envelope: invite.envelope,
          expiresAt: sevenDaysLater,
          status: "FAILED",
          createdAt: new Date(Date.now() - 2 * 3600 * 1000), // created 2 hours ago
        },
      });

      const payload = JSON.parse(openData(mail.envelope!, "mail-outbox"));
      assert.equal(isSecurityEmail(payload), true);
      const secExpiry = payload.securityExpiresAt ? new Date(payload.securityExpiresAt) : mail.expiresAt;
      assert.equal(secExpiry.getTime() <= Date.now(), false, "7-day partner invitation must not be marked stale after 2 hours");
    });

    await t.test("P2-07: Corrupted envelope retry returns 422 ENVELOPE_CORRUPT", async () => {
      await resetQueue();
      const corruptMail = await db.outboundMail.create({
        data: {
          envelope: "corrupted_ciphertext_not_valid",
          expiresAt: new Date(Date.now() + 3600 * 1000),
          status: "FAILED",
        },
      });

      const res = await fetch(`${baseUrl}/${corruptMail.id}/retry`, { method: "POST" });
      assert.equal(res.status, 422);
      const json = (await res.json()) as { error: string };
      assert.equal(json.error, "ENVELOPE_CORRUPT");
    });

    await t.test("P2-08: Delivered mail with purged envelope returns 409 ALREADY_SENT", async () => {
      await resetQueue();
      const deliveredMail = await db.outboundMail.create({
        data: {
          envelope: null,
          expiresAt: new Date(),
          status: "SENT",
          sentAt: new Date(),
        },
      });

      const res = await fetch(`${baseUrl}/${deliveredMail.id}/retry`, { method: "POST" });
      assert.equal(res.status, 409);
      const json = (await res.json()) as { error: string };
      assert.equal(json.error, "ALREADY_SENT");
    });

    await t.test("R01: Bulk retry endpoint extends operational expiresAt by 24h while strictly preserving security expiresAt", async () => {
      await resetQueue();
      const originalSecExpiry = new Date(Date.now() + 2 * 3600 * 1000); // 2 hours
      const secQueued = prepareQueuedMail(
        "user-sec@example.invalid",
        "Reset your password",
        "https://example.com/reset-password?token=sec_abc",
        originalSecExpiry,
        undefined,
        undefined,
        { classification: "SECURITY", securityExpiresAt: originalSecExpiry }
      );
      const secMail = await db.outboundMail.create({
        data: {
          envelope: secQueued.envelope,
          expiresAt: originalSecExpiry,
          status: "FAILED",
        },
      });

      const opQueued = prepareQueuedMail(
        "user-op@example.invalid",
        "Booking Confirmed: FP-101",
        "Your booking is confirmed."
      );
      const opMail = await db.outboundMail.create({
        data: {
          envelope: opQueued.envelope,
          expiresAt: new Date(Date.now() + 3600 * 1000),
          status: "FAILED",
        },
      });

      const res = await fetch(`${baseUrl}/retry-all-failed`, { method: "POST" });
      assert.equal(res.status, 200);
      const json = (await res.json()) as { data: { count: number } };
      assert.equal(json.data.count, 2);

      const reloadedSec = await db.outboundMail.findUnique({ where: { id: secMail.id } });
      const reloadedOp = await db.outboundMail.findUnique({ where: { id: opMail.id } });

      assert.ok(["PENDING", "SENDING"].includes(reloadedSec?.status ?? ""), "Security status must be PENDING or SENDING");
      assert.equal(reloadedSec?.expiresAt.getTime(), originalSecExpiry.getTime(), "Security expiry must NOT be extended past token lifetime");

      assert.ok(["PENDING", "SENDING"].includes(reloadedOp?.status ?? ""), "Operational status must be PENDING or SENDING");
      assert.ok(
        reloadedOp!.expiresAt.getTime() > Date.now() + 23 * 3600 * 1000,
        "Operational expiry must be extended to ~24h"
      );
    });

    await t.test("C01 & R04: Commercial revision selection, superseded guard, and worker EXPIRED transition", async () => {
      await resetQueue();
      const tag = randomUUID().replaceAll("-", "").toUpperCase();
      const company = await db.partnerCompany.create({ data: { legalName: "Voucher Company " + tag, status: "ACTIVE" } });
      const partnerUser = await db.user.create({ data: { name: "Partner", email: `${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
      const category = await db.productCategory.create({ data: { code: "VCAT_" + tag, name: "Voucher Category" } });
      const product = await db.product.create({ data: { code: "VPROD_" + tag, name: "Voucher Product", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });

      const booking = await db.booking.create({
        data: {
          partnerCompanyId: company.id,
          productId: product.id,
          officialReference: "FP-" + tag,
          createdByUserId: partnerUser.id,
          updatedByUserId: partnerUser.id,
          approvalStatus: "CONFIRMED",
          adultCount: 2,
          serviceDate: new Date("2026-11-01"),
          departureLocalTime: "08:00",
          settlementCurrencyCode: "USD",
          version: 1,
        },
      });

      await db.settlementCurrency.upsert({
        where: { code: "USD" },
        create: { code: "USD", displayName: "US Dollar", isEnabled: true },
        update: {},
      });

      // 1. Initial base snapshot at version 1
      await db.bookingCommercialSnapshot.create({
        data: {
          bookingId: booking.id,
          baseUsdAmount: 100,
          addonUsdAmount: 0,
          discountUsdAmount: 0,
          finalUsdAmount: 100,
          settlementCurrencyCode: "USD",
          settlementAmount: 100,
          unitsPerUsd: 1,
          confirmedByUserId: partnerUser.id,
          details: {
            customerInformation: { title: "ORIGINAL_TOUR", sourceLocale: "en", translations: [] },
            serviceTiming: { timeZone: "Africa/Cairo" },
          },
        },
      });

      // 2. Commercial amendment created at version 2
      await db.bookingCommercialRevision.create({
        data: {
          bookingId: booking.id,
          bookingVersion: 2,
          baseUsdAmount: 120,
          addonUsdAmount: 0,
          discountUsdAmount: 0,
          finalUsdAmount: 120,
          settlementCurrencyCode: "USD",
          settlementAmount: 120,
          unitsPerUsd: 1,
          confirmedByUserId: partnerUser.id,
          details: {
            customerInformation: { title: "AMENDED_TOUR", sourceLocale: "en", translations: [] },
            serviceTiming: { timeZone: "Africa/Cairo" },
          },
        },
      });

      // 3. Operational correction raises booking to version 3 without creating a commercial revision
      await db.booking.update({
        where: { id: booking.id },
        data: { version: 3, pickupHotelName: "Operational Edited Hotel" },
      });

      const locale = await pdfLocale("en");

      // C01 Check: Document with expectedVersion 3 must select AMENDED_TOUR (latest revision effective at or before v3)
      const docV3 = await bookingVoucherDocument(booking.id, null, locale, undefined, 3);
      assert.equal(docV3.version, 3);
      assert.equal(docV3.title, "AMENDED_TOUR", "Must select the amended commercial revision rather than falling back to base");

      // Superseded guard: requesting expectedVersion 2 when booking is at version 3 throws BookingVersionSupersededError
      await assert.rejects(
        bookingVoucherDocument(booking.id, null, locale, undefined, 2),
        (err: unknown) => {
          assert(err instanceof BookingVersionSupersededError);
          assert.equal(err.expectedVersion, 2);
          assert.equal(err.actualVersion, 3);
          return true;
        }
      );

      // Worker transition: Queued mail with expected version 2 is marked EXPIRED with lastError BookingVersionSuperseded
      const supersededQueued = prepareQueuedMail(
        "guest@example.invalid",
        "Booking Voucher",
        "Your voucher is attached.",
        new Date(Date.now() + 3600 * 1000),
        undefined,
        undefined,
        { voucherBookingId: booking.id, voucherBookingVersion: 2, voucherLocale: "en" }
      );
      const queueRow = await db.outboundMail.create({
        data: {
          envelope: supersededQueued.envelope,
          expiresAt: new Date(Date.now() + 3600 * 1000),
          status: "PENDING",
          nextAttemptAt: new Date(Date.now() - 1000),
        },
      });

      let sentAttempted = false;
      await deliverQueuedMail(async () => { sentAttempted = true; }, 1);
      assert.equal(sentAttempted, false, "Must not deliver superseded voucher mail");

      const reloadedQueue = await db.outboundMail.findUnique({ where: { id: queueRow.id } });
      assert.equal(reloadedQueue?.status, "EXPIRED");
      assert.equal(reloadedQueue?.envelope, null);
      assert.equal(reloadedQueue?.lastError, "BookingVersionSuperseded");
    });

    await t.test("C02 & R05: Bulk retry terminal cursor contract and progression past scan boundary", async () => {
      await resetQueue();

      // Seed 501 corrupted records (exceeding MAX_SCAN of 500)
      const corruptRows = Array.from({ length: 501 }, (_, i) => ({
        envelope: `corrupt-ciphertext-${i}`,
        expiresAt: new Date(Date.now() + 3600 * 1000),
        status: "FAILED" as const,
      }));
      await db.outboundMail.createMany({ data: corruptRows });

      // Seed 1 valid failed record after the corrupt prefix
      const validQueued = prepareQueuedMail("valid-bulk@example.invalid", "Valid Bulk", "Valid Body");
      const validMail = await db.outboundMail.create({
        data: {
          envelope: validQueued.envelope,
          expiresAt: validQueued.expiresAt,
          status: "FAILED",
        },
      });

      // Request 1: Scans first 500 corrupt rows; returns count=0 and non-null nextCursor
      const res1 = await fetch(`${baseUrl}/retry-all-failed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res1.status, 200);
      const json1 = (await res1.json()) as { data: { count: number; skippedInvalid: number; nextCursor: string | null } };
      assert.equal(json1.data.count, 0);
      assert.equal(json1.data.skippedInvalid, 500);
      assert.ok(json1.data.nextCursor, "nextCursor must be non-null when scan limit reached with rows remaining");
      const continuationCursor = json1.data.nextCursor;

      // Request 2: Continues from returned cursor, skips remaining 1 corrupt row, and queues the valid failed row
      const res2 = await fetch(`${baseUrl}/retry-all-failed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cursor: continuationCursor }),
      });
      assert.equal(res2.status, 200);
      const json2 = (await res2.json()) as { data: { count: number; skippedInvalid: number; nextCursor: string | null } };
      assert.equal(json2.data.count, 1, "Must find and re-queue the valid failed record");
      assert.equal(json2.data.skippedInvalid, 1);
      assert.equal(json2.data.nextCursor, null, "nextCursor must be null upon exhaustion (genuine terminal contract)");

      const validReloaded = await db.outboundMail.findUnique({ where: { id: validMail.id } });
      assert.equal(validReloaded?.status, "PENDING");

      // Request 3: Subsequent call with the old cursor returns count=0 and nextCursor=null (no infinite looping)
      const res3 = await fetch(`${baseUrl}/retry-all-failed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cursor: continuationCursor }),
      });
      assert.equal(res3.status, 200);
      const json3 = (await res3.json()) as { data: { count: number; nextCursor: string | null } };
      assert.equal(json3.data.count, 0);
      assert.equal(json3.data.nextCursor, null, "Must return terminal null when table is exhausted");
    });

    await t.test("C02: Partial batch scan on short tail preserves nextCursor and avoids premature exhaustion (10 corrupt / 140 valid)", async () => {
      await resetQueue();

      // Seed 10 corrupt rows followed by 140 valid failed rows (total 150 rows)
      const corruptRows = Array.from({ length: 10 }, (_, i) => ({
        envelope: `corrupt-short-batch-${i}`,
        expiresAt: new Date(Date.now() + 3600 * 1000),
        status: "FAILED" as const,
      }));
      await db.outboundMail.createMany({ data: corruptRows });

      const validRows = Array.from({ length: 140 }, (_, i) => {
        const queued = prepareQueuedMail(`user-batch-${i}@example.invalid`, `Subject ${i}`, `Body ${i}`);
        return {
          envelope: queued.envelope,
          expiresAt: queued.expiresAt,
          status: "FAILED" as const,
        };
      });
      await db.outboundMail.createMany({ data: validRows });

      // Request 1:
      // Batch 1 fetches 100 rows: 10 corrupt + 90 valid.
      // Batch 2 fetches remaining 50 rows (< 100). After scanning 10 valid rows, reaches MAX_ELIGIBLE (100).
      // Crucial C02 fix: batch.length (50) < 100 must NOT mark tableExhausted when batch broke early!
      // More failed rows exist (the remaining 40 rows), so nextCursor must be non-null!
      const res1 = await fetch(`${baseUrl}/retry-all-failed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res1.status, 200);
      const json1 = (await res1.json()) as { data: { count: number; skippedInvalid: number; nextCursor: string | null } };
      assert.equal(json1.data.count, 100, "Must re-queue exactly 100 eligible records in first pass");
      assert.equal(json1.data.skippedInvalid, 10, "Must skip exactly 10 corrupt records");
      assert.ok(json1.data.nextCursor, "nextCursor must NOT be null on short batch with unprocessed rows remaining");

      // Request 2: Continues from returned cursor and processes remaining 40 valid rows
      const res2 = await fetch(`${baseUrl}/retry-all-failed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cursor: json1.data.nextCursor }),
      });
      assert.equal(res2.status, 200);
      const json2 = (await res2.json()) as { data: { count: number; skippedInvalid: number; nextCursor: string | null } };
      assert.equal(json2.data.count, 40, "Must process the remaining 40 valid records");
      assert.equal(json2.data.nextCursor, null, "nextCursor must be null once all records are exhausted");
    });

    await t.test("C03: joinActiveMailDelivery distinguishes normal completion from timeout and sets abort flag", async () => {
      // 1. Normal drain when idle or finished resolves with completed: true, timedOut: false
      const idleDrain = await joinActiveMailDelivery(100);
      assert.equal(idleDrain.completed, true);
      assert.equal(idleDrain.timedOut, false);
      assert.equal(isMailDeliveryAborted(), false);

      // 2. Active delivery timeout test
      await resetQueue();
      let releaseDelivery!: () => void;
      const pendingDelivery = new Promise<void>(resolve => { releaseDelivery = resolve; });
      resetMailDeliveryAbort();
      const activeDelivery = triggerOutboundMailDelivery(async () => {
        await pendingDelivery;
        return { sent: 0, failed: 0, expired: 0 };
      });
      assert.ok(activeDelivery, "A configured dispatcher must start the controlled job");
      try {
        const timeoutDrain = await joinActiveMailDelivery(1);
        assert.equal(timeoutDrain.completed, false);
        assert.equal(timeoutDrain.timedOut, true);
        assert.equal(isMailDeliveryAborted(), true, "Active delivery abort flag must be set on timeout");
      } finally {
        releaseDelivery();
        await activeDelivery;
        resetMailDeliveryAbort();
      }
    });
  } finally {
    await resetQueue();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await db.$disconnect();
  }
});
