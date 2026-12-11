import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("real sessions enforce partner scope, status, and platform role", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  // This schema is isolated and test files run serially. Other auth fixtures share the loopback IP.
  await database.authRateLimit.deleteMany();
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const suffix = randomUUID().replaceAll("-", "");
  const password = "test-only-password-12345";
  const passwordHash = await (await auth.$context).password.hash(password);
  const partnerIds: string[] = [];
  const userIds: string[] = [];
  let categoryId: string | undefined;
  let productId: string | undefined;
  const server = createServer(createApp());

  try {
    const partnerA = await database.partnerCompany.create({
      data: { legalName: `Partner A ${suffix}`, status: "ACTIVE" },
    });
    partnerIds.push(partnerA.id);
    const partnerB = await database.partnerCompany.create({
      data: { legalName: `Partner B ${suffix}`, status: "ACTIVE" },
    });
    partnerIds.push(partnerB.id);

    const partnerUser = await database.user.create({
      data: {
        name: "Partner A Admin",
        email: `partner-${suffix}@example.invalid`,
        emailVerified: true,
        role: "PARTNER_ADMIN",
        partnerCompanyId: partnerA.id,
      },
    });
    userIds.push(partnerUser.id);
    await database.account.create({
      data: {
        accountId: partnerUser.id,
        providerId: "credential",
        userId: partnerUser.id,
        password: passwordHash,
      },
    });

    const partnerBUser = await database.user.create({
      data: {
        name: "Partner B Admin",
        email: `partner-b-${suffix}@example.invalid`,
        emailVerified: true,
        role: "PARTNER_ADMIN",
        partnerCompanyId: partnerB.id,
      },
    });
    userIds.push(partnerBUser.id);
    await database.account.create({
      data: {
        accountId: partnerBUser.id,
        providerId: "credential",
        userId: partnerBUser.id,
        password: passwordHash,
      },
    });

    const platformUser = await database.user.create({
      data: {
        name: "Platform Admin",
        email: `platform-${suffix}@example.invalid`,
        emailVerified: true,
        role: "PLATFORM_ADMIN",
      },
    });
    userIds.push(platformUser.id);
    await database.account.create({
      data: {
        accountId: platformUser.id,
        providerId: "credential",
        userId: platformUser.id,
        password: passwordHash,
      },
    });

    const category = await database.productCategory.create({
      data: { code: `CAT_${suffix.toUpperCase()}`, name: "Test catalog category" },
    });
    categoryId = category.id;
    const product = await database.product.create({
      data: {
        code: `PRODUCT_${suffix.toUpperCase()}`,
        name: "Test catalog product",
        categoryId,
        serviceLocation: "Hurghada",
        bookingUnit: "PER_PERSON",
        status: "PUBLISHED",
        translations: {
          create: { locale: "pl", name: "Produkt testowy", shortDescription: "Opis produktu" },
        },
      },
    });
    productId = product.id;
    await database.productBasePrice.create({
      data: {
        productId,
        chargeUnit: "ADULT",
        amount: "100.00",
        createdByUserId: platformUser.id,
      },
    });
    await database.partnerProductPriceOverride.createMany({
      data: [
        {
          partnerCompanyId: partnerA.id,
          productId,
          chargeUnit: "ADULT",
          amount: "90.00",
          createdByUserId: platformUser.id,
        },
        {
          partnerCompanyId: partnerB.id,
          productId,
          chargeUnit: "ADULT",
          amount: "80.00",
          createdByUserId: platformUser.id,
        },
      ],
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    async function signIn(email: string): Promise<string> {
      const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000",
        },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(response.status, 200, await response.text());
      const sessionCookie = response.headers.getSetCookie()
        .find((cookie) => cookie.includes("session_token"));
      assert.ok(sessionCookie, "sign-in must issue a database-backed session cookie");
      return sessionCookie.split(";", 1)[0] ?? "";
    }

    const partnerCookie = await signIn(partnerUser.email);
    const ownCompany = await fetch(
      `${baseUrl}/api/partner/me?partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: partnerCookie } },
    );
    assert.equal(ownCompany.status, 200);
    const ownPayload = await ownCompany.json() as { data: { id: string } };
    assert.equal(ownPayload.data.id, partnerA.id);

    const forbiddenPlatform = await fetch(`${baseUrl}/api/platform/catalog/products`, {
      headers: { cookie: partnerCookie },
    });
    assert.equal(forbiddenPlatform.status, 403);

    const platformCookie = await signIn(platformUser.email);
    const forbiddenPartner = await fetch(`${baseUrl}/api/partner/me`, {
      headers: { cookie: platformCookie },
    });
    assert.equal(forbiddenPartner.status, 403);
    const allowedPlatform = await fetch(`${baseUrl}/api/platform/catalog/products`, {
      headers: { cookie: platformCookie },
    });
    assert.equal(allowedPlatform.status, 200);
    const forbiddenPromotions = await fetch(`${baseUrl}/api/platform/catalog/promotions`, {
      headers: { cookie: partnerCookie },
    });
    assert.equal(forbiddenPromotions.status, 403);
    const allowedPromotions = await fetch(`${baseUrl}/api/platform/catalog/promotions`, {
      headers: { cookie: platformCookie },
    });
    assert.equal(allowedPromotions.status, 200);

    const partnerCatalog = await fetch(
      `${baseUrl}/api/partner/catalog?locale=pl&partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: partnerCookie } },
    );
    assert.equal(partnerCatalog.status, 200);
    const catalogPayload = await partnerCatalog.json() as {
      data: readonly { id: string; content: { name: string }; prices: readonly { amount: string | null }[] }[];
    };
    const ownCatalogProduct = catalogPayload.data.find((item) => item.id === productId);
    assert.ok(ownCatalogProduct);
    assert.equal(ownCatalogProduct.content.name, "Produkt testowy");
    const adultPriceA = ownCatalogProduct.prices.find((p: any) => p.chargeUnit === "ADULT");
    assert.equal(adultPriceA?.amount, "90.00");

    const partnerBCookie = await signIn(partnerBUser.email);
    const partnerBCatalog = await fetch(`${baseUrl}/api/partner/catalog`, {
      headers: { cookie: partnerBCookie },
    });
    assert.equal(partnerBCatalog.status, 200);
    const partnerBPayload = await partnerBCatalog.json() as {
      data: readonly { id: string; prices: readonly { amount: string | null }[] }[];
    };
    const adultPriceB = partnerBPayload.data.find((item) => item.id === productId)?.prices.find((p: any) => p.chargeUnit === "ADULT");
    assert.equal(adultPriceB?.amount, "80.00");

    const component = await database.productPriceComponent.create({
      data: {
        productId,
        code: "PRIVATE_GROUP",
        label: "Private group",
        kind: "FLAT",
      },
    });
    await database.productComponentBasePrice.create({
      data: {
        componentId: component.id,
        amount: "110.00",
        createdByUserId: platformUser.id,
      },
    });
    await database.partnerProductComponentPriceOverride.createMany({
      data: [
        {
          partnerCompanyId: partnerA.id,
          componentId: component.id,
          amount: "95.00",
          createdByUserId: platformUser.id,
        },
        {
          partnerCompanyId: partnerB.id,
          componentId: component.id,
          amount: "85.00",
          createdByUserId: platformUser.id,
        },
      ],
    });

    const componentCatalogA = await fetch(`${baseUrl}/api/partner/catalog`, {
      headers: { cookie: partnerCookie },
    });
    const componentPayloadA = await componentCatalogA.json() as {
      data: readonly { id: string; componentPrices: readonly { amount: string | null }[] }[];
    };
    assert.equal(componentPayloadA.data.find((item) => item.id === productId)?.componentPrices[0]?.amount, "95.00");

    const componentCatalogB = await fetch(`${baseUrl}/api/partner/catalog`, {
      headers: { cookie: partnerBCookie },
    });
    const componentPayloadB = await componentCatalogB.json() as {
      data: readonly { id: string; componentPrices: readonly { amount: string | null }[] }[];
    };
    assert.equal(componentPayloadB.data.find((item) => item.id === productId)?.componentPrices[0]?.amount, "85.00");

    const optionGroup = await database.productOptionGroup.create({
      data: {
        productId,
        code: "MEAL",
        label: "Choose a meal",
        isRequired: true,
        selectionMode: "SINGLE",
      },
    });
    const paidChoice = await database.productOptionChoice.create({
      data: { groupId: optionGroup.id, code: "LUNCH", label: "Lunch" },
    });
    await database.productOptionChoice.create({
      data: { groupId: optionGroup.id, code: "WATER", label: "Water", isIncluded: true },
    });
    await database.productOptionBasePrice.create({
      data: { choiceId: paidChoice.id, unit: "BOOKING", amount: "15.00", createdByUserId: platformUser.id },
    });
    await database.partnerProductOptionPriceOverride.createMany({
      data: [
        { choiceId: paidChoice.id, partnerCompanyId: partnerA.id, unit: "BOOKING", amount: "12.00", createdByUserId: platformUser.id },
        { choiceId: paidChoice.id, partnerCompanyId: partnerB.id, unit: "BOOKING", amount: "10.00", createdByUserId: platformUser.id },
      ],
    });
    const optionCatalogA = await fetch(
      `${baseUrl}/api/partner/catalog?partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: partnerCookie } },
    );
    const optionPayloadA = await optionCatalogA.json() as {
      data: readonly { id: string; options: readonly { choices: readonly { code: string; prices: readonly { amount: string }[] }[] }[] }[];
    };
    assert.equal(optionPayloadA.data.find((item) => item.id === productId)?.options[0]?.choices.find((choice) => choice.code === "LUNCH")?.prices[0]?.amount, "12.00");
    const optionCatalogB = await fetch(`${baseUrl}/api/partner/catalog`, {
      headers: { cookie: partnerBCookie },
    });
    const optionPayloadB = await optionCatalogB.json() as {
      data: readonly { id: string; options: readonly { choices: readonly { code: string; prices: readonly { amount: string }[] }[] }[] }[];
    };
    assert.equal(optionPayloadB.data.find((item) => item.id === productId)?.options[0]?.choices.find((choice) => choice.code === "LUNCH")?.prices[0]?.amount, "10.00");

    const platformOptions = await fetch(
      `${baseUrl}/api/platform/catalog/products/${productId}/options?partnerCompanyId=${partnerA.id}`,
      { headers: { cookie: platformCookie } },
    );
    assert.equal(platformOptions.status, 200);
    const platformOptionsPayload = await platformOptions.json() as {
      data: readonly { choices: readonly { prices: readonly { effectiveAmount: string }[] }[] }[];
    };
    assert.equal(platformOptionsPayload.data[0]?.choices.find((choice) => choice.prices.length > 0)?.prices[0]?.effectiveAmount, "12.00");

    const publishedOptionWrite = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/options`, {
      method: "POST",
      headers: {
        cookie: platformCookie,
        origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ code: "EXTRA", label: "Extra", selectionMode: "SINGLE" }),
    });
    // The catalog supports editing published options; owner access stays intact.
    assert.equal(publishedOptionWrite.status, 201);

    const forbiddenOptionWrite = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/options`, {
      method: "POST",
      headers: {
        cookie: partnerCookie,
        origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ code: "HIDDEN", label: "Hidden", selectionMode: "SINGLE" }),
    });
    assert.equal(forbiddenOptionWrite.status, 403);

    const forbiddenComponentWrite = await fetch(
      `${baseUrl}/api/platform/catalog/products/${productId}/price-components`,
      {
        method: "POST",
        headers: {
          cookie: partnerCookie,
          origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ code: "OTHER", label: "Other", kind: "FLAT" }),
      },
    );
    assert.equal(forbiddenComponentWrite.status, 403);

    await database.partnerCompany.update({
      where: { id: partnerA.id },
      data: { status: "SUSPENDED" },
    });
    const blockedOperational = await fetch(`${baseUrl}/api/partner/access/operational`, {
      headers: { cookie: partnerCookie },
    });
    assert.equal(blockedOperational.status, 403);
    const blockedPayload = await blockedOperational.json() as { error: string };
    assert.equal(blockedPayload.error, "PARTNER_OPERATIONAL_ACCESS_BLOCKED");
    const blockedCatalog = await fetch(`${baseUrl}/api/partner/catalog`, {
      headers: { cookie: partnerCookie },
    });
    assert.equal(blockedCatalog.status, 403);

    await database.partnerCompany.update({
      where: { id: partnerA.id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    const archivedDirectory = await fetch(
      `${baseUrl}/api/platform/partners?paged=1&status=ARCHIVED&search=${encodeURIComponent(partnerUser.email.toUpperCase())}`,
      { headers: { cookie: platformCookie } },
    );
    assert.equal(archivedDirectory.status, 200);
    const archivedPage = await archivedDirectory.json() as {
      data: { items: { id: string; status: string }[]; total: number; stats: { archived: number; total: number } };
    };
    assert.equal(archivedPage.data.total, 1);
    assert.equal(archivedPage.data.items[0]?.id, partnerA.id);
    assert.equal(archivedPage.data.items[0]?.status, "ARCHIVED");
    assert.equal(archivedPage.data.stats.archived,
      await database.partnerCompany.count({ where: { status: "ARCHIVED" } }));
    assert.equal(archivedPage.data.stats.total, await database.partnerCompany.count());

    const allDirectory = await fetch(`${baseUrl}/api/platform/partners?paged=1&search=${suffix}&limit=1`,
      { headers: { cookie: platformCookie } });
    assert.equal(allDirectory.status, 200);
    const firstPage = await allDirectory.json() as {
      data: { items: { id: string }[]; total: number; nextCursor: string };
    };
    assert.equal(firstPage.data.total, 2);
    assert.ok(firstPage.data.nextCursor);
    const nextPageResponse = await fetch(
      `${baseUrl}/api/platform/partners?paged=1&search=${suffix}&limit=1&cursor=${firstPage.data.nextCursor}`,
      { headers: { cookie: platformCookie } },
    );
    assert.equal(nextPageResponse.status, 200);
    const nextPage = await nextPageResponse.json() as {
      data: { items: { id: string }[]; nextCursor: string | null };
    };
    assert.deepEqual(new Set([...firstPage.data.items, ...nextPage.data.items].map((item) => item.id)),
      new Set([partnerA.id, partnerB.id]));
    assert.equal(nextPage.data.nextCursor, null);

    const legacyDirectory = await fetch(`${baseUrl}/api/platform/partners`, { headers: { cookie: platformCookie } });
    assert.equal(legacyDirectory.status, 200);
    const legacyPayload = await legacyDirectory.json() as { data: { id: string }[] };
    assert.ok(legacyPayload.data.some((item) => item.id === partnerA.id));
    const bookingLookup = await fetch(`${baseUrl}/api/platform/partners/lookup`, { headers: { cookie: platformCookie } });
    assert.equal(bookingLookup.status, 200);
    const lookupPayload = await bookingLookup.json() as { data: { id: string }[] };
    assert.ok(!lookupPayload.data.some((item) => item.id === partnerA.id));
    assert.ok(lookupPayload.data.some((item) => item.id === partnerB.id));
    const archivedAccess = await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie: partnerCookie } });
    assert.equal(archivedAccess.status, 403);
    const partnerDirectory = await fetch(`${baseUrl}/api/platform/partners?paged=1&status=ARCHIVED`,
      { headers: { cookie: partnerCookie } });
    assert.equal(partnerDirectory.status, 403);

    const adminMutationHeaders = { cookie: platformCookie,
      origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000", "content-type": "application/json" };
    const forbiddenRestore = await fetch(`${baseUrl}/api/platform/partners/${partnerA.id}/status`, {
      method: "POST", headers: { ...adminMutationHeaders, cookie: partnerCookie }, body: JSON.stringify({ status: "ACTIVE" }),
    });
    assert.equal(forbiddenRestore.status, 403);
    async function changeStatus(status: string) {
      const response = await fetch(`${baseUrl}/api/platform/partners/${partnerA.id}/status`, {
        method: "POST", headers: adminMutationHeaders, body: JSON.stringify({ status, reason: "Isolated administrative restoration test" }),
      });
      assert.equal(response.status, 200, await response.text());
      const stored = await database.partnerCompany.findUniqueOrThrow({ where: { id: partnerA.id } });
      assert.equal(stored.status, status);
      assert.equal(stored.archivedAt !== null, status === "ARCHIVED");
    }
    for (const status of ["ACTIVE", "SUSPENDED", "DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "REJECTED"]) {
      await changeStatus(status);
      await changeStatus("ARCHIVED");
    }
    await changeStatus("ACTIVE");
    const revokedAccess = await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie: partnerCookie } });
    assert.equal(revokedAccess.status, 401);
    const restoredPartnerCookie = await signIn(partnerUser.email);
    const restoredAccess = await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie: restoredPartnerCookie } });
    assert.equal(restoredAccess.status, 200);
    const restoreAudit = await database.administrativeAuditEvent.findFirst({
      where: { entityId: partnerA.id, action: "PARTNER_ACTIVE" }, orderBy: { createdAt: "desc" },
    });
    assert.equal(restoreAudit?.actorId, platformUser.id);
    assert.ok(restoreAudit?.detail?.includes("Isolated administrative restoration test"));

    const operatorUrl = `${baseUrl}/api/platform/partners/${partnerA.id}/operators`;
    assert.equal((await fetch(operatorUrl)).status, 401);
    assert.equal((await fetch(operatorUrl, { headers: { cookie: restoredPartnerCookie } })).status, 403);
    const operatorsResponse = await fetch(operatorUrl, { headers: { cookie: platformCookie } });
    assert.equal(operatorsResponse.status, 200);
    const operatorsPayload = await operatorsResponse.json() as { data: { id: string; email: string }[] };
    assert.deepEqual(operatorsPayload.data.map((operator) => operator.id), [partnerUser.id]);
    const accepted = await database.partnerInvitation.create({ data: {
      partnerCompanyId: partnerA.id, name: partnerUser.name, email: partnerUser.email, status: "ACCEPTED",
      tokenHash: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
      expiresAt: new Date(Date.now() + 86400000), acceptedAt: new Date(),
      createdByUserId: platformUser.id, acceptedByUserId: partnerUser.id,
    } });
    const pendingInvite = await database.partnerInvitation.create({ data: {
      partnerCompanyId: partnerA.id, name: partnerUser.name, email: partnerUser.email,
      tokenHash: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
      expiresAt: new Date(Date.now() + 86400000), createdByUserId: platformUser.id,
    } });
    await database.account.create({ data: { userId: partnerUser.id, providerId: "google", accountId: randomUUID() } });
    const secondPartnerCookie = await signIn(partnerUser.email);
    assert.ok(await database.session.count({ where: { userId: partnerUser.id } }) >= 2);
    await changeStatus("ARCHIVED");
    assert.equal(await database.session.count({ where: { userId: partnerUser.id } }), 0);
    const firstRemovalCookie = await signIn(partnerUser.email);
    const secondRemovalCookie = await signIn(partnerUser.email);
    assert.equal(await database.session.count({ where: { userId: partnerUser.id } }), 2);
    const removeUrl = `${operatorUrl}/${partnerUser.id}`;
    const wrongCompanyRemoval = await fetch(`${operatorUrl}/${partnerBUser.id}`, { method: "DELETE", headers: adminMutationHeaders });
    assert.equal(wrongCompanyRemoval.status, 404);
    const platformRemoval = await fetch(`${operatorUrl}/${platformUser.id}`, { method: "DELETE", headers: adminMutationHeaders });
    assert.equal(platformRemoval.status, 404);
    assert.equal((await fetch(removeUrl, { method: "DELETE", headers: { ...adminMutationHeaders, cookie: partnerBCookie } })).status, 403);
    assert.equal((await fetch(removeUrl, { method: "DELETE", headers: { ...adminMutationHeaders, origin: "https://untrusted.example.invalid" } })).status, 403);
    assert.equal((await fetch(removeUrl, { method: "DELETE", headers: adminMutationHeaders })).status, 409, "The last Partner Admin remains protected.");
    const replacementOwner = await database.user.create({ data: { name: "Replacement verified owner", email: `replacement-${suffix}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partnerA.id, emailVerified: true } });
    userIds.push(replacementOwner.id);
    await database.account.create({ data: { userId: replacementOwner.id, accountId: replacementOwner.id, providerId: "credential", password: passwordHash } });
    const removals = await Promise.all([0, 1].map(() => fetch(removeUrl, { method: "DELETE", headers: adminMutationHeaders })));
    assert.deepEqual(removals.map((response) => response.status).sort(), [200, 404]);
    const removedUser = await database.user.findUniqueOrThrow({ where: { id: partnerUser.id } });
    assert.equal(removedUser.partnerCompanyId, null);
    assert.equal(removedUser.role, null);
    assert.equal(await database.session.count({ where: { userId: partnerUser.id } }), 0);
    assert.equal(await database.account.count({ where: { userId: partnerUser.id } }), 2);
    assert.equal((await database.partnerInvitation.findUniqueOrThrow({ where: { id: accepted.id } })).acceptedByUserId, partnerUser.id);
    assert.equal((await database.partnerInvitation.findUniqueOrThrow({ where: { id: pendingInvite.id } })).status, "REVOKED");
    const removalAudits = await database.administrativeAuditEvent.findMany({ where: { entityId: partnerUser.id, action: "PARTNER_OPERATOR_REMOVED" } });
    assert.equal(removalAudits.length, 1);
    assert.equal(removalAudits[0]?.actorId, platformUser.id);
    for (const cookie of [partnerCookie, restoredPartnerCookie, secondPartnerCookie, firstRemovalCookie, secondRemovalCookie]) {
      const session = await fetch(`${baseUrl}/api/auth/get-session`, { headers: { cookie } });
      assert.equal(await session.json(), null);
      assert.equal((await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie } })).status, 401);
    }
    const teamAfterRemoval = await fetch(operatorUrl, { headers: { cookie: platformCookie } });
    assert.deepEqual((await teamAfterRemoval.json() as { data: { id: string }[] }).data.map(user => user.id), [replacementOwner.id]);
    await changeStatus("ACTIVE");
    assert.equal((await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie: partnerBCookie } })).status, 200);
    const removedNewLogin = await signIn(partnerUser.email);
    assert.equal((await fetch(`${baseUrl}/api/partner/catalog`, { headers: { cookie: removedNewLogin } })).status, 403);
  } finally {
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    // Immutable payment-term and audit history stays in the owned test schema.
    await database.$disconnect();
  }
});
