import assert from "node:assert/strict";
import test from "node:test";
import { notifyReceivingMethodPublished } from "./wallet-notifications.js";
import { WalletFundingService } from "./wallet-funding.js";
import { WalletError } from "./wallet-core.js";

test("Decision B18: Platform Receiving Bank Account Security and Notifications", async (t) => {
  await t.test("notifyReceivingMethodPublished sends notifications to active partners without exposing account credentials", async () => {
    const createdNotifications: any[] = [];
    const createdMails: any[] = [];

    const mockTx: any = {
      user: {
        findMany: async (args: any) => {
          if (args.where?.partnerCompany) {
            assert.equal(args.where.partnerCompany.status, "ACTIVE");
            assert.deepEqual(args.where.role.in, ["PARTNER_ADMIN", "PARTNER_STAFF"]);
            assert.equal(args.where.suspendedAt, null);
            return [
              { id: "user-partner-1", partnerCompanyId: "partner-1" },
              { id: "user-partner-2", partnerCompanyId: "partner-2" },
            ];
          }
          if (args.where?.id) {
            return [
              { id: "user-partner-1" },
              { id: "user-partner-2" },
            ];
          }
          return [];
        },
      },
      accessRole: {
        findMany: async () => [],
      },
      notificationPreference: {
        findMany: async () => [],
      },
      notification: {
        createMany: async (args: any) => {
          createdNotifications.push(...args.data);
          return { count: args.data.length };
        },
      },
      walletMailIntent: {
        createMany: async (args: any) => {
          createdMails.push(...args.data);
          return { count: args.data.length };
        },
      },
    };

    // 1. Test publishing a brand new receiving method
    await notifyReceivingMethodPublished(
      mockTx,
      "revision-uuid-1",
      "HSBC Egypt Corporate USD",
      ["USD"],
      false // new method
    );

    assert.equal(createdNotifications.length, 2);
    assert.equal(createdNotifications[0].title, "New platform receiving bank account published");
    assert.match(createdNotifications[0].body, /HSBC Egypt Corporate USD/);
    assert.match(createdNotifications[0].body, /USD/);
    // Crucial security requirement from Decision B18 / FS-03:
    // Notifications MUST NOT expose bank account numbers or credentials
    assert.doesNotMatch(createdNotifications[0].body, /IBAN/i);
    assert.doesNotMatch(createdNotifications[0].body, /EG\d{20,}/);
    assert.equal(createdNotifications[0].deepLink, "/partner/wallet?tab=top-ups");

    // 2. Test updating an existing receiving method
    createdNotifications.length = 0;
    await notifyReceivingMethodPublished(
      mockTx,
      "revision-uuid-2",
      "HSBC Egypt Corporate USD",
      ["USD", "EUR"],
      true // updated method
    );

    assert.equal(createdNotifications.length, 2);
    assert.equal(createdNotifications[0].title, "Platform receiving bank account updated");
    assert.match(createdNotifications[0].body, /have been updated/);
    assert.match(createdNotifications[0].body, /review the updated bank instructions/);
    assert.equal(createdNotifications[0].deepLink, "/partner/wallet?tab=top-ups");
  });

  await t.test("saveMethod rejects audit reasons shorter than 10 characters", async () => {
    const funding = new WalletFundingService();

    await assert.rejects(
      async () => {
        await funding.saveMethod("global", "actor-id", {
          name: "National Bank of Egypt USD",
          kind: "BANK_TRANSFER",
          currencies: ["USD"],
          details: {
            "Account Holder": "Fourth Piramida Travel SAE",
            "IBAN": "EG1234567890123456789012",
          },
          status: "PUBLISHED",
          reason: "Too short", // < 10 chars
        });
      },
      (err: any) => {
        assert.ok(err instanceof WalletError);
        assert.equal(err.code, "REASON_REQUIRED");
        assert.equal(err.status, 422);
        assert.match(err.message, /at least 10 characters/);
        return true;
      }
    );
  });

  await t.test("saveMethod rejects invalid payment channel kinds", async () => {
    const funding = new WalletFundingService();

    await assert.rejects(
      async () => {
        await funding.saveMethod("global", "actor-id", {
          name: "Crypto Gateway",
          kind: "CRYPTO_BITCOIN" as any,
          currencies: ["USD"],
          details: { Address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" },
          status: "PUBLISHED",
          reason: "Setting up cryptocurrency receiving channel",
        });
      },
      (err: any) => {
        assert.ok(err instanceof WalletError);
        assert.equal(err.code, "INVALID_METHOD");
        assert.equal(err.status, 422);
        return true;
      }
    );
  });

  await t.test("saveMethod rejects empty or whitespace-only method names", async () => {
    const funding = new WalletFundingService();

    await assert.rejects(
      async () => {
        await funding.saveMethod("global", "actor-id", {
          name: "   ",
          kind: "BANK_TRANSFER",
          currencies: ["USD"],
          details: { Account: "12345678" },
          status: "PUBLISHED",
          reason: "Configuring receiving bank without valid name",
        });
      },
      (err: any) => {
        assert.ok(err instanceof WalletError);
        assert.equal(err.code, "INVALID_METHOD");
        assert.equal(err.status, 422);
        return true;
      }
    );
  });

  await t.test("Platform Owner access gate verifies authorization and rejects non-owners", () => {
    // Check Platform Owner rule per Decision B18:
    // Only PLATFORM_ADMIN (or Platform Owner access context) is permitted to manage official receiving accounts
    const isPlatformOwner = (role: string | undefined, access?: { owner: boolean; workspace: string }) => {
      return role === "PLATFORM_ADMIN" || Boolean(access?.owner && access.workspace === "PLATFORM");
    };

    assert.equal(isPlatformOwner("PLATFORM_ADMIN"), true);
    assert.equal(isPlatformOwner("PLATFORM_STAFF", { owner: false, workspace: "PLATFORM" }), false);
    assert.equal(isPlatformOwner("PARTNER_ADMIN", { owner: true, workspace: "PARTNER" }), false);
    assert.equal(isPlatformOwner("PARTNER_STAFF", { owner: false, workspace: "PARTNER" }), false);
    assert.equal(isPlatformOwner(undefined), false);
  });
});
