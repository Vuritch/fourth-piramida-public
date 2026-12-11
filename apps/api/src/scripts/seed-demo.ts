import { database } from "../database.js";
import { auth } from "../auth.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";
import { defaultLanguageCode } from "../modules/localization/default-language.js";

// Stable IDs and upserts make this seed safe to rerun in a disposable schema.
const adminId = "00000000-0000-4000-8000-000000000101";
const partnerId = "00000000-0000-4000-8000-000000000102";
const partnerUserId = "00000000-0000-4000-8000-000000000103";
try {
  assertSampleSeedAllowed();
  const password = process.env["SEED_DEMO_PASSWORD"] ?? "local-disposable-demo-password";
  if (password.length < 12 || password.length > 128) throw new Error("The demo password must contain 12–128 characters.");
  const passwordHash = await (await auth.$context).password.hash(password);
  const locale = await defaultLanguageCode();
  await database.$transaction(async (tx) => {
    await tx.partnerCompany.upsert({ where: { id: partnerId }, update: {},
      create: { id: partnerId, legalName: "Disposable Demo Partner", status: "ACTIVE" } });
    for (const user of [
      { id: adminId, email: "platform-demo@example.invalid", name: "Demo Platform", role: "PLATFORM_ADMIN" as const, partnerCompanyId: null },
      { id: partnerUserId, email: "partner-demo@example.invalid", name: "Demo Partner", role: "PARTNER_ADMIN" as const, partnerCompanyId: partnerId },
    ]) {
      await tx.user.upsert({ where: { id: user.id }, update: {}, create: { ...user, emailVerified: true } });
      await tx.account.upsert({ where: { id: user.id }, update: {}, create: {
        id: user.id, userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
    }
    const category = await tx.productCategory.upsert({ where: { code: "DEMO_CATEGORY" }, update: {},
      create: { code: "DEMO_CATEGORY", name: "Demo tours" } });
    const product = await tx.product.upsert({ where: { code: "DEMO_TOUR" }, update: {}, create: {
      code: "DEMO_TOUR", name: "Demo Tour", categoryId: category.id, serviceLocation: "Hurghada", bookingUnit: "PER_GROUP",
      translations: { create: { locale, name: "Demo Tour", shortDescription: "A disposable demonstration product" } } } });
    await tx.productBasePrice.upsert({ where: { id: "00000000-0000-4000-8000-000000000104" }, update: {}, create: {
      id: "00000000-0000-4000-8000-000000000104", productId: product.id, chargeUnit: "UNIT", amount: "100.00", createdByUserId: adminId } });
  });
  console.log(JSON.stringify({ event: "repeatable_demo_seed", status: "completed" }));
} finally { await database.$disconnect(); }
