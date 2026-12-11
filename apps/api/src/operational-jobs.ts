import { runMonthlyFinance } from "./modules/finance/monthly-finance.service.js";
import { runExclusiveDatabaseJob } from "@fourth-piramida/database";
import { env } from "./env.js";
import { operationalError } from "./operational-error.js";
import { database, databaseSchemaSql } from "./database.js";
import { serviceState } from "./service-state.js";
import { deliverQueuedMail, mailDeliveryConfigured } from "./mail.js";
import { stageWalletMailIntents } from "./modules/wallet/wallet-notifications.js";
import { pruneExpiredAuthRateLimits } from "./auth-rate-limit.js";
import { PaymentReminderService } from "./modules/finance/payment-reminder.service.js";
import { FinanceReceiptCleanupService } from "./modules/finance/finance-receipt-cleanup.service.js";
import { createFinanceReceiptStorage, createBookingDocumentStorage } from "./modules/bookings/booking-document-storage.js";
import { BookingOperationalCompletionService } from "./modules/bookings/booking-operational-completion.service.js";
import { LiveFxService } from "./modules/finance/live-fx.service.js";
import { BookingRequirementsService } from "./modules/bookings/booking-requirements.service.js";
import { BookingOperationalNotificationService } from "./modules/bookings/booking-operational-notifications.js";
import { BookingExceptionService } from "./modules/bookings/booking-exception.service.js";
import { BookingDocumentCleanupService } from "./modules/bookings/booking-document-cleanup.service.js";
import { cleanupProductImages } from "./modules/catalog/product-image-storage.js";
import { maintainStorage } from "./storage/storage-maintenance.js";
import { runJobWithStartupRetry } from "./operational-job-startup.js";

export async function checkFinancialIntegrity() {
  const result = await database.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '15s'");

    // 1. Daily ledger totals projection mismatches
    const projections = await tx.$queryRawUnsafe<{ projection: bigint }[]>(`
      WITH source AS (
        SELECT partner_company_id, (posted_at AT TIME ZONE 'UTC')::date AS posted_day,
          currency_code, type, SUM(signed_amount) AS signed_amount, COUNT(*) AS movement_count
        FROM ${databaseSchemaSql}.ledger_entries GROUP BY 1,2,3,4
      ), projection_errors AS (
        SELECT 1 FROM source s FULL JOIN ${databaseSchemaSql}.ledger_daily_totals p
          USING (partner_company_id, posted_day, currency_code, type)
        WHERE s.signed_amount IS DISTINCT FROM p.signed_amount OR s.movement_count IS DISTINCT FROM p.movement_count
      ) SELECT (SELECT COUNT(*) FROM projection_errors) AS projection
    `);

    // 2. Unresolved statement integrity discrepancies
    const statements = await tx.$queryRawUnsafe<{ statements: bigint; corrections: bigint }[]>(`
      SELECT
        (SELECT COUNT(*) FROM ${databaseSchemaSql}.financial_statement_integrity WHERE unresolved) AS statements,
        (SELECT COUNT(*) FROM ${databaseSchemaSql}.financial_statement_integrity WHERE reconciliation_valid) AS corrections
    `);

    // 3. MON-02 Double-entry Symmetry Invariant (Double-Spend / Unbalanced Operations)
    const unbalanced = await tx.$queryRawUnsafe<{ unbalanced: bigint }[]>(`
      SELECT COUNT(*)::bigint AS unbalanced FROM ${databaseSchemaSql}.financial_operations o
      WHERE (SELECT count(*) FROM ${databaseSchemaSql}.financial_postings p WHERE p.operation_id=o.id) < 2
         OR EXISTS (
           SELECT currency_code FROM ${databaseSchemaSql}.financial_postings p
           WHERE p.operation_id=o.id
           GROUP BY currency_code
           HAVING sum(signed_amount) <> 0
         )
    `);

    // 4. MON-02 Wallet Hold Coverage Invariant (Over-Reserved Wallets)
    const overReserved = await tx.$queryRawUnsafe<{ over_reserved: bigint }[]>(`
      SELECT COUNT(*)::bigint AS over_reserved FROM ${databaseSchemaSql}.partner_wallets w
      WHERE EXISTS (
        SELECT 1 FROM ${databaseSchemaSql}.wallet_reservations r
        WHERE r.partner_company_id=w.partner_company_id AND r.status='ACTIVE'
      )
      AND (
        (SELECT coalesce(sum(p.signed_amount), 0) FROM ${databaseSchemaSql}.financial_postings p
         JOIN ${databaseSchemaSql}.financial_operations o ON o.id=p.operation_id
         WHERE o.partner_company_id=w.partner_company_id AND p.account='WALLET')
        + coalesce((SELECT sum(m.amount_usd) FROM ${databaseSchemaSql}.monthly_finance_settlements m
                    WHERE m.partner_company_id=w.partner_company_id
                    AND m.created_at >= (SELECT min(r.created_at) FROM ${databaseSchemaSql}.wallet_reservations r WHERE r.partner_company_id=w.partner_company_id AND r.status='ACTIVE')), 0)
      ) < 0
    `);

    // 5. MON-02 Completed Unposted Tours Aging Audit (> 24 hours without postings)
    const unpostedTours = await tx.$queryRawUnsafe<{ unposted: bigint }[]>(`
      SELECT COUNT(*)::bigint AS unposted FROM ${databaseSchemaSql}.bookings b
      WHERE b.completion_status = 'COMPLETED'
        AND b.approval_status != 'DRAFT'
        AND b.operational_completed_at IS NOT NULL
        AND b.operational_completed_at < (NOW() - INTERVAL '24 hours')
        AND NOT EXISTS (
          SELECT 1 FROM ${databaseSchemaSql}.ledger_entries l WHERE l.booking_id = b.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM ${databaseSchemaSql}.financial_postings p WHERE p.booking_id = b.id
        )
    `);

    // 6. MON-02 Duplicate Bank Receipt/Reference Collision on Approved Top-ups
    const duplicateTopUps = await tx.$queryRawUnsafe<{ duplicate_topups: bigint }[]>(`
      SELECT COUNT(*)::bigint AS duplicate_topups FROM (
        SELECT reference_key FROM ${databaseSchemaSql}.wallet_top_up_requests
        WHERE status = 'APPROVED' AND reference_key != ''
        GROUP BY reference_key HAVING COUNT(*) > 1
      ) d
    `);

    return {
      projectionMismatches: Number(projections[0]?.projection ?? 0n),
      statementMismatches: Number(statements[0]?.statements ?? 0n),
      recordedStatementCorrections: Number(statements[0]?.corrections ?? 0n),
      unbalancedOperations: Number(unbalanced[0]?.unbalanced ?? 0n),
      overReservedWallets: Number(overReserved[0]?.over_reserved ?? 0n),
      unpostedCompletedTours: Number(unpostedTours[0]?.unposted ?? 0n),
      duplicateTopUpReferences: Number(duplicateTopUps[0]?.duplicate_topups ?? 0n),
    };
  }, { timeout: 20000, maxWait: 2000 });

  const counts = {
    projectionMismatches: result.projectionMismatches,
    statementMismatches: result.statementMismatches,
    unbalancedOperations: result.unbalancedOperations,
    overReservedWallets: result.overReservedWallets,
    unpostedCompletedTours: result.unpostedCompletedTours,
    duplicateTopUpReferences: result.duplicateTopUpReferences,
  };

  console.log(JSON.stringify({ event: "financial_integrity", ...counts, recordedStatementCorrections: result.recordedStatementCorrections }));

  const hasViolations =
    counts.projectionMismatches > 0 ||
    counts.statementMismatches > 0 ||
    counts.unbalancedOperations > 0 ||
    counts.overReservedWallets > 0 ||
    counts.unpostedCompletedTours > 0 ||
    counts.duplicateTopUpReferences > 0;

  if (hasViolations) {
    console.error(JSON.stringify({ event: "financial_integrity_alert", ...counts }));
    throw new FinancialIntegrityError();
  }

  return counts;
}
class FinancialIntegrityError extends Error {
  constructor() { super("Financial integrity verification found mismatches."); this.name = "FinancialIntegrityError"; }
}

export function getJobDefinitions() {
  const reminders = new PaymentReminderService();
  const receipts = new FinanceReceiptCleanupService(createFinanceReceiptStorage());
  const bookingCompletion = new BookingOperationalCompletionService();
  const liveFx = new LiveFxService();

  return [
    { key: 13, name: "monthly_finance", interval: 60000, work: async () => { const result = await runMonthlyFinance(); if (result.failures.length) throw new Error(JSON.stringify(result.failures)); return result; } },
    { key: 12, name: "storage_maintenance", interval: 3600000, work: maintainStorage },
    { key: 11, name: "booking_readiness_deadlines", interval: 15000, work: () => new BookingRequirementsService().runDeadlines() },
    { key: 10, name: "booking_document_cleanup", interval: 60000, work: async () => {
      const result = await new BookingDocumentCleanupService(createBookingDocumentStorage()).run();
      if (result.failed) throw new Error("Booking document deletion failed; cleanup will retry.");
      return result;
    } },
    { key: 9, name: "booking_operational_notifications", interval: 15000, work: () => new BookingOperationalNotificationService().run() },
    { key: 8, name: "product_image_cleanup", interval: 3600000, work: cleanupProductImages },
    { key: 1, name: "payment_reminders", interval: 3600000, work: () => reminders.run() },
    { key: 2, name: "receipt_cleanup", interval: 3600000, work: () => receipts.run() },
    { key: 3, name: "auth_rate_cleanup", interval: 3600000, work: pruneExpiredAuthRateLimits },
    { key: 4, name: "smtp_outbox", interval: 15000, work: () => deliverQueuedMail() },
    { key: 5, name: "financial_integrity", interval: 86400000, work: checkFinancialIntegrity },
    { key: 6, name: "booking_operational_completion", interval: 60000, work: async () => {
      await new (await import("./modules/bookings/booking-status-correction.service.js")).BookingStatusCorrectionService().expire();
      const requirements = await Promise.allSettled([new BookingRequirementsService().run()]);
      const completion = await bookingCompletion.run();
      const finance = await new BookingExceptionService().retryAutomaticPostings();
      const failureReasons: string[] = [];
      if (requirements[0]?.status === "rejected") {
        const reason = requirements[0].reason instanceof Error ? requirements[0].reason.message : String(requirements[0].reason);
        failureReasons.push(`Requirements check: ${reason}`);
      }
      if (completion.failed > 0) {
        failureReasons.push(`${completion.failed} booking(s) failed completion transition`);
      }
      if (completion.financialFailed > 0) {
        failureReasons.push(`${completion.financialFailed} booking(s) encountered financial posting errors`);
      }
      if (finance.failed > 0) {
        failureReasons.push(`${finance.failed} exception posting(s) failed`);
      }
      if (failureReasons.length > 0) {
        const err = new Error(`Operational completion attention required: ${failureReasons.join(" · ")}`);
        err.name = "BookingCompletionError";
        throw err;
      }
      return { completion, finance };
    } },
    { key: 7, name: "daily_live_fx", interval: 3600000, work: () => liveFx.refresh() },
    { key: 14, name: "scheduled_currency_sweeper", interval: 60000, work: async () => {
      const { applyDueScheduledCurrencies } = await import("./modules/partners/partner-currency-request.service.js");
      return applyDueScheduledCurrencies();
    } },
    { key: 15, name: "wallet_mail_intents", interval: 15000, work: async () => {
      const result = await stageWalletMailIntents();
      if (result.failed) throw new Error("Wallet email staging failed and is scheduled to retry.");
      return result;
    } },
  ];
}

function formatJobLastError(diagnostic: ReturnType<typeof operationalError>): string {
  const serialized = JSON.stringify({
    ref: diagnostic.errorRef,
    name: diagnostic.errorName,
    code: diagnostic.errorCode ?? undefined,
    hint: diagnostic.hint,
    constraint: diagnostic.constraint ?? undefined,
  });
  if (serialized.length <= 500) return serialized;
  return `[${diagnostic.errorRef.slice(0, 8)}] ${diagnostic.errorName}${diagnostic.errorCode ? ` [${diagnostic.errorCode}]` : ""}: ${diagnostic.hint}`.slice(0, 500);
}

export async function runOperationalJob(name: string) {
  const jobs = getJobDefinitions();
  const job = jobs.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown background job: ${name}`);

  const started = performance.now();
  await database.operationalJobState.upsert({
    where: { name: job.name },
    create: { name: job.name, status: "RUNNING", startedAt: new Date() },
    update: { status: "RUNNING", startedAt: new Date(), finishedAt: null },
  });

  try {
    const result = await job.work();
    const durationMs = Math.round(performance.now() - started);
    await database.operationalJobState.update({
      where: { name: job.name },
      data: {
        status: "COMPLETED",
        finishedAt: new Date(),
        durationMs,
        consecutiveFailures: 0,
        lastError: null,
      },
    });
    return { success: true, durationMs, result };
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    const diagnostic = operationalError(error);
    const lastError = formatJobLastError(diagnostic);
    await database.operationalJobState.update({
      where: { name: job.name },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        durationMs,
        consecutiveFailures: { increment: 1 },
        lastError,
      },
    });
    return { success: false, durationMs, error: lastError };
  }
}

export async function resetOperationalJob(name: string) {
  return database.operationalJobState.update({
    where: { name },
    data: {
      status: "COMPLETED",
      consecutiveFailures: 0,
      lastError: null,
    },
  });
}


/**
 * Automatically recovers any background jobs left hanging in 'RUNNING' status
 * due to abrupt worker crashes, server reboots, or execution timeouts.
 */
export async function recoverStaleOperationalJobs(maxAgeMs = 15 * 60 * 1000) {
  try {
    const staleCutoff = new Date(Date.now() - maxAgeMs);
    const staleJobs = await database.operationalJobState.findMany({
      where: {
        status: "RUNNING",
        startedAt: { lt: staleCutoff },
      },
    });
    for (const job of staleJobs) {
      await database.operationalJobState.update({
        where: { name: job.name },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          consecutiveFailures: { increment: 1 },
          lastError: JSON.stringify({
            ref: "stale-worker-recovery",
            name: "WorkerTimeoutError",
            hint: "Job exceeded execution deadline or was left in RUNNING state across a process restart. Automatically recovered.",
          }),
        },
      });
      console.warn(JSON.stringify({ event: "stale_job_recovered", job: job.name, startedAt: job.startedAt }));
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "stale_job_recovery_failed", ...operationalError(err) }));
  }
}

export function startOperationalJobs() {
  const running = new Map<number, Promise<unknown>>();
  const intervals: NodeJS.Timeout[] = [];
  let stopping = false;
  const isStopping = () => stopping || serviceState.draining;
  const jobs = getJobDefinitions().filter(({ key }) => {
    if (key === 4 || key === 15) return mailDeliveryConfigured();
    return key !== 7 || env.FX_PROVIDER !== "DISABLED";
  });
  // Preserve the short cadence of mail and booking jobs during startup.
  jobs.sort((first, second) => first.interval - second.interval);

  function run(job: (typeof jobs)[number], startup = false) {
    if (isStopping() || running.has(job.key)) return;
    const attempt = (markWorkStarted: () => void) => runExclusiveDatabaseJob(env.DATABASE_URL, job.key, async ({ signal }) => {
      if (job.key === 5) {
        const prior = await database.operationalJobState.findUnique({ where: { name: job.name } });
        if (prior?.status === "COMPLETED" && prior.finishedAt && Date.now() - prior.finishedAt.getTime() < job.interval) return;
      }
      const started = performance.now();
      await database.operationalJobState.upsert({ where: { name: job.name },
        create: { name: job.name, status: "RUNNING", startedAt: new Date() },
        update: { status: "RUNNING", startedAt: new Date(), finishedAt: null } });
      // The lock can be lost while the checkpoint is being written.
      signal.throwIfAborted();
      markWorkStarted();
      try {
        const result = await job.work();
        await database.operationalJobState.update({ where: { name: job.name }, data: { status: "COMPLETED", finishedAt: new Date(),
          durationMs: Math.round(performance.now() - started), consecutiveFailures: 0, lastError: null } });
        console.log(JSON.stringify({ event: "job_run", job: job.name, status: "completed", durationMs: Math.round(performance.now() - started), result }));
      } catch (error) {
        const diagnostic = operationalError(error);
        const failed = await database.operationalJobState.update({ where: { name: job.name }, data: { status: "FAILED", finishedAt: new Date(),
          durationMs: Math.round(performance.now() - started), consecutiveFailures: { increment: 1 },
          lastError: formatJobLastError(diagnostic) } });
        console.error(JSON.stringify({ level: "error", event: "job_failure", job: job.name, consecutiveFailures: failed.consecutiveFailures, ...diagnostic }));
        if (failed.consecutiveFailures >= 3) console.error(JSON.stringify({ level: "error", event: "operational_alert", job: job.name, consecutiveFailures: failed.consecutiveFailures, ...diagnostic }));
        throw error;
      }
    });
    const execution = startup ? runJobWithStartupRetry(attempt, isStopping, (error, attempt, delayMs) => {
      console.warn(JSON.stringify({ event: "job_startup_retry", job: job.name, attempt, delayMs, ...operationalError(error) }));
    }) : attempt(() => {});
    const operation = execution.catch((error) => { console.error(JSON.stringify({ event: "job_run", job: job.name, status: "failed", ...operationalError(error) })); })
      .finally(() => { running.delete(job.key); });
    running.set(job.key, operation);
    return operation;
  }

  const pending = jobs.values();
  async function startQueuedJobs() {
    while (!isStopping()) {
      const next = pending.next();
      if (next.done) return;
      const job = next.value;
      const timer = setInterval(() => run(job), job.interval);
      timer.unref();
      intervals.push(timer);
      await run(job, true);
    }
  }
  const startup = recoverStaleOperationalJobs().then(() => Promise.all([startQueuedJobs(), startQueuedJobs()]));
  return {
    async stop() {
      stopping = true;
      intervals.forEach(clearInterval);
      await Promise.allSettled([startup, ...running.values()]);
    },
  };
}
