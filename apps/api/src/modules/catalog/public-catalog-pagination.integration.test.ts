import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import express from "express";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = testUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testUrl).searchParams.get("schema") ?? "");

test("Public catalog pages beyond 100 tours without duplicates or private/unpublished products", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = testUrl!;
  const { database } = await import("../../database.js");
  const { publicCatalogRoutes } = await import("./public-catalog.routes.js");
  const tag = `PAGE_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const active = await database.productCategory.create({ data: { code: tag, name: "Public pagination" } });
  const inactive = await database.productCategory.create({ data: { code: tag + "_INACTIVE", name: "Inactive", isActive: false } });
  const app = express(); app.use("/catalog", publicCatalogRoutes);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected loopback test server.");
  const base = `http://127.0.0.1:${address.port}/catalog/trips`;
  const pricedId = randomUUID();
  try {
    await database.platformLanguage.upsert({ where: { code: "en" }, update: {},
      create: { code: "en", name: "English", nativeName: "English", isDefault: true, isEnabled: true } });
    const publishedAt = new Date("2026-01-01T00:00:00Z");
    const ids = [pricedId, ...Array.from({ length: 204 }, () => randomUUID())];
    await database.product.createMany({ data: ids.map((id, i) => ({ id, code: `${tag}_${i}`, name: `Tour ${i}`,
      categoryId: active.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" as const, status: "PUBLISHED" as const, publishedAt })) });
    for (const [suffix, categoryId, status, partnerAccessMode] of [
      ["private", active.id, "PUBLISHED", "RESTRICTED"], ["draft", active.id, "DRAFT", "PUBLIC"],
      ["archived", active.id, "ARCHIVED", "PUBLIC"], ["inactive", inactive.id, "PUBLISHED", "PUBLIC"],
    ] as const) await database.product.create({ data: { code: `${tag}_${suffix.toUpperCase()}`, name: suffix,
      categoryId, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status, partnerAccessMode, publishedAt,
      archivedAt: status === "ARCHIVED" ? publishedAt : null } });
    const seen: string[] = []; let cursor: string | null = null;
    do {
      const response = await fetch(`${base}?paged=1&limit=50${cursor ? `&cursor=${cursor}` : ""}`);
      assert.equal(response.status, 200);
      const page = (await response.json() as { data: { items: { id: string; code: string }[]; nextCursor: string | null } }).data;
      assert.ok(Array.isArray(page.items)); assert.ok(page.items.length <= 50);
      seen.push(...page.items.filter((trip: { code: string }) => trip.code.startsWith(tag)).map((trip: { id: string }) => trip.id));
      assert.notEqual(page.nextCursor, cursor || ""); cursor = page.nextCursor;
    } while (cursor);
    assert.equal(seen.length, 205); assert.equal(new Set(seen).size, 205);
    assert.deepEqual(new Set(seen), new Set(ids));
    const browseUrl = base.replace(/trips$/, "browse");
    const browse = await (await fetch(`${browseUrl}?limit=12&category=${tag}`)).json() as { data: { items: any[]; total: number; catalogTotal: number; nextPage: number | null; categories: {code:string;count:number}[] } };
    assert.equal(browse.data.items.length, 12); assert.equal(browse.data.total, 205);
    assert.equal(browse.data.nextPage, 2); assert.equal(browse.data.categories.find(c => c.code === tag)?.count, 205);
    assert.ok(browse.data.items.every(item => item.options.length === 0 && item.included.length === 0));
    const fallback = await fetch(`${browseUrl}?limit=12&category=${tag}&locale=qaa`);
    assert.equal(fallback.status, 200);
    assert.match(fallback.headers.get("server-timing") ?? "", /catalog_index;desc="hit"/);
    assert.deepEqual(await fallback.json(), browse);
    const filtered = await (await fetch(`${browseUrl}?query=${encodeURIComponent("Tour 204")}&category=${tag}`)).json() as { data: { items: { code: string }[]; total: number } };
    assert.equal(filtered.data.total, 1); assert.equal(filtered.data.items[0]?.code, tag + "_204");
    assert.equal((await fetch(browseUrl + "?limit=49")).status, 400);
    const legacy = await fetch(base); assert.ok(Array.isArray((await legacy.json() as { data: unknown }).data));
    for (const query of ["paged=1&limit=201", "paged=1&limit=0", "paged=1&cursor=invalid", "paged=1&limit=1.5"]) {
      assert.equal((await fetch(`${base}?${query}`)).status, 400);
    }
    const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
    const page = await new PrismaProductCatalogRepository().pageProducts(null, 10, { status: "ARCHIVED", categoryId: active.id });
    assert.equal(page.total, 1); assert.equal(page.items[0]?.status, "ARCHIVED"); assert.ok(page.stats.archived >= 1);

    const priceOwner = await database.user.create({ data: { name: "Catalog price publisher", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const pricedQuery = `${browseUrl}?query=Tour%200&category=${tag}`;
    const priceItems = async (response: Response) => (await response.json() as { data: { items: { id: string; fromPrice: { amount: string } | null }[] } }).data.items;
    const priceBefore = await priceItems(await fetch(pricedQuery));
    assert.deepEqual(priceBefore.map(item => [item.id, item.fromPrice]), [[pricedId, null]]);
    await database.productBasePrice.create({ data: { productId: pricedId, chargeUnit: "ADULT", amount: "125.00", createdByUserId: priceOwner.id } });
    const repriced = await fetch(pricedQuery);
    assert.equal(repriced.status, 200);
    assert.match(repriced.headers.get("server-timing") ?? "", /catalog_index;desc="miss"/);
    assert.equal(Number((await priceItems(repriced))[0]?.fromPrice?.amount), 125);

    await database.product.update({ where: { id: pricedId }, data: { partnerAccessMode: "RESTRICTED" } });
    assert.deepEqual(await priceItems(await fetch(pricedQuery)), []);
    await database.product.update({ where: { id: pricedId }, data: { partnerAccessMode: "PUBLIC" } });
    assert.equal((await priceItems(await fetch(pricedQuery)))[0]?.id, pricedId);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await database.productBasePrice.deleteMany({ where: { productId: pricedId } });
    await database.product.deleteMany({ where: { categoryId: { in: [active.id, inactive.id] } } });
    await database.productCategory.deleteMany({ where: { id: { in: [active.id, inactive.id] } } });
    await database.$disconnect();
  }
});
