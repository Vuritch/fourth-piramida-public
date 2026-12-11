import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));
if (isolated && testUrl) process.env["DATABASE_URL"] = testUrl;
const day = (value: string) => new Date(`${value}T12:00:00.000Z`);

test("reminder stages select the most relevant due window", async () => {
  const { reminderStage } = await import("./payment-reminder.service.js");
  const due = day("2026-09-29");
  assert.equal(reminderStage(due, day("2026-09-25")), null);
  assert.equal(reminderStage(due, day("2026-09-26")), "DUE_SOON_3");
  assert.equal(reminderStage(due, day("2026-09-29")), "DUE_TODAY");
  assert.equal(reminderStage(due, day("2026-09-30")), null);
  assert.equal(reminderStage(due, day("2026-10-02")), "OVERDUE_3");
  assert.equal(reminderStage(due, day("2026-10-06")), "OVERDUE_7");
  assert.equal(reminderStage(due, day("2026-10-13")), "OVERDUE_14");
});

test("hourly reminder runs create one snapshot and one notification per stage",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { PaymentReminderService } = await import("./payment-reminder.service.js");
    const reminders = new PaymentReminderService();
    const suffix = randomUUID().replaceAll("-", "");
    let partnerId: string | undefined;
    let userId: string | undefined;
    try {
      partnerId = (await database.partnerCompany.create({ data: {
        legalName: `Reminder ${suffix}`, status: "ACTIVE" } })).id;
      userId = (await database.user.create({ data: { name: "Reminder Partner",
        email: `reminder-${suffix}@example.invalid`, role: "PARTNER_ADMIN",
        partnerCompanyId: partnerId, emailVerified: true } })).id;
      await database.partnerPaymentTermVersion.create({ data: { partnerCompanyId: partnerId,
        mode: "DAYS_AFTER_COMPLETION", offsetDays: 1, effectiveFrom: day("2026-09-01"),
        createdByUserId: userId, reason: "Explicit one-day terms for reminder stage verification" } });
      const common = { partnerCompanyId: partnerId, currencyCode: "USD", bookingId: null,
        sourceEntityType: "TEST", origin: "PLATFORM_ADMIN" as const, createdByUserId: userId };
      await database.ledgerEntry.create({ data: { ...common, signedAmount: "100.00",
        type: "MANUAL_ADJUSTMENT", sourceEntityId: randomUUID(),
        postedAt: day("2026-09-28"), createdAt: day("2026-09-30"), idempotencyKey: `reminder:${suffix}:charge` } });
      assert.deepEqual(await reminders.run(day("2026-09-29"), partnerId),
        { partnersProcessed: 1, remindersCreated: 1, notificationsCreated: 1 });
      assert.deepEqual(await reminders.run(day("2026-09-29"), partnerId),
        { partnersProcessed: 1, remindersCreated: 0, notificationsCreated: 0 });
      assert.deepEqual(await reminders.run(day("2026-10-02"), partnerId),
        { partnersProcessed: 1, remindersCreated: 1, notificationsCreated: 1 });
      await database.ledgerEntry.create({ data: { ...common, signedAmount: "-50.00",
        type: "PARTNER_PAYMENT", sourceEntityId: randomUUID(),
        postedAt: day("2026-10-02"), createdAt: day("2026-10-03"), idempotencyKey: `reminder:${suffix}:payment` } });
      assert.deepEqual(await reminders.run(day("2026-10-06"), partnerId),
        { partnersProcessed: 1, remindersCreated: 1, notificationsCreated: 1 });
      const snapshots = await database.paymentReminder.findMany({ where: { partnerCompanyId: partnerId },
        orderBy: { createdAt: "asc" } });
      assert.deepEqual(snapshots.map((row) => row.stage).sort(),
        ["DUE_TODAY", "OVERDUE_3", "OVERDUE_7"]);
      assert.equal(snapshots.find((row) => row.stage === "OVERDUE_7")?.amount.toFixed(2), "50.00");
      assert.equal(await database.notification.count({ where: { recipientUserId: userId,
        sourceEntityType: "PAYMENT_REMINDER" } }), 3);
      await assert.rejects(database.paymentReminder.update({ where: { id: snapshots[0]!.id },
        data: { amount: "1.00" } }));
    } finally {
      // Immutable fixtures are removed with the suite's owned schema.
      await database.$disconnect();
    }
  });
