import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertOwnedTestSchema } from "./test-schema.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.env.NODE_ENV === "production") {
  throw new Error("seed-test-users cannot be run in production.");
}
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) throw new Error("DATABASE_URL is required.");
const parsedDbUrl = new URL(dbUrl);
if (!["localhost", "127.0.0.1", "[::1]"].includes(parsedDbUrl.hostname)) {
  throw new Error("seed-test-users must only be run against a local development database.");
}
await assertOwnedTestSchema(dbUrl);

const { createPrismaClient } = require(path.join(root, "packages/database/dist/client.js"));
const cryptoPath = require.resolve("better-auth/crypto", { paths: [path.join(root, "apps/api")] });
const { hashPassword } = await import(pathToFileURL(cryptoPath).href);

const db = createPrismaClient(process.env.DATABASE_URL);

async function main() {
  const password = "test123123123";
  const passwordHash = await hashPassword(password);
  console.log("Password hash generated successfully for: test123123123");

  // 1. Verify any existing test users and update password
  const testUsersToVerify = [
    "testt@gmail.com",
    "test@gmail.com",
    "test1@gmail.com",
    "staff.ops@fourthpiramida.com",
    "klaus.hoffmann@tui.de"
  ];

  for (const email of testUsersToVerify) {
    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      await db.user.update({
        where: { id: existing.id },
        data: {
          emailVerified: true,
          mustChangePassword: false,
          suspendedAt: null
        }
      });
      const existingAccount = await db.account.findFirst({
        where: { userId: existing.id, providerId: "credential" }
      });
      if (existingAccount) {
        await db.account.update({
          where: { id: existingAccount.id },
          data: { password: passwordHash }
        });
      } else {
        await db.account.create({
          data: {
            userId: existing.id,
            accountId: existing.id,
            providerId: "credential",
            password: passwordHash
          }
        });
      }
      console.log(`Updated and verified existing user: ${email}`);
    }
  }

  // 2. Find or create partner company (TUI Germany)
  let partner = await db.partnerCompany.findFirst({
    where: { displayName: "TUI Germany" }
  });
  if (!partner) {
    partner = await db.partnerCompany.findFirst({ where: { status: "ACTIVE" } });
  }

  // 3. Find or create roles
  const platformAllRole = await db.accessRole.findFirst({
    where: { workspace: "PLATFORM", bookingScope: "ALL", name: "Booking User" }
  });

  let platformAssignedRole = await db.accessRole.findFirst({
    where: { workspace: "PLATFORM", bookingScope: "ASSIGNED" }
  });
  if (!platformAssignedRole) {
    platformAssignedRole = await db.accessRole.create({
      data: {
        workspace: "PLATFORM",
        name: "Assigned booking only",
        description: "Staff assigned to specific bookings only",
        bookingScope: "ASSIGNED",
        permissions: [
          "overview.view",
          "tours.view",
          "bookings.view",
          "bookings.create",
          "bookings.edit",
          "bookings.submit",
          "bookings.cancel",
          "bookings.documents",
          "bookings.messages",
          "bookings.export",
          "bookings.identities"
        ]
      }
    });
  }

  let partnerAllRole = partner ? await db.accessRole.findFirst({
    where: { workspace: "PARTNER", partnerCompanyId: partner.id, bookingScope: "ALL" }
  }) : null;
  if (!partnerAllRole && partner) {
    partnerAllRole = await db.accessRole.create({
      data: {
        workspace: "PARTNER",
        partnerCompanyId: partner.id,
        name: "Partner Booking User (All)",
        description: "Access to all agency bookings",
        bookingScope: "ALL",
        permissions: [
          "overview.view",
          "tours.view",
          "bookings.view",
          "bookings.create",
          "bookings.edit",
          "bookings.submit",
          "bookings.cancel",
          "bookings.documents",
          "bookings.messages"
        ]
      }
    });
  }

  let partnerAssignedRole = partner ? await db.accessRole.findFirst({
    where: { workspace: "PARTNER", partnerCompanyId: partner.id, bookingScope: "ASSIGNED" }
  }) : null;
  if (!partnerAssignedRole && partner) {
    partnerAssignedRole = await db.accessRole.create({
      data: {
        workspace: "PARTNER",
        partnerCompanyId: partner.id,
        name: "Partner Assigned Rep",
        description: "Access to assigned agency bookings only",
        bookingScope: "ASSIGNED",
        permissions: [
          "overview.view",
          "tours.view",
          "bookings.view",
          "bookings.create",
          "bookings.edit",
          "bookings.submit",
          "bookings.cancel",
          "bookings.documents",
          "bookings.messages"
        ]
      }
    });
  }

  const platformFinanceRole = await db.accessRole.findFirst({
    where: { workspace: "PLATFORM", name: "Finance User" }
  });

  // 4. Create or update test users
  const testUsers = [
    {
      email: "admin@fourthpiramida.com",
      name: "System Administrator",
      role: "PLATFORM_ADMIN",
      partnerCompanyId: null,
      accessRoleId: null,
      label: "Platform Administrator (Full Access)"
    },
    {
      email: "platform.ops@fourthpiramida.com",
      name: "Tarek Mansour (Platform Ops)",
      role: "PLATFORM_STAFF",
      partnerCompanyId: null,
      accessRoleId: platformAllRole?.id,
      label: "Platform Staff — All Bookings Scope"
    },
    {
      email: "platform.assigned@fourthpiramida.com",
      name: "Nour Hassan (Platform Assigned)",
      role: "PLATFORM_STAFF",
      partnerCompanyId: null,
      accessRoleId: platformAssignedRole.id,
      label: "Platform Staff — Assigned Bookings Only Scope"
    },
    {
      email: "platform.finance@fourthpiramida.com",
      name: "Mona Adel (Platform Finance)",
      role: "PLATFORM_STAFF",
      partnerCompanyId: null,
      accessRoleId: platformFinanceRole?.id,
      label: "Platform Staff — Finance Management"
    }
  ];

  if (partner) {
    testUsers.push(
      {
        email: "partner.admin@tui.com",
        name: "Klaus Hoffmann (TUI Admin)",
        role: "PARTNER_ADMIN",
        partnerCompanyId: partner.id,
        accessRoleId: null,
        label: "Partner Agency Admin (Owner of TUI Germany)"
      },
      {
        email: "partner.ops@tui.com",
        name: "Stefan Weber (TUI Staff All)",
        role: "PARTNER_STAFF",
        partnerCompanyId: partner.id,
        accessRoleId: partnerAllRole?.id,
        label: "Partner Staff — All Agency Bookings Scope"
      },
      {
        email: "partner.assigned@tui.com",
        name: "Elena Becker (TUI Assigned Rep)",
        role: "PARTNER_STAFF",
        partnerCompanyId: partner.id,
        accessRoleId: partnerAssignedRole?.id,
        label: "Partner Staff — Assigned Bookings Only Scope"
      }
    );
  }

  for (const item of testUsers) {
    let user = await db.user.findUnique({ where: { email: item.email } });
    if (!user) {
      user = await db.user.create({
        data: {
          email: item.email,
          name: item.name,
          role: item.role,
          partnerCompanyId: item.partnerCompanyId,
          accessRoleId: item.accessRoleId,
          emailVerified: true,
          mustChangePassword: false,
          preferredLanguageCode: "en"
        }
      });
      await db.account.create({
        data: {
          userId: user.id,
          accountId: user.id,
          providerId: "credential",
          password: passwordHash
        }
      });
      console.log(`Created test user: ${item.email} (${item.label})`);
    } else {
      await db.user.update({
        where: { id: user.id },
        data: {
          name: item.name,
          role: item.role,
          partnerCompanyId: item.partnerCompanyId,
          accessRoleId: item.accessRoleId,
          emailVerified: true,
          mustChangePassword: false,
          suspendedAt: null
        }
      });
      const acc = await db.account.findFirst({
        where: { userId: user.id, providerId: "credential" }
      });
      if (acc) {
        await db.account.update({
          where: { id: acc.id },
          data: { password: passwordHash }
        });
      } else {
        await db.account.create({
          data: {
            userId: user.id,
            accountId: user.id,
            providerId: "credential",
            password: passwordHash
          }
        });
      }
      console.log(`Updated test user: ${item.email} (${item.label})`);
    }
  }

  // 5. Assign first booking to assigned users
  const platformAssignedUser = await db.user.findUnique({
    where: { email: "platform.assigned@fourthpiramida.com" }
  });
  const testtUser = await db.user.findUnique({
    where: { email: "testt@gmail.com" }
  });
  const adminUser = await db.user.findFirst({
    where: { role: "PLATFORM_ADMIN" }
  });

  const bookings = await db.booking.findMany({
    take: 3,
    orderBy: { createdAt: "desc" }
  });

  if (bookings.length > 0 && adminUser) {
    const firstBooking = bookings[0];
    const usersToAssign = [platformAssignedUser, testtUser].filter(Boolean);
    for (const u of usersToAssign) {
      await db.bookingStaffAssignment.upsert({
        where: {
          bookingId_userId: {
            bookingId: firstBooking.id,
            userId: u.id
          }
        },
        update: {},
        create: {
          bookingId: firstBooking.id,
          userId: u.id,
          assignedByUserId: adminUser.id
        }
      });
      console.log(`Assigned booking ${firstBooking.officialReference || firstBooking.id} to ${u.email}`);
    }
  }

  console.log("\nALL TEST USERS SUCCESSFULLY SEEDED & VERIFIED!");
}

main().catch(console.error).finally(() => db.$disconnect());
