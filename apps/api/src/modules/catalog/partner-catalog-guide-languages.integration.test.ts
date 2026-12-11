import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "");

test("partner catalog summarizes upcoming scheduled languages without exposing guide identities", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { PrismaPartnerCatalogRepository } = await import("./prisma-partner-catalog.repository.js");
  const code = `LANG_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const company = await database.partnerCompany.create({ data: { legalName: code, status: "ACTIVE" } });
  const category = await database.productCategory.create({ data: { code, name: "Language tours" } });
  const product = await database.product.create({ data: { code, name: "Scheduled language tour", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "REQUIRED", guestLanguageCodes: ["ar", "en", "de", "es", "it"] } });
  const guides = await Promise.all([true, false].map((isActive) => database.guide.create({ data: {
    name: `Internal coverage ${code} ${isActive}`, languageCodes: ["ar", "en", "de", "es", "it", "fr"], isActive,
  } })));
  const now = Date.now();
  const firstSunday = new Date(now + 14 * 86_400_000);
  firstSunday.setUTCHours(0, 0, 0, 0);
  firstSunday.setUTCDate(firstSunday.getUTCDate() + (7 - firstSunday.getUTCDay()) % 7);
  const scheduled = (languageCode: string, offsetDays: number, departureLocalTime = "09:00") => {
    const serviceDate = new Date(firstSunday.getTime() + offsetDays * 86_400_000);
    const startsAt = new Date(serviceDate.toISOString().slice(0, 10) + "T" + departureLocalTime + ":00Z");
    return { productId: product.id, guideId: guides[0]!.id, languageCode, serviceDate, departureLocalTime,
      startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) };
  };
  const assignment = (languageCode: string, offsetHours: number, guideId = guides[0]!.id) => {
    const startsAt = new Date(now + offsetHours * 3_600_000);
    return { productId: product.id, guideId, languageCode, serviceDate: new Date(startsAt.toISOString().slice(0, 10)),
      departureLocalTime: startsAt.toISOString().slice(11, 16), startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) };
  };
  try {
    const catalog = new PrismaPartnerCatalogRepository();
    const read = async () => (await catalog.listPublished("en", company.id, { search: code })).find((row) => row.id === product.id)!;
    assert.deepEqual((await read()).guideSchedules, [], "configured languages alone are not scheduled coverage");
    await database.guideAssignment.createMany({ data: [scheduled("en", 0), scheduled("en", 7), scheduled("en", 21), scheduled("ar", 1, "18:00"),
      assignment("de", -24), assignment("es", -0.5), assignment("fr", 26), assignment("it", 27, guides[1]!.id)] });
    const row = await read();
    assert.deepEqual(row.guideLanguages, ["ar", "en"], "deduplicate future coverage and exclude departed, inactive and unconfigured languages");
    const serviceDay = (offset: number) => new Date(firstSunday.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual(row.guideSchedules, [
      { languageCode: "ar", patterns: [{ weekdays: [1], departureLocalTime: "18:00", startDate: serviceDay(1), endDate: serviceDay(1), dateCount: 1 }] },
      { languageCode: "en", patterns: [
        { weekdays: [0], departureLocalTime: "09:00", startDate: serviceDay(0), endDate: serviceDay(7), dateCount: 2 },
        { weekdays: [0], departureLocalTime: "09:00", startDate: serviceDay(21), endDate: serviceDay(21), dateCount: 1 },
      ] },
    ], "catalog preserves exact date gaps and language/tour time slot associations");
    for (const guide of guides) {
      assert.equal(JSON.stringify(row).includes(guide.name), false);
      assert.equal(JSON.stringify(row).includes(guide.id), false);
    }
    await database.product.update({ where: { id: product.id }, data: { guideLanguageMode: "NONE" } });
    assert.deepEqual((await read()).guideSchedules, row.guideSchedules, "scheduled languages remain visible when guides are optional");
    await database.guideAssignment.deleteMany({ where: { productId: product.id } });
    assert.deepEqual((await read()).guideSchedules, [], "optional guides without assignments display no schedule");
  } finally {
    await database.guideAssignment.deleteMany({ where: { productId: product.id } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.guide.deleteMany({ where: { id: { in: guides.map((guide) => guide.id) } } });
    await database.partnerCompany.delete({ where: { id: company.id } });
    await database.$disconnect();
  }
});
