import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
let fixtureDb: typeof import("../../database.js").database | undefined;
test.after(async () => { await fixtureDb?.$disconnect(); });

test("booking-page unread counts deduplicate company recipients and retain assigned-staff privacy", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  process.env["SMTP_HOST"] = "";
  const { database: db } = await import("../../database.js");
  fixtureDb = db;
  const { requestAccess } = await import("../../access-context.js");
  const { resolveAccess } = await import("../access/access.service.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BusinessMessageService } = await import("../finance/business-message.service.js");
  const tag = randomUUID();
  const company = await db.partnerCompany.create({ data: { legalName: `Unread page ${tag}`, status: "ACTIVE" } });
  const role = await db.accessRole.create({ data: { workspace: "PARTNER", partnerCompanyId: company.id, name: `Unread ${tag}`,
    bookingScope: "ASSIGNED", permissions: ["bookings.view", "bookings.messages"] } });
  const admin = await db.user.create({ data: { name: "Unread sender", email: `${tag}-sender@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  const owners = await Promise.all([0, 1].map(i => db.user.create({ data: { name: `Unread owner ${i}`, email: `${tag}-${i}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } })));
  const staff = await db.user.create({ data: { name: "Unread assigned staff", email: `${tag}-staff@example.invalid`, role: "PARTNER_STAFF", partnerCompanyId: company.id, accessRoleId: role.id, emailVerified: true } });
  const books = await Promise.all([0, 1].map(i => db.booking.create({ data: { partnerCompanyId: company.id, officialReference: `FP-UNREAD-${tag.slice(0, 8)}-${i}`, leadGuestName: "Alex guest", partnerReference: i === 1 ? "Alex" : null,
    approvalStatus: "DRAFT", createdAt: new Date(Date.now() - i * 86400000), createdByUserId: owners[0]!.id, updatedByUserId: owners[0]!.id } })));
  const messages: string[] = [];
  try {
    await db.bookingStaffAssignment.create({ data: { bookingId: books[0]!.id, userId: staff.id, assignedByUserId: owners[0]!.id } });
    for (const [booking, visibility] of [[books[0]!, "SHARED"], [books[0]!, "SHARED"], [books[0]!, "INTERNAL"], [books[1]!, "SHARED"]] as const) {
      const message = await new BusinessMessageService().create({ bookingId: booking.id, statementId: null }, null, visibility, "Unread privacy regression", admin.id);
      messages.push(message.id);
    }
    // Staff recipients are dispatched by the application after the owner DB notification.
    for (let attempt = 0; attempt < 40; attempt++) {
      if (await db.notification.count({ where: { recipientUserId: staff.id, sourceEntityId: { in: messages.slice(0, 2) } } }) === 2) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await db.notification.count({ where: { recipientUserId: staff.id, sourceEntityId: { in: messages.slice(0, 2) } } }), 2);
    const service = new BookingLifecycleService();
    const ownerPage = () => service.unifiedPage(company.id, null, 1, {}, false, owners[0]!.id);
    const initial = await ownerPage();
    assert.equal((await service.unifiedPage(company.id, null, 25, { search: "Alex" }, false, owners[0]!.id)).total, 2, "general search retains broad matches when one partner reference happens to match exactly");
    const precise = await service.unifiedPage(company.id, null, 25, { search: books[0]!.officialReference! }, false, owners[0]!.id);
    assert.equal(precise.total, 1); assert.equal(precise.drafts[0]!.id, books[0]!.id);
    assert.equal(initial.drafts[0]!.id, books[0]!.id);
    assert.equal(initial.drafts[0]!.unreadMessageCount, 2, "one count per shared message, regardless of recipients; internal/off-page messages excluded");
    await db.notification.updateMany({ where: { recipientUserId: staff.id, sourceEntityId: messages[0]! }, data: { readAt: new Date() } });
    const access = await resolveAccess(staff.id); assert.ok(access);
    const staffPage = await requestAccess.run(access, () => service.unifiedPage(company.id, null, 25, {}, false, staff.id));
    assert.equal(staffPage.total, 1);
    assert.equal(staffPage.drafts[0]!.unreadMessageCount, 1, "staff counts only their own permitted unread notifications");
    assert.equal((await ownerPage()).drafts[0]!.unreadMessageCount, 2, "another company recipient still has the first message unread");
    await db.notification.updateMany({ where: { sourceEntityId: messages[0]!, recipient: { partnerCompanyId: company.id } }, data: { readAt: new Date() } });
    assert.equal((await ownerPage()).drafts[0]!.unreadMessageCount, 1);
  } catch (error) { console.error(error); throw error; } finally {
    // Business messages are immutable. The isolated runner drops the owned
    // fixture schema rather than bypassing retention/immutability triggers.
    await db.$disconnect();
  }
});
