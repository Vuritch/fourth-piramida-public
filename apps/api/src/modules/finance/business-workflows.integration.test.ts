import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { financeMonth, financePeriod } from "@fourth-piramida/access";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = testUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testUrl).searchParams.get("schema") ?? "");
const day = 86_400_000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
type RecordId = { id: string };
type Outcome = { status: string };
type Completion = Outcome & {
  reasons: string[];
  canApprove?: boolean;
  financialPreview?: { version: number; reviewToken: string; settlementBeforeTransfers: string };
};

test("Authenticated Booking, Wallet, Finance, Statement and Dispute workflows", { skip: !isolated }, async t => {
  process.env["DATABASE_URL"] = testUrl!;
  process.env["FX_PROVIDER"] = "DISABLED";
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "1";
  process.env["SMTP_FROM"] = "workflow@example.invalid";
  process.env["SMTP_SECURE"] = "false";
  process.env["SMTP_REQUIRE_TLS"] = "false";
  delete process.env["SMTP_USER"];
  delete process.env["SMTP_PASSWORD"];
  process.env["DATA_ENCRYPTION_KEY"] = Buffer.alloc(32, 7).toString("base64");
  const documents = await mkdtemp(join(tmpdir(), "fp-business-workflow-"));
  process.env["DOCUMENT_STORAGE_DRIVER"] = "development";
  process.env["DOCUMENT_LOCAL_DIR"] = documents;
  t.after(() => rm(documents, { recursive: true, force: true }));
  const { database, databaseSchemaSql: schema } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { closeSearchDatabase } = await import("../search/search-budget.js");
  const { closeNotificationStreams } = await import("../notifications/notification-stream.js");
  const { closePdfRenderer } = await import("../documents/pdf-renderer.js");
  const { CustomerCollectionService } = await import("./customer-collection.service.js");
  const { PartnerStatementService } = await import("./partner-statement.service.js");
  const { BookingOperationalCompletionService } = await import("../bookings/booking-operational-completion.service.js");
  const { monthlyFinanceSummary, runMonthlyFinance } = await import("./monthly-finance.service.js");
  const { postLedgerEntry } = await import("./ledger-posting.js");
  const { balance, signedCents } = await import("../wallet/wallet-core.js");
  const { stageWalletMailIntents } = await import("../wallet/wallet-notifications.js");
  const { openData } = await import("../../sealed-data.js");
  const { financialRequestHash } = await import("./financial-request.js");

  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
  t.after(async () => {
    await closeNotificationStreams();
    await closePdfRenderer();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await closeSearchDatabase();
    await database.$disconnect();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const origin = process.env["WEB_ORIGIN"] ?? "http://localhost:3000";

  function request(path: string, cookie?: string, body?: object) {
    return fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { origin, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
  }

  async function api<T = unknown>(path: string, cookie: string | undefined, status: number, body?: object): Promise<T> {
    const response = await request(path, cookie, body);
    const payload = await response.json() as { data: T; message?: string };
    assert.equal(response.status, status, `${path}: ${payload.message ?? response.status}`);
    return payload.data;
  }

  function company() {
    return database.partnerCompany.create({ data: { legalName: `Workflow ${randomUUID()}`, status: "ACTIVE" } });
  }
  const password = `Fictional-${randomUUID()}!`;
  const hash = await (await auth.$context).password.hash(password);
  async function login(role: "PLATFORM_ADMIN" | "PARTNER_ADMIN", partnerCompanyId: string | null = null) {
    const user = await database.user.create({ data: {
      name: "Business workflow test", email: `workflow-${randomUUID()}@example.invalid`, emailVerified: true,
      role, partnerCompanyId, preferredLanguageCode: "en",
    } });
    await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    const result = await request("/api/auth/sign-in/email", undefined, { email: user.email, password });
    assert.equal(result.status, 200);
    const cookie = result.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    assert.ok(cookie);
    await result.body?.cancel();
    return { user, cookie };
  }
  const ownerCompany = await company();
  const otherCompany = await company();
  const admin = await login("PLATFORM_ADMIN");
  const owner = await login("PARTNER_ADMIN", ownerCompany.id);
  const other = await login("PARTNER_ADMIN", otherCompany.id);
  const actorId = admin.user.id;

  for (const code of ["USD", "EUR", "XTS"]) {
    await database.settlementCurrency.upsert({
      where: { code }, create: { code, displayName: code, isEnabled: true }, update: { isEnabled: true },
    });
  }
  const cash = await database.paymentMethod.create({ data: {
    code: "BUSINESS_TEST_CASH", name: "Fictional workflow payment", isActive: true,
    forCustomerCollection: true, createdByUserId: actorId,
  } });
  const collections = new CustomerCollectionService();
  const statements = new PartnerStatementService();

  function adjust(partnerCompanyId: string, signedAmount: string, postedAt: Date, currencyCode = "USD") {
    return postLedgerEntry(database, { data: {
      partnerCompanyId, signedAmount, postedAt, currencyCode, type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN",
      createdByUserId: actorId, sourceEntityType: "BUSINESS_WORKFLOW_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID(),
    } });
  }

  async function completedBooking(customerCurrencyCode = "USD", customerSellingAmount = "150.00") {
    const partner = await company();
    const end = new Date(Date.now() - 60_000);
    return database.booking.create({ data: {
      partnerCompanyId: partner.id, approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", businessRulesVersion: 2,
      adultCount: 1, customerCollectionMode: "FOURTH_PIRAMIDA", customerCurrencyCode, customerSellingAmount,
      expectedFpCollectionAmount: customerSellingAmount, settlementCurrencyCode: "USD",
      serviceDate: new Date(isoDay(end)), serviceStartsAt: new Date(end.getTime() - 7_200_000), serviceEndsAt: end,
      operationalCompletedAt: end, createdByUserId: actorId, updatedByUserId: actorId,
      commercialSnapshot: { create: {
        baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "100.00",
        settlementCurrencyCode: "USD", settlementAmount: "100.00", unitsPerUsd: "1.00000000", confirmedByUserId: actorId, details: {},
      } },
    } });
  }

  function receipt(booking: Awaited<ReturnType<typeof completedBooking>>, amount: string) {
    return collections.record({
      bookingId: booking.id, requestId: randomUUID(), scopePartnerCompanyId: null, collector: "FOURTH_PIRAMIDA",
      kind: "PAYMENT", amount, currencyCode: "USD", methodCode: cash.code, occurredAt: booking.serviceEndsAt!,
      reference: null, note: null, actorId,
    });
  }

  const completionPath = (id: string) => `/api/platform/bookings/submitted/${id}/complete`;
  async function postingState(bookingId: string) {
    const [booking, ledger] = await Promise.all([
      database.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { financialPostedAt: true } }),
      database.ledgerEntry.aggregate({ where: { bookingId }, _count: true, _sum: { signedAmount: true } }),
    ]);
    return { posted: Boolean(booking.financialPostedAt), entries: ledger._count, net: ledger._sum.signedAmount?.toFixed(2) ?? "0.00" };
  }

  await t.test("a published Tour books through Partner and Platform routes, then closes from Finance into Wallet", async () => {
    const code = `WORKFLOW_${randomUUID().slice(0, 8).toUpperCase()}`;
    const category = await api<RecordId>("/api/platform/catalog/categories", admin.cookie, 201, { code, name: "Workflow category" });
    const product = await api<RecordId>("/api/platform/catalog/products", admin.cookie, 201, {
      code, categoryId: category.id, name: "Workflow tour", serviceLocation: "Cairo, Egypt", bookingUnit: "PER_PERSON",
      durationMinutes: 120, bookingCutoffMinutes: 10, guestLanguageCodes: ["en"],
    });
    const status = `/api/platform/catalog/products/${product.id}/status`;
    const incomplete = await request(status, admin.cookie, { status: "PUBLISHED" });
    assert.ok([400, 409, 422].includes(incomplete.status));
    await incomplete.body?.cancel();
    await api(`/api/public/catalog/trips/${code}`, undefined, 404);
    const languages = await database.platformLanguage.findMany({ where: { isEnabled: true }, select: { code: true } });
    for (const { code: locale } of languages) {
      await database.productCategoryTranslation.upsert({
        where: { categoryId_locale: { categoryId: category.id, locale } },
        create: { categoryId: category.id, locale, name: "Workflow category" }, update: {},
      });
      const content = {
        name: "Workflow tour", shortDescription: "A fictional Cairo tour for business workflow tests.",
        highlights: ["City visit"], included: ["Guide"], notIncluded: ["Lunch"],
        pickupInformation: "Meet at the hotel lobby.", cancellationCopy: "Fictional cancellation policy.",
      };
      await database.productTranslation.upsert({
        where: { productId_locale: { productId: product.id, locale } },
        create: { productId: product.id, locale, ...content }, update: content,
      });
    }
    const now = Date.now();
    await database.product.update({ where: { id: product.id }, data: {
      ageBands: { create: [
        { code: "INFANT", minAgeYears: 0, maxAgeYears: 2 },
        { code: "CHILD", minAgeYears: 3, maxAgeYears: 11 },
        { code: "ADULT", minAgeYears: 12, maxAgeYears: null },
      ] },
      media: { create: { role: "COVER", sourceUrl: "/uploads/products/workflow.webp", mimeType: "image/webp", altText: "Fictional cover" } },
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(now - day), endDate: new Date(now + 90 * day), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [
        { chargeUnit: "ADULT", amount: "80.00", createdByUserId: actorId },
        { chargeUnit: "CHILD", amount: "35.00", createdByUserId: actorId },
        { chargeUnit: "INFANT", amount: "0.00", createdByUserId: actorId },
      ] },
    } });
    await api(status, admin.cookie, 200, { status: "PUBLISHED" });
    await api(`/api/public/catalog/trips/${code}`, undefined, 200);
    const draft = await api<RecordId & { version: number }>("/api/partner/bookings/drafts", owner.cookie, 201, {
      productId: product.id, serviceDate: isoDay(new Date(now + 7 * day)), departureLocalTime: null,
      adultCount: 2, childCount: 0, infantCount: 0, guestLanguageCode: "en", leadGuestName: "Fictional guest",
      leadGuestPhone: "+201000000000", leadGuestEmail: null, partnerReference: code, notes: null, customerCurrencyCode: "USD",
      customerSellingAmount: "200.00", settlementCurrencyCode: "USD", customerCollectionMode: "PARTNER",
      pickupHotelName: "Fictional hotel", roomNumber: "204",
    });
    const partnerPath = `/api/partner/bookings/drafts/${draft.id}`;
    const platformPath = `/api/platform/bookings/submitted/${draft.id}`;
    const quote = await api<{ settlementAmount: string }>(`${partnerPath}/quote`, owner.cookie, 200);
    assert.equal(quote.settlementAmount, "160.00");
    await api(`${partnerPath}/submit`, owner.cookie, 409, { version: draft.version + 1, acknowledgeDuplicate: false });
    const submitted = await api<{ version: number }>(`${partnerPath}/submit`, owner.cookie, 200, { version: draft.version, acknowledgeDuplicate: false });
    await api(`/api/partner/bookings/submitted/${draft.id}`, other.cookie, 404);
    await api(`${platformPath}/confirm`, admin.cookie, 200, { expectedVersion: submitted.version });
    await api(completionPath(draft.id), admin.cookie, 409, {});
    assert.equal((await postingState(draft.id)).entries, 0);
    assert.equal((await balance(database, ownerCompany.id)).reserved, 0n);
    const end = new Date(Date.now() - 60_000);
    const partnerReceipt = {
      bookingId: draft.id, requestId: randomUUID(), scopePartnerCompanyId: null, collector: "PARTNER" as const,
      kind: "PAYMENT" as const, amount: "200.00", currencyCode: "USD", methodCode: cash.code, occurredAt: end,
      reference: null, note: null, actorId,
    };
    await assert.rejects(collections.record({ ...partnerReceipt, scopePartnerCompanyId: ownerCompany.id, actorId: owner.user.id }),
      /managed by Platform Admin/);
    const recorded = await collections.record(partnerReceipt);
    assert.equal((await collections.record(partnerReceipt)).id, recorded.id);
    await database.booking.update({
      where: { id: draft.id }, data: { serviceStartsAt: new Date(end.getTime() - 7_200_000), serviceEndsAt: end },
    });
    const operational = new BookingOperationalCompletionService();
    const results = await Promise.all([operational.run(end), operational.run(end)]);
    assert.equal(results.reduce((sum, item) => sum + item.completed, 0), 1);
    assert.equal((await api<Outcome>(completionPath(draft.id), admin.cookie, 200, {})).status, "COMPLETED");
    assert.deepEqual(await postingState(draft.id), { posted: true, entries: 1, net: "160.00" });
    const before = await monthlyFinanceSummary(ownerCompany.id);
    assert.deepEqual([before.current.amountUsd, before.walletUsd], ["160.00", "0.00"]);
    const boundary = financePeriod({ period: "MONTH", month: financeMonth() }).to!;
    assert.equal((await runMonthlyFinance(boundary, ownerCompany.id)).closed, 1);
    const wallet = await api<{ total: string }>("/api/partner/wallet/accounts/self", owner.cookie, 200);
    assert.equal(wallet.total, "-160.00");
    await api(`/api/partner/wallet/accounts/${ownerCompany.id}`, other.cookie, 404);
    const after = await monthlyFinanceSummary(ownerCompany.id, {}, boundary);
    assert.deepEqual([after.current.amountUsd, after.overdueUsd], ["0.00", "160.00"]);
  });

  await t.test("a clean fully collected FP booking posts once under parallel requests", async () => {
    const booking = await completedBooking("USD", "100.00");
    await receipt(booking, "100.00");
    const completed = await Promise.all([1, 2].map(() => api<Completion>(completionPath(booking.id), admin.cookie, 200, {})));
    assert.deepEqual(completed.map(row => row.status), ["COMPLETED", "COMPLETED"]);
    assert.deepEqual(await postingState(booking.id), { posted: true, entries: 2, net: "0.00" });
    assert.equal(await database.bookingCustomerCollection.count({ where: { bookingId: booking.id } }), 1);
    assert.equal((await balance(database, booking.partnerCompanyId)).total, 0n);
  });

  await t.test("reversing a manual $150 receipt cannot recreate cash or credit Wallet", async () => {
    const booking = await completedBooking();
    const manual = await receipt(booking, "150.00");
    await collections.reverse(manual.id, null, actorId, "Fictional payment was void and never received");
    await api(completionPath(booking.id), admin.cookie, 200, {});
    const rows = await database.bookingCustomerCollection.findMany({
      where: { bookingId: booking.id }, select: { recordingSource: true, signedAmount: true },
    });
    assert.deepEqual({
      automaticallyCreated: rows.filter(row => row.recordingSource === "AUTO_COMPLETION").length,
      collectionMinor: rows.reduce((sum, row) => sum + signedCents(row.signedAmount), 0n),
      walletMinor: (await balance(database, booking.partnerCompanyId)).total,
    }, { automaticallyCreated: 0, collectionMinor: 0n, walletMinor: 0n });
  });

  await t.test("a valid collection shortfall posts automatically and settles the net balance", async () => {
    const booking = await completedBooking();
    await receipt(booking, "30.00");
    const path = completionPath(booking.id);
    const completed = await api<Completion>(path, admin.cookie, 200, {});
    assert.equal(completed.status, "COMPLETED");
    assert.deepEqual(await postingState(booking.id), { posted: true, entries: 2, net: "70.00" });
    const refreshed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.ok(refreshed.financialPostedAt);
    // Retrying completion does not duplicate ledger entries
    const retry = await api<Completion>(path, admin.cookie, 200, {});
    assert.equal(retry.status, "COMPLETED");
    assert.deepEqual(await postingState(booking.id), { posted: true, entries: 2, net: "70.00" });
  });

  await t.test("bulk completion posts a clean booking while also completing valid shortfalls and holding hard-blocked ones", async () => {
    const clean = await completedBooking("USD", "100.00");
    const partial = await completedBooking();
    const blocked = await completedBooking("XTS");
    await receipt(clean, "100.00");
    await receipt(partial, "30.00");
    await database.bookingCustomerCollection.create({ data: {
      bookingId: blocked.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", currencyCode: "XTS",
      signedAmount: "150.00", methodCode: cash.code, occurredAt: blocked.serviceEndsAt!, recordedByUserId: actorId,
    } });
    const result = await api<{ bookingId: string; status: string }[]>("/api/platform/bookings/bulk-complete", admin.cookie, 200, {
      bookingIds: [clean.id, partial.id, blocked.id],
    });
    assert.equal((await postingState(clean.id)).posted, true);
    assert.deepEqual((await postingState(partial.id)), { posted: true, entries: 2, net: "70.00" });
    assert.deepEqual((await postingState(blocked.id)), { posted: false, entries: 0, net: "0.00" });
    assert.deepEqual(result.map(row => ({ bookingId: row.bookingId, status: row.status })), [
      { bookingId: clean.id, status: "COMPLETED" },
      { bookingId: partial.id, status: "COMPLETED" },
      { bookingId: blocked.id, status: "REVIEW_REQUIRED" },
    ]);
  });

  await t.test("the completion worker automatically posts valid shortfalls without waiting for manual review", async () => {
    const booking = await completedBooking();
    await receipt(booking, "30.00");
    await new BookingOperationalCompletionService().run(new Date());
    assert.deepEqual(await postingState(booking.id), { posted: true, entries: 2, net: "70.00" });
    // Second run is idempotent
    await new BookingOperationalCompletionService().run(new Date());
    assert.deepEqual(await postingState(booking.id), { posted: true, entries: 2, net: "70.00" });
  });

  await t.test("a native receipt with missing conversion cannot be approved or posted", async () => {
    const booking = await completedBooking("XTS");
    // A legacy import can contain a native amount without its settlement conversion.
    await database.bookingCustomerCollection.create({ data: {
      bookingId: booking.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", currencyCode: "XTS",
      signedAmount: "150.00", methodCode: cash.code, occurredAt: booking.serviceEndsAt!, recordedByUserId: actorId,
    } });
    const path = completionPath(booking.id);
    const held = await api<Completion>(path, admin.cookie, 200, {});
    assert.equal(held.status, "REVIEW_REQUIRED");
    assert.ok(held.reasons.includes("MISSING_COLLECTION_FX_CONVERSION"));
    assert.ok(held.financialPreview);
    const attempted = await request(path, admin.cookie, {
      approveReviewReason: "Approve the native amount with missing conversion",
      expectedVersion: held.financialPreview.version, reviewToken: held.financialPreview.reviewToken,
    });
    await attempted.body?.cancel();
    assert.deepEqual({ approvable: held.canApprove === true, ...await postingState(booking.id) },
      { approvable: false, posted: false, entries: 0, net: "0.00" });
  });

  await t.test("a Partner deposit commits once and its ticket email recovers from a queue write failure", async () => {
    const partnerPath = "/api/partner/wallet/accounts/self";
    const adminPath = `/api/platform/wallet/accounts/${ownerCompany.id}`;
    await api(`${adminPath}/actions/method`, admin.cookie, 200, {
      name: "Fictional workflow bank", kind: "BANK_TRANSFER", currencies: ["USD"],
      details: { Account: "Fictional receiving account", Instructions: "Use your bank transaction reference" },
      status: "PUBLISHED", reason: "Publish fictional bank instructions",
    });
    const configuration = await api<{ methods: { revisions: RecordId[] }[] }>(`${partnerPath}/configuration`, owner.cookie, 200);
    const method = configuration.methods[0]?.revisions[0];
    assert.ok(method);
    const uploadProof = async () => {
      const uploaded = await fetch(`${base}${partnerPath}/receipts/WALLET_TOP_UP`, {
        method: "POST", headers: { origin, cookie: owner.cookie, "content-type": "application/pdf", "x-file-name": "workflow-proof.pdf" },
        body: `%PDF-1.7 fictional workflow receipt ${randomUUID()}`, signal: AbortSignal.timeout(20_000),
      });
      assert.equal(uploaded.status, 201);
      return (await uploaded.json() as { data: RecordId }).data;
    };
    const proof = await uploadProof();
    const input = {
      requestId: randomUUID(), methodRevisionId: method.id, receiptId: proof.id,
      amount: "20.00", currency: "USD", reference: randomUUID(),
    };
    const path = `${partnerPath}/actions/top-up`;
    await database.$executeRawUnsafe(`CREATE FUNCTION ${schema}.test_wallet_mail_write_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Test Wallet mail write failure'; END $$`);
    await database.$executeRawUnsafe(`CREATE TRIGGER test_wallet_mail_write_failure BEFORE INSERT ON ${schema}.outbound_mail FOR EACH ROW EXECUTE FUNCTION ${schema}.test_wallet_mail_write_failure()`);
    let submitted: RecordId & Outcome;
    let intent: RecordId;
    try {
      submitted = await api<RecordId & Outcome>(path, owner.cookie, 200, input);
      assert.ok(await database.walletTopUpRequest.findUnique({ where: { id: submitted.id } }));
      assert.ok((await database.financeReceipt.findUniqueOrThrow({ where: { id: proof.id } })).claimedAt);
      intent = await database.walletMailIntent.findFirstOrThrow({ where: { sourceEntityId: submitted.id, recipientId: actorId } });
      assert.equal(await database.walletMailIntent.count({ where: { sourceEntityId: submitted.id } }), 1);
      await database.walletMailIntent.update({ where: { id: intent.id }, data: { nextAttemptAt: new Date(0) } });
      assert.deepEqual(await stageWalletMailIntents(1), { staged: 0, failed: 1 });
      const pending = await database.walletMailIntent.findUniqueOrThrow({ where: { id: intent.id } });
      assert.equal(pending.attempts, 1);
      assert.equal(pending.processedAt, null);
    } finally {
      await database.$executeRawUnsafe(`DROP TRIGGER test_wallet_mail_write_failure ON ${schema}.outbound_mail`);
    }
    assert.equal(submitted.status, "PENDING_REVIEW");
    assert.equal((await api<RecordId>(path, owner.cookie, 200, input)).id, submitted.id);
    const notices = await database.notification.findMany({
      where: { sourceEntityId: submitted.id }, select: { recipientUserId: true, requiredPermission: true },
    });
    assert.deepEqual(notices, [{ recipientUserId: actorId, requiredPermission: "wallet.approve" }]);
    await database.walletMailIntent.update({ where: { id: intent.id }, data: { nextAttemptAt: new Date(0) } });
    await Promise.all([stageWalletMailIntents(1), stageWalletMailIntents(1)]);
    const queued = await database.outboundMail.findMany({ where: { envelope: { not: null } } });
    const mail = queued.map(row => JSON.parse(openData(row.envelope!, "mail-outbox")) as { html: string; accessPermission: string })
      .filter(row => row.html.includes(`itemId=${submitted.id}`));
    assert.equal(mail.length, 1);
    assert.equal(mail[0]?.accessPermission, "wallet.approve");

    const failedProof = await uploadProof();
    const failedInput = { ...input, requestId: randomUUID(), receiptId: failedProof.id, reference: randomUUID() };
    await database.$executeRawUnsafe(`CREATE TRIGGER test_wallet_intent_write_failure BEFORE INSERT ON ${schema}.wallet_mail_intents FOR EACH ROW EXECUTE FUNCTION ${schema}.test_wallet_mail_write_failure()`);
    try {
      const response = await request(path, owner.cookie, failedInput);
      assert.ok(response.status >= 500, await response.text());
      assert.equal(await database.walletTopUpRequest.count({ where: { requestId: failedInput.requestId } }), 0);
      assert.equal((await database.financeReceipt.findUniqueOrThrow({ where: { id: failedProof.id } })).claimedAt, null);
    } finally {
      await database.$executeRawUnsafe(`DROP TRIGGER test_wallet_intent_write_failure ON ${schema}.wallet_mail_intents`);
    }
  });

  async function statementFixture() {
    const start = new Date("2002-01-01T00:00:00Z");
    const end = new Date("2002-02-01T00:00:00Z");
    const company = await database.partnerCompany.create({ data: { legalName: `Statement ${randomUUID()}`, status: "ACTIVE" } });
    const holder = await login("PARTNER_ADMIN", company.id);
    await adjust(company.id, "80.00", start);
    await adjust(company.id, "-10.00", new Date(end.getTime() - 1));
    await adjust(company.id, "99.00", end);
    const statement = await api<RecordId & Outcome>("/api/platform/statements", admin.cookie, 201, {
      partnerCompanyId: company.id, currencyCode: "USD", periodStart: isoDay(start), periodEnd: isoDay(end),
    });
    return { partnerId: company.id, statement, holder };
  }

  await t.test("statement issuance freezes half-open lines and sends one scoped notice through review and acceptance", async () => {
    const { statement, holder, partnerId } = await statementFixture();
    const platform = `/api/platform/statements/${statement.id}`;
    const partner = `/api/partner/statements/${statement.id}`;
    await api(partner, holder.cookie, 404);
    await api(`${platform}/actions/ISSUE`, admin.cookie, 200, {});
    await api(`${platform}/actions/ISSUE`, admin.cookie, 409, {});
    await api(partner, other.cookie, 404);
    const detail = await statements.detail(statement.id, partnerId);
    assert.equal(detail.closingBalance.toFixed(2), "70.00");
    assert.equal(detail.lines.length, 2);
    assert.equal(await database.notification.count({ where: {
      category: "STATEMENT", recipientUserId: holder.user.id, deepLink: { contains: statement.id },
    } }), 1);
    assert.equal(await database.notification.count({ where: {
      category: "STATEMENT", recipientUserId: other.user.id, deepLink: { contains: statement.id },
    } }), 0);
    assert.equal((await api<Outcome>(`${partner}/actions/DISPUTE`, holder.cookie, 200,
      { note: "Please explain the ten dollar credit" })).status, "DISPUTED");
    assert.equal((await api<Outcome>(`${platform}/actions/RESOLVE`, admin.cookie, 200,
      { note: "Credit verified against the journal" })).status, "RESOLVED");
    assert.equal((await api<Outcome>(`${partner}/actions/ACCEPT`, holder.cookie, 200, {})).status, "CLOSED");
    assert.equal((await statements.detail(statement.id, partnerId)).closingBalance.toFixed(2), "70.00");
    assert.equal(await database.ledgerEntry.count({ where: { partnerCompanyId: partnerId } }), 3);
    assert.equal((await balance(database, partnerId)).total, 0n);
  });

  function openCase(targetId: string, targetType: "BOOKING" | "STATEMENT_LINE" = "BOOKING", requestId = randomUUID()) {
    return { targetType, targetId, requestId, subject: "Fictional disputed amount", reason: "The journal requires review before this case is closed." };
  }
  const partnerCases = "/api/partner/disputes";
  const adminCase = (id: string) => `/api/platform/disputes/${id}/actions`;
  async function bookingCase(partnerCompanyId = ownerCompany.id) {
    const booking = await database.booking.create({ data: {
      partnerCompanyId, approvalStatus: "CONFIRMED", settlementCurrencyCode: "USD",
      createdByUserId: actorId, updatedByUserId: actorId,
    } });
    return { booking, input: openCase(booking.id) };
  }

  await t.test("duplicate dispute creation, active-case filtering and reopening keep one case per target", async () => {
    const { booking, input } = await bookingCase();
    await api(partnerCases, other.cookie, 404, { ...input, requestId: randomUUID() });
    const createCase = () => api<RecordId>(partnerCases, owner.cookie, 201, input);
    const [original, replay] = await Promise.all([createCase(), createCase()]);
    assert.equal(original.id, replay.id);
    await api(partnerCases, owner.cookie, 409, { ...input, subject: "Changed subject on the same request" });
    await api(adminCase(original.id), admin.cookie, 200, { action: "RESOLVE", note: "The first review verified the amount" });
    const second = await api<RecordId>(partnerCases, owner.cookie, 201, { ...input, requestId: randomUUID() });
    await api(adminCase(original.id), admin.cookie, 409, { action: "REOPEN", note: "Attempt to reopen while a second case is active" });
    const query = `?paged=1&limit=1&status=ACTIVE&targetType=BOOKING&search=${booking.id}`;
    const page = await api<{ total: number; items: RecordId[] }>(partnerCases + query, owner.cookie, 200);
    assert.equal(page.total, 1);
    assert.deepEqual(page.items.map(row => row.id), [second.id]);
    assert.equal((await api<typeof page>(partnerCases + query, other.cookie, 200)).total, 0);
    assert.equal(await database.disputeEvent.count({ where: { disputeId: original.id } }), 2);
  });

  await t.test("a dispute decision replay rejects a changed resolution outcome on the same request ID", async () => {
    const { input } = await bookingCase();
    const dispute = await api<RecordId>(partnerCases, owner.cookie, 201, input);
    const path = adminCase(dispute.id);
    const pending = {
      action: "RESOLVE", requestId: randomUUID(), note: "Review of the provider evidence is complete",
      resolutionType: "EXTERNAL_ACTION_PENDING",
    };
    assert.equal((await api<Outcome>(path, admin.cookie, 200, pending)).status, "UNDER_REVIEW");
    assert.equal((await api<Outcome>(path, admin.cookie, 200, pending)).status, "UNDER_REVIEW");
    await api(path, admin.cookie, 409, { ...pending, resolutionType: "NO_CORRECTION_NEEDED" });
    assert.equal(await database.disputeEvent.count({ where: { disputeId: dispute.id, requestId: pending.requestId } }), 1);
  });

  await t.test("an original legacy dispute outcome survives reopening and linking a later correction", async () => {
    const partner = await company();
    const holder = await login("PARTNER_ADMIN", partner.id);
    const { booking, input } = await bookingCase(partner.id);
    const dispute = await api<RecordId>(partnerCases, holder.cookie, 201, input);
    const resolution = { action: "RESOLVE", requestId: randomUUID(), note: "Closed without a correction in the previous version" };
    await database.dispute.update({ where: { id: dispute.id }, data: { status: "RESOLVED" } });
    await database.disputeEvent.create({ data: { disputeId: dispute.id, actorId, requestId: resolution.requestId,
      requestHash: financialRequestHash(resolution.requestId, [dispute.id, actorId, "RESOLVE", resolution.note, null, null]),
      action: "RESOLVE", fromStatus: "OPEN", toStatus: "RESOLVED", note: `[Outcome: NO_CORRECTION_NEEDED] ${resolution.note}` } });
    const correction = await postLedgerEntry(database, { data: { partnerCompanyId: partner.id, bookingId: booking.id,
      currencyCode: "USD", signedAmount: "-10.00", type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", createdByUserId: actorId,
      sourceEntityType: "WORKFLOW_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID(), postedAt: new Date() } });
    const path = adminCase(dispute.id);
    await api(path, admin.cookie, 200, { action: "REOPEN", note: "New evidence arrived after the original resolution" });
    await api(path, admin.cookie, 200, { action: "LINK_CORRECTION", correctionLedgerEntryId: correction.id, note: "Link the new correction after reopening" });
    assert.equal((await api<Outcome>(path, admin.cookie, 200, resolution)).status, "RESOLVED");
    assert.equal((await database.dispute.findUniqueOrThrow({ where: { id: dispute.id } })).status, "OPEN");
    assert.equal(await database.disputeEvent.count({ where: { disputeId: dispute.id, requestId: resolution.requestId } }), 1);
  });

  await t.test("a USD statement line dispute rejects a EUR correction for the same Partner", async () => {
    const { statement, holder, partnerId } = await statementFixture();
    await api(`/api/platform/statements/${statement.id}/actions/ISSUE`, admin.cookie, 200, {});
    const line = await database.partnerStatementLine.findFirstOrThrow({ where: { statementId: statement.id } });
    const correction = await adjust(partnerId, "-5.00", new Date("2002-03-01T12:00:00Z"), "EUR");
    const dispute = await api<RecordId>(partnerCases, holder.cookie, 201, openCase(line.id, "STATEMENT_LINE"));
    const result = await request(adminCase(dispute.id), admin.cookie, {
      action: "RESOLVE", resolutionType: "CORRECTION_LINKED", correctionLedgerEntryId: correction.id,
      note: "Link proposed ledger correction to this statement line",
    });
    await result.body?.cancel();
    const saved = await database.dispute.findUniqueOrThrow({ where: { id: dispute.id } });
    assert.deepEqual([result.status, saved.status, saved.correctionLedgerEntryId], [409, "OPEN", null]);
  });
});
