// Local-only, fictional demonstration data. The existing business schema is never modified.
process.env["SMTP_HOST"] = "";
process.env["SMTP_FROM"] = "";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { database as db } from "../database.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";
import { seedLatestProject } from "./latest-project-seed.js";
import { seedTourPhotos } from "./seed-tour-photos.js";

assertSampleSeedAllowed();
const dir = process.env["MASSIVE_DEMO_DIR"]!;
const phase = process.argv.find(a => a.startsWith("--phase="))?.split("=")[1] ?? "foundation";
try {
  if (phase === "foundation") {
    const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
    if (!await db.user.findUnique({ where: { email: "settled.demo@fourthpiramida.test" } })) {
      const password = `Demo!${randomBytes(15).toString("base64url")}7`;
      const company = await db.partnerCompany.create({ data: { legalName: "Oasis Premier Demonstration Travel", displayName: "Oasis Premier — Settled Demo", status: "ACTIVE", country: "Egypt", city: "Hurghada", contactEmail: "settled.demo@fourthpiramida.test", preferredSettlementCurrency: "USD", negativeWalletWarningEnabled: true } });
      const user = await db.user.create({ data: { name: "Oasis Settled Demo Admin", email: "settled.demo@fourthpiramida.test", emailVerified: true, role: "PARTNER_ADMIN", partnerCompanyId: company.id, preferredLanguageCode: "en" } });
      await db.account.create({ data: { accountId: user.id, providerId: "credential", userId: user.id, password: await hashPassword(password) } });
      fs.writeFileSync(path.join(dir, "new-partner-login.txt"), `Local demonstration account only\nEmail: ${user.email}\nPassword: ${password}\nPurpose: Previous months settled; positive Wallet; warnings enabled but inactive.\n`);
    }
    const result = await seedLatestProject(200);
    const photos = await seedTourPhotos(admin.id);
    fs.writeFileSync(path.join(dir, "foundation.json"), JSON.stringify({ result, photos }, null, 2));
    console.log(JSON.stringify({ phase, ...result, photos }, null, 2));
  } else if (phase === "volume") {
    const { seedMassiveVolume } = await import("./massive-project-volume.js");
    console.log(JSON.stringify(await seedMassiveVolume(dir), null, 2));
  } else if (phase === "finance") {
    const { seedMassiveFinance } = await import("./massive-project-finance.js");
    console.log(JSON.stringify(await seedMassiveFinance(dir), null, 2));
  } else if (phase === "workspaces") {
    const { seedMassiveWorkspaces } = await import("./massive-project-workspaces.js");
    console.log(JSON.stringify(await seedMassiveWorkspaces(dir), null, 2));
  } else if (phase === "wallet-cases") {
    const { seedMassiveWalletCases } = await import("./massive-project-wallet-cases.js");
    console.log(JSON.stringify(await seedMassiveWalletCases(dir), null, 2));
  } else if (phase === "special-cases") {
    const { seedSpecialCases } = await import("./massive-project-special-cases.js");
    console.log(JSON.stringify(await seedSpecialCases(dir), null, 2));
  } else if (phase === "verify") {
    const { verifyMassiveProject } = await import("./massive-project-verify.js");
    await verifyMassiveProject(dir);
  } else if (phase === "advanced-bookings") {
    const { seedAdvancedBookingCases } = await import("./massive-project-advanced-bookings.js");
    console.log(JSON.stringify(await seedAdvancedBookingCases(dir),null,2));
  } else throw Error(`Unknown phase: ${phase}`);
} finally { await db.$disconnect(); }
