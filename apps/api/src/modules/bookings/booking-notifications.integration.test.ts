import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("booking notifications queue the recipient's translated email once and retain readable audit text", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated database is required.");
  process.env["DATABASE_URL"] = url;
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "1025";
  process.env["SMTP_FROM"] = "fixture@example.invalid";
  const { database } = await import("../../database.js");
  const { env } = await import("../../env.js");
  const { notifyBookingEvent } = await import("./booking-notifications.js");
  const { openData } = await import("../../sealed-data.js");
  const { canonicalLanguageCode, uiMessageId } = await import("@fourth-piramida/localization");
  const { uiCatalog } = await import("@fourth-piramida/localization/catalog");
  const suffix = randomUUID(), language = canonicalLanguageCode(`qaa-${suffix.slice(0, 8)}`);
  const title = "Tour guide assignment updated", body = "{reference} requires your attention.";
  assert.ok(uiCatalog.some((entry) => entry.source === title), "New booking-event titles must be included in translation imports.");
  const company = await database.partnerCompany.create({ data: { legalName: `Notification ${suffix}`, status: "ACTIVE" } });
  await database.platformLanguage.create({ data: { code: language, name: "Notification fixture", nativeName: "Notification fixture", isEnabled: true } });
  const recipient = await database.user.create({ data: { name: "Notification fixture", email: `${suffix}@example.invalid`,
    role: "PARTNER_ADMIN", partnerCompanyId: company.id, preferredLanguageCode: language } });
  const booking = await database.booking.create({ data: { partnerCompanyId: company.id, approvalStatus: "SUBMITTED", officialReference: `NOTICE-${suffix.slice(0, 12)}`,
    createdByUserId: recipient.id, updatedByUserId: recipient.id } });
  await database.uiTranslation.createMany({ data: [
    { languageCode: language, key: uiMessageId(title), value: "Translated guide change", updatedByUserId: recipient.id },
    { languageCode: language, key: uiMessageId(body), value: "Review booking {reference}", updatedByUserId: recipient.id },
  ] });
  const event = randomUUID();
  let queuedId: string | undefined;
  try {
    await database.$transaction((tx) => notifyBookingEvent(tx, booking, event, title, "PARTNER"));
    const notification = await database.notification.findFirstOrThrow({ where: { sourceEntityId: event } });
    assert.equal(notification.title, title);
    assert.equal(notification.body, `${booking.officialReference} requires your attention.`);
    const rows = await database.outboundMail.findMany({ where: { status: "PENDING", envelope: { not: null } } });
    const mail = rows.map((row) => ({ row, data: JSON.parse(openData(row.envelope!, "mail-outbox")) }))
      .find(({ data }) => data.to === recipient.email);
    assert.ok(mail); queuedId = mail.row.id;
    assert.equal(mail.data.subject, "Translated guide change");
    assert.equal(mail.data.body, [
      `Review booking ${booking.officialReference}`,
      "Guide Language: English",
      `${env.WEB_ORIGIN}/partner/bookings?bookingId=${booking.id}`,
    ].join("\n"));
    await database.$transaction((tx) => notifyBookingEvent(tx, booking, event, title, "PARTNER"));
    assert.equal(await database.notification.count({ where: { sourceEntityId: event } }), 1);
    const repeated = (await database.outboundMail.findMany({ where: { status: "PENDING", envelope: { not: null } } }))
      .filter((row) => JSON.parse(openData(row.envelope!, "mail-outbox")).to === recipient.email);
    assert.equal(repeated.length, 1);
    // No message is delivered: this test inspects encrypted queued envelopes only.
  } finally {
    if (queuedId) await database.outboundMail.delete({ where: { id: queuedId } });
    await database.notification.deleteMany({ where: { sourceEntityId: event } });
    await database.booking.delete({ where: { id: booking.id } });
    await database.uiTranslation.deleteMany({ where: { languageCode: language } });
    await cleanupOwnedUsers(database, "delete", { where: { id: recipient.id } });
    await database.platformLanguage.delete({ where: { code: language } });
    await database.partnerCompany.delete({ where: { id: company.id } });
    await database.$disconnect();
  }
});
