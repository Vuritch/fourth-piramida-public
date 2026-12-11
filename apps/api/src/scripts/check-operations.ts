import nodemailer from "nodemailer";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../env.js";
import { database } from "../database.js";
import { EncryptedFileStore } from "../storage/encrypted-files.js";
import { randomUUID } from "node:crypto";
import { storageSummary } from "../storage/storage-accounting.js";

const workerOnly = process.argv.includes("--worker-only");
const problems: string[] = [];
async function check(name: string, work: () => Promise<unknown>) {
  try { await work(); }
  catch { problems.push(name); }
}
try {
  await check("database", () => database.$queryRaw`SELECT 1`);
  await check("worker", async () => {
    const jobs = await database.operationalJobState.findMany();
    const intervals: Record<string, number> = { smtp_outbox: 120000, payment_reminders: 3900000,
      storage_maintenance: 3900000, receipt_cleanup: 3900000, auth_rate_cleanup: 3900000, financial_integrity: 90000000,
      booking_operational_completion: 180000, product_image_cleanup: 3900000,
      booking_document_cleanup: 180000, booking_operational_notifications: 120000,
      booking_readiness_deadlines: 120000,
      ...(env.FX_PROVIDER !== "DISABLED" ? { daily_live_fx: 3900000 } : {}) };
    for (const [name, allowance] of Object.entries(intervals)) {
      const job = jobs.find((row) => row.name === name);
      if (name === "smtp_outbox" && !env.SMTP_HOST) continue;
      if (!job || job.status === "FAILED" || Date.now() - job.startedAt.getTime() > allowance) problems.push(`job:${name}`);
    }
    const aged = await database.outboundMail.count({ where: { status: { in: ["PENDING", "SENDING", "FAILED"] },
      expiresAt: { gt: new Date() }, createdAt: { lt: new Date(Date.now() - 5 * 60000) } } });
    if (aged) problems.push("aged_mail");
    const securityDelayed = await database.outboundMail.count({ where: { classification: "SECURITY", status: { in: ["PENDING", "SENDING", "FAILED"] },
      expiresAt: { gt: new Date() }, OR: [{ status: "FAILED" }, { createdAt: { lt: new Date(Date.now() - 120000) } },
        { createdAt: { lt: new Date(Date.now() - 30000) }, expiresAt: { lt: new Date(Date.now() + 600000) } }] } });
    if (securityDelayed) problems.push("delayed_security_mail");
    const overdue = await database.bookingReadinessWork.count({ where: { status: { in: ["PENDING", "RETRY"] },
      nextAttemptAt: { lte: new Date() }, deadlineAt: { lt: new Date(Date.now() - 120000) } } });
    if (overdue) problems.push("overdue_booking_deadlines");
  });
  if (!workerOnly) {
    await check("private_storage", async () => {
      if (env.DOCUMENT_STORAGE_DRIVER === "filesystem") {
        const store = new EncryptedFileStore(env.DOCUMENT_PRIVATE_DIR!, "booking-documents", Buffer.from(env.DOCUMENT_ENCRYPTION_KEY!, "base64"));
        const key = `${randomUUID()}.blob`, probe = Buffer.from("Private upload storage connectivity probe");
        try { await store.put(key, probe); if (!(await store.get(key)).equals(probe)) throw new Error(); }
        finally { await store.remove(key); }
        return;
      }
      if (!env.DOCUMENT_S3_BUCKET || !env.DOCUMENT_S3_REGION) throw new Error();
      const client = new S3Client({ region: env.DOCUMENT_S3_REGION,
        ...(env.DOCUMENT_S3_ENDPOINT ? { endpoint: env.DOCUMENT_S3_ENDPOINT } : {}),
        forcePathStyle: env.DOCUMENT_S3_FORCE_PATH_STYLE === "true", maxAttempts: 1,
        ...(env.DOCUMENT_S3_ACCESS_KEY_ID && env.DOCUMENT_S3_SECRET_ACCESS_KEY ? { credentials: {
          accessKeyId: env.DOCUMENT_S3_ACCESS_KEY_ID, secretAccessKey: env.DOCUMENT_S3_SECRET_ACCESS_KEY } } : {}) });
      try { await client.send(new HeadBucketCommand({ Bucket: env.DOCUMENT_S3_BUCKET }), { abortSignal: AbortSignal.timeout(10000) }); }
      finally { client.destroy(); }
    });
    await check("storage_capacity", async () => { if ((await storageSummary()).warning) throw new Error(); });
    await check("smtp", async () => {
      if (!env.SMTP_HOST) throw new Error();
      const transport = nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT),
        secure: env.SMTP_SECURE === "true", requireTLS: env.SMTP_REQUIRE_TLS === "true", connectionTimeout: 10000,
        greetingTimeout: 10000, socketTimeout: 10000,
        ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}) });
      try { await transport.verify(); } finally { transport.close(); }
    });
  }
  console.log(JSON.stringify({ event: "operations_check", ok: problems.length === 0, problems }));
  if (problems.length) process.exitCode = 1;
} finally { await database.$disconnect(); }
