import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";
import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import type { PartnerDateRule } from "@fourth-piramida/access";
const url = process.env["TEST_DATABASE_URL"];
const isolated = url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "");
test("partner date cards round-trip, preview unsaved rules, enforce booking dates and preserve bookings", {
  skip: !isolated
}, async t => {
  process.env["DATABASE_URL"] = url!;
  const {
    database: db
  } = await import("../../database.js");
  const {
    productPartnerAccessRoutes
  } = await import("./product-partner-access.routes.js");
  const {
    platformBookingDraftRoutes
  } = await import("../bookings/booking-draft.routes.js");
  const {
    partnerCanBookProduct,
    partnerProductAccessWhere
  } = await import("./product-partner-access.js");
  const {
    BookingCapacityService
  } = await import("../bookings/booking-capacity.service.js");
  const {
    readPartnerBookingDates
  } = await import("./partner-booking-dates.service.js");
  const code = "DATES_" + randomUUID().replaceAll("-", "").toUpperCase();
  const actor = await db.user.create({
    data: {
      email: code + "@example.invalid",
      name: "Date rules admin",
      role: "PLATFORM_ADMIN"
    }
  });
  const partner = await db.partnerCompany.create({
    data: {
      legalName: code + " Poland",
      status: "ACTIVE"
    }
  });
  const outsider = await db.partnerCompany.create({
    data: {
      legalName: code + " Other",
      status: "ACTIVE"
    }
  });
  const group = await db.partnerGroup.create({
    data: {
      name: code + " Poland group",
      memberships: {
        create: {
          partnerCompanyId: partner.id
        }
      }
    }
  });
  const category = await db.productCategory.create({
    data: {
      code,
      name: "Date tests"
    }
  });
  const product = await db.product.create({
    data: {
      code,
      name: "Sunday tour",
      categoryId: category.id,
      serviceLocation: "Cairo",
      bookingUnit: "PER_PERSON",
      status: "PUBLISHED",
      guestLanguageCodes: ["en", "pl"],
      guideLanguageMode: "REQUIRED",
      durationMinutes: 120,
      availabilityPolicy: {
        create: {
          serviceMode: "DATE_ONLY",
          timeZone: "Africa/Cairo",
          localStartTime: "09:00",
          capacityMode: "UNLIMITED"
        }
      },
      operatingSeasons: {
        create: {
          startDate: new Date("2099-01-01"),
          endDate: null,
          weekdays: [0, 1, 2, 3, 4, 5, 6]
        }
      }
    }
  });
  const app = express();
  app.use(express.json());
  app.use((request, response, next) => {
    if (request.headers["x-role"]) response.locals["authSession"] = {
      user: {
        id: actor.id,
        role: request.headers["x-role"],
        twoFactorEnabled: true
      }
    };
    next();
  });
  app.use("/catalog", productPartnerAccessRoutes);
  app.use("/bookings", platformBookingDraftRoutes);
  app.use((error: Error, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    response.status(500).json({
      message: error.message
    });
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const accessUrl = `/catalog/products/${product.id}/access`;
  const request = (path: string, method = "GET", body?: unknown, role = "PLATFORM_ADMIN") => fetch(base + path, {
    method,
    headers: {
      "x-role": role,
      "Content-Type": "application/json"
    },
    ...(body ? {
      body: JSON.stringify(body)
    } : {})
  });
  const read = async (response: Response) => (await response.json()) as {
    data: {
      version: string;
      rules: PartnerDateRule[];
      days: {
        bookable: boolean;
        reason: string;
      }[];
    };
  };
  const rule = (overrides: Partial<PartnerDateRule> = {}): PartnerDateRule => ({
    effect: "ALLOW",
    targets: [{
      target: "GROUP",
      groupId: group.id,
      partnerCompanyId: null
    }, {
      target: "PARTNER",
      groupId: null,
      partnerCompanyId: outsider.id
    }],
    scheduleType: "WEEKLY",
    weekdays: [0],
    dates: [],
    extraDates: ["2099-10-06"],
    startDate: "2099-10-01",
    endDate: null,
    ...overrides
  });
  const bookingIds: string[] = [];
  try {
    await t.test("admin writes group and individual targets as one card with optimistic concurrency", async () => {
      assert.equal((await request(accessUrl, "GET", undefined, "PARTNER_ADMIN")).status, 403);
      const before = (await read(await request(accessUrl))).data;
      const result = await request(accessUrl, "PUT", {
        mode: "RESTRICTED",
        rules: [rule()],
        expectedVersion: before.version
      });
      assert.equal(result.status, 200, await result.text());
      const loaded = (await read(await request(accessUrl))).data;
      assert.equal(loaded.rules.length, 1);
      assert.equal(loaded.rules[0]!.targets.length, 2);
      assert.deepEqual(loaded.rules[0]!.weekdays, [0]);
      assert.equal((await request(accessUrl, "PUT", {
        mode: "PUBLIC",
        rules: [],
        expectedVersion: before.version
      })).status, 409);
      assert.equal((await request(accessUrl, "PUT", {
        mode: "RESTRICTED",
        rules: [rule({
          weekdays: []
        })]
      })).status, 400);
    });
    await t.test("SQL checks and calendar agree on weekly, extra and group membership dates", async () => {
      for (const [date, allowed] of [["2099-10-04", true], ["2099-10-05", false], ["2099-10-06", true], ["2199-10-06", true]] as const) {
        assert.equal(await partnerCanBookProduct(product.id, partner.id, new Date(date)), allowed);
        const calendar = await readPartnerBookingDates(product.id, partner.id, date, date);
        assert.equal(calendar!.days[0]!.bookable, allowed, date);
      }
      assert.equal(await db.product.count({
        where: {
          id: product.id,
          ...partnerProductAccessWhere(partner.id)
        }
      }), 1);
      await db.partnerGroup.update({
        where: {
          id: group.id
        },
        data: {
          isArchived: true
        }
      });
      assert.equal(await partnerCanBookProduct(product.id, partner.id, new Date("2099-10-04")), false);
      assert.equal(await partnerCanBookProduct(product.id, outsider.id, new Date("2099-10-04")), true);
      await db.partnerGroup.update({
        where: {
          id: group.id
        },
        data: {
          isArchived: false
        }
      });
    });
    await t.test("preview uses unsaved blocks without changing saved rules", async () => {
      const response = await request(accessUrl + "/preview", "POST", {
        access: {
          mode: "RESTRICTED",
          rules: [rule(), rule({
            effect: "DENY",
            scheduleType: "SPECIFIC_DATES",
            dates: ["2099-10-04"],
            extraDates: []
          })]
        },
        partnerCompanyId: partner.id,
        serviceFrom: "2099-10-04",
        serviceTo: "2099-10-06"
      });
      assert.equal(response.status, 200);
      const preview = (await read(response)).data;
      assert.equal(preview.days[0]!.bookable, false);
      assert.match(preview.days[0]!.reason, /Blocked/);
      assert.equal(await partnerCanBookProduct(product.id, partner.id, new Date("2099-10-04")), true);
    });
    await t.test("platform calendar requires a partner, bounds its range, and rejects disallowed windows", async () => {
      const path = `/bookings/products/${product.id}`;
      assert.equal((await request(path + "/booking-dates?serviceFrom=2099-10-04&serviceTo=2099-10-06")).status, 400);
      assert.equal((await request(path + `/booking-dates?partnerCompanyId=${partner.id}&serviceFrom=2099-01-01&serviceTo=2099-12-31`)).status, 400);
      assert.equal((await request(path + `/booking-dates?partnerCompanyId=${partner.id}&serviceFrom=2099-10-04&serviceTo=2099-10-06`)).status, 200);
      assert.equal((await request(path + `/window?partnerCompanyId=${partner.id}&date=2099-10-05`)).status, 409);
    });
    await t.test("missing guides do not block allowed dates; holds and closures still block", async () => {
      const booking = await db.booking.create({
        data: {
          productId: product.id,
          partnerCompanyId: partner.id,
          serviceDate: new Date("2099-10-04"),
          guestLanguageCode: "pl",
          adultCount: 1,
          approvalStatus: "SUBMITTED",
          createdByUserId: actor.id,
          updatedByUserId: actor.id
        }
      });
      bookingIds.push(booking.id);
      await new BookingCapacityService().reserve(booking.id, actor.id);
      assert.equal((await db.booking.findUniqueOrThrow({
        where: {
          id: booking.id
        }
      })).guideAssignmentId, null);
      await db.productDateOverride.create({
        data: {
          productId: product.id,
          serviceDate: new Date("2099-10-04"),
          state: "OPEN",
          capacityLimit: 1
        }
      });
      assert.equal((await readPartnerBookingDates(product.id, partner.id, "2099-10-04", "2099-10-04"))!.days[0]!.bookable, false);
      await db.productDateOverride.create({
        data: {
          productId: product.id,
          serviceDate: new Date("2099-10-06"),
          state: "BLOCKED"
        }
      });
      assert.equal((await readPartnerBookingDates(product.id, partner.id, "2099-10-06", "2099-10-06"))!.days[0]!.bookable, false);
      assert.equal((await readPartnerBookingDates(product.id, partner.id, "2020-01-01", "2020-01-01"))!.days[0]!.bookable, false);
      assert.equal((await request(accessUrl, "PUT", {
        mode: "RESTRICTED",
        rules: [rule({
          effect: "DENY"
        })]
      })).status, 200);
      assert.equal((await db.booking.findUniqueOrThrow({
        where: {
          id: booking.id
        }
      })).approvalStatus, "SUBMITTED");
      assert.equal((await db.capacityReservation.findUniqueOrThrow({
        where: {
          bookingId: booking.id
        }
      })).status, "HELD");
      const blocked = await db.booking.create({
        data: {
          productId: product.id,
          partnerCompanyId: partner.id,
          serviceDate: new Date("2099-10-11"),
          guestLanguageCode: "pl",
          adultCount: 1,
          approvalStatus: "SUBMITTED",
          createdByUserId: actor.id,
          updatedByUserId: actor.id
        }
      });
      bookingIds.push(blocked.id);
      await assert.rejects(new BookingCapacityService().reserve(blocked.id, actor.id), /access/);
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.capacityReservationEvent.deleteMany({
      where: {
        bookingId: {
          in: bookingIds
        }
      }
    });
    await db.capacityReservation.deleteMany({
      where: {
        bookingId: {
          in: bookingIds
        }
      }
    });
    await db.booking.deleteMany({
      where: {
        id: {
          in: bookingIds
        }
      }
    });
    await db.productAccessRule.deleteMany({
      where: {
        productId: product.id
      }
    });
    await db.productAccessSchedule.deleteMany({
      where: {
        productId: product.id
      }
    });
    await db.productDateOverride.deleteMany({
      where: {
        productId: product.id
      }
    });
    await db.productOperatingSeason.deleteMany({
      where: {
        productId: product.id
      }
    });
    await db.productAvailabilityPolicy.deleteMany({
      where: {
        productId: product.id
      }
    });
    await db.product.delete({
      where: {
        id: product.id
      }
    });
    await db.productCategory.delete({
      where: {
        id: category.id
      }
    });
    await db.partnerGroupMembership.deleteMany({
      where: {
        groupId: group.id
      }
    });
    await db.partnerGroup.delete({
      where: {
        id: group.id
      }
    });
    await db.partnerCompany.deleteMany({
      where: {
        id: {
          in: [partner.id, outsider.id]
        }
      }
    });
    await cleanupOwnedUsers(db, "delete", {
      where: {
        id: actor.id
      }
    });
    await db.$disconnect();
  }
});
