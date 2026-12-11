import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

import express from "express";

import type { PartnerCompanyContextRepository } from "./partner-company-context.repository.js";
import { requirePartnerOperationalAccess } from "./partner-company-access.middleware.js";
import { PartnerCompanyAccessService } from "./partner-company-access.service.js";

const ownCompanyId = "01995c4a-3e81-7000-8000-000000000001";
const otherCompanyId = "01995c4a-3e81-7000-8000-000000000002";

async function withAccessRoute(
  status: "ACTIVE" | "SUSPENDED" | "DRAFT",
  run: (baseUrl: string, lookups: string[]) => Promise<void>,
): Promise<void> {
  const lookups: string[] = [];
  const repository: PartnerCompanyContextRepository = {
    async findById(companyId) {
      lookups.push(companyId);

      if (companyId !== ownCompanyId) {
        return null;
      }

      return {
        id: ownCompanyId,
        legalName: "Own Company",
        displayName: null,
        status,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      };
    },
  };

  const app = express();
  app.use((_request, response, next) => {
    response.locals["authSession"] = {
      user: { partnerCompanyId: ownCompanyId },
    };
    next();
  });
  app.get(
    "/operational",
    requirePartnerOperationalAccess(new PartnerCompanyAccessService(repository)),
    (_request, response) => {
      response.status(200).json({
        partnerCompanyId: response.locals["partnerAccess"].partnerCompanyId,
      });
    },
  );

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${address.port}`, lookups);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("operational access ignores a forged partner company ID", async () => {
  await withAccessRoute("ACTIVE", async (baseUrl, lookups) => {
    const response = await fetch(
      `${baseUrl}/operational?partnerCompanyId=${otherCompanyId}`,
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { partnerCompanyId: ownCompanyId });
    assert.deepEqual(lookups, [ownCompanyId]);
  });
});

for (const status of ["SUSPENDED", "DRAFT"] as const) {
  test(`${status} partners cannot use operational routes`, async () => {
    await withAccessRoute(status, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/operational`);
      const body = await response.json() as Record<string, unknown>;

      assert.equal(response.status, 403);
      assert.equal(body["error"], "PARTNER_OPERATIONAL_ACCESS_BLOCKED");
      assert.equal(body["status"], status);
    });
  });
}
