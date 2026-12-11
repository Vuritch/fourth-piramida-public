import { createHash, randomUUID } from "node:crypto";
import { sealData } from "../sealed-data.js";
import { database } from "../database.js";
import { demoPdf } from "./partner-workspace-seed.js";
import { createBookingDocumentStorage, createFinanceReceiptStorage, DocumentStorageNotFoundError } from "../modules/bookings/booking-document-storage.js";
import { BookingDocumentService } from "../modules/bookings/booking-document.service.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { checkFinancialIntegrity } from "../operational-jobs.js";

const SHOWCASE_TAG = "FP-SHOWCASE-V1";

export function showcaseUuid(key: string): string {
  const hex = createHash("sha256").update(`${SHOWCASE_TAG}:${key}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function runShowcaseSeed() {
  assertSampleSeedAllowed();
  console.log("Starting Showcase Cases Seed...");

  // 1. Resolve Admin user and Partner user
  const admin = (await database.user.findFirst({
    where: { role: "PLATFORM_ADMIN" },
    orderBy: { createdAt: "asc" },
  })) || (await database.user.findFirst({ where: { email: "test@gmail.com" } }));

  if (!admin) {
    throw new Error("Cannot run showcase seed: No PLATFORM_ADMIN found in database.");
  }

  // Find partner user (prefer test1@gmail.com)
  const partnerUser = (await database.user.findFirst({
    where: { email: "test1@gmail.com" },
    include: { partnerCompany: true },
  })) || (await database.user.findFirst({
    where: { role: "PARTNER_ADMIN", partnerCompany: { status: "ACTIVE" } },
    include: { partnerCompany: true },
  }));

  if (!partnerUser || !partnerUser.partnerCompanyId) {
    throw new Error("Cannot run showcase seed: No active PARTNER_ADMIN found in database.");
  }

  const partnerCompanyId = partnerUser.partnerCompanyId;
  console.log(`Using Admin: ${admin.email} (${admin.id})`);
  console.log(`Using Partner: ${partnerUser.email} (${partnerUser.id}) for Company: ${partnerUser.partnerCompany?.legalName} (${partnerCompanyId})`);

  // 2. Ensure Partner Wallet exists for wallet-funded showcases
  await database.partnerWallet.upsert({
    where: { partnerCompanyId },
    create: {
      partnerCompanyId,
      status: "ACTIVE",
    },
    update: {},
  });

  // Resolve platform staff role & user for staff assignment showcase
  const platformRole = await database.accessRole.findFirst({
    where: { workspace: "PLATFORM" },
    orderBy: { createdAt: "asc" },
  });

  if (!platformRole) {
    throw new Error("No platform access role found for PLATFORM workspace");
  }

  const staffUser = await database.user.upsert({
    where: { email: "staff.ops@fourthpiramida.com" },
    update: {
      role: "PLATFORM_STAFF",
      accessRoleId: platformRole.id,
      name: "Tarek Mansour (Operations)",
    },
    create: {
      email: "staff.ops@fourthpiramida.com",
      name: "Tarek Mansour (Operations)",
      role: "PLATFORM_STAFF",
      accessRoleId: platformRole.id,
      emailVerified: true,
      preferredLanguageCode: "en",
    },
  });

  // 3. Resolve published products to use
  const products = await database.product.findMany({
    where: { status: "PUBLISHED" },
    include: {
      documentRequirements: true,
      optionGroups: {
        include: {
          choices: true,
        },
      },
      exceptionRules: true,
    },
    take: 6,
  });

  if (!products.length) {
    throw new Error("Cannot run showcase seed: No published products found in database.");
  }

  const defaultProduct = products[0]!;
  const luxuryProduct = products[1] ?? defaultProduct;
  const seaProduct = products[2] ?? defaultProduct;

  console.log(`Resolved products: ${defaultProduct.name}, ${luxuryProduct.name}`);

  // 4. Safe Idempotency Cleanup: Remove ALL existing bookings and redundant noise records
  const allExistingBookings = await database.booking.findMany({
    select: { id: true },
  });

  if (allExistingBookings.length > 0) {
    const bookingIds = allExistingBookings.map((b) => b.id);
    console.log(`Cleaning up ${bookingIds.length} existing booking records and redundant noise data...`);

    // Replace disposable fixture history and its summaries atomically.
    await withShowcaseFinanceFixture(async tx => {
      await tx.bookingStaffAssignment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingWalletFunding.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingRequirementWaiver.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingOperationalNotification.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingReadinessWork.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingExceptionCase.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingCustomerCollection.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingCommercialRevision.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingCommercialSnapshot.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingLifecycleEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.capacityReservation.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingDocument.deleteMany({});
      await tx.financeReceipt.deleteMany({});
      await tx.businessMessage.deleteMany({});
      await tx.bookingAmendment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingAdminCorrectionEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingPickupAssignmentEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingFinancialReview.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.financialPosting.deleteMany({});
      await tx.financialOperation.deleteMany({});
      await tx.ledgerEntry.deleteMany({});
      await tx.promotionRedemption.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.partnerMoneyTransfer.deleteMany({});

      await tx.partnerStatementLine.deleteMany({});
      await tx.partnerStatementEvent.deleteMany({});
      await tx.partnerStatementReconciliation.deleteMany({});
      await tx.partnerStatement.deleteMany({});

      await tx.walletReservationEvent.deleteMany({});
      await tx.walletReservation.deleteMany({});
      await tx.walletPayoutRequest.deleteMany({});
      await tx.walletPaymentAttempt.deleteMany({});
      await tx.walletTopUpRequest.deleteMany({});
      await tx.walletEvent.deleteMany({});
      await tx.walletDestinationRevision.deleteMany({});
      await tx.walletDestination.deleteMany({});

      await tx.disputeEvent.deleteMany({});
      await tx.disputeAttachment.deleteMany({});
      await tx.dispute.deleteMany({});

      await tx.administrativeAuditEvent.deleteMany({});

      await tx.notification.deleteMany({});

      await tx.booking.deleteMany({ where: { id: { in: bookingIds } } });
    });
    console.log("Cleanup complete.");
  }

  // Anchor dates
  const today = new Date();
  const day = (offset: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    d.setHours(0, 0, 0, 0);
    return d;
  };
  const dateTime = (offset: number, timeStr: string) => {
    const [h = 9, m = 0] = timeStr.split(":").map(Number);
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    return d;
  };

  const docService = new BookingDocumentService(createBookingDocumentStorage());

  // Helper to build standard valid snapshot details
  function buildSnapshotDetails(params: {
    product: typeof defaultProduct;
    adultCount: number;
    basePrice: string;
    totalUsd: string;
    guestLanguageCode?: string;
    serviceStartsAt: Date;
    durationMinutes?: number;
    requiredDocs?: Array<{ id: string; code: string; title: string }>;
  }) {
    const duration = params.durationMinutes ?? params.product.durationMinutes ?? 180;
    const endsAt = new Date(params.serviceStartsAt.getTime() + duration * 60000);
    return {
      fx: {
        unitsPerUsd: "1.00000000",
        effectiveFrom: day(-90).toISOString(),
        rateVersionId: null,
      },
      lines: [
        {
          code: "ADULT",
          kind: "BASE" as const,
          label: "Adult",
          source: "GLOBAL_BASE",
          quantity: params.adultCount,
          totalUsd: params.totalUsd,
          amountUsd: params.basePrice,
          chargeUnit: "ADULT",
          basePriceId: null,
          partnerOverrideId: null,
          unitSettlementAmount: params.basePrice,
          totalSettlementAmount: params.totalUsd,
          settlementCurrencyCode: "USD",
        },
      ],
      product: {
        id: params.product.id,
        code: params.product.code,
        name: params.product.name,
        categoryId: params.product.categoryId,
      },
      promotion: null,
      adjustment: null,
      quoteToken: createHash("sha256").update(params.totalUsd).digest("hex"),
      requirements: {
        documents: (params.requiredDocs ?? []).map((d) => ({
          id: d.id,
          code: d.code,
          scope: "BOOKING" as const,
          title: d.title,
          isRequired: true,
          maxSizeBytes: 5242880,
          allowMultiple: false,
          adultRequirement: "REQUIRED" as const,
          allowedMimeTypes: ["application/pdf", "image/png", "image/jpeg"],
          childRequirement: "OPTIONAL" as const,
          infantRequirement: "NOT_REQUIRED" as const,
        })),
        hotelName: true,
        roomNumber: true,
      },
      baseUsdAmount: params.totalUsd,
      addonUsdAmount: "0.00",
      discountUsdAmount: "0.00",
      finalUsdAmount: params.totalUsd,
      settlementAmount: params.totalUsd,
      settlementCurrencyCode: "USD",
      travelerCounts: {
        adultCount: params.adultCount,
        childCount: 0,
        infantCount: 0,
      },
      serviceTiming: {
        timeZone: "Africa/Cairo",
        serviceStartsAt: params.serviceStartsAt.toISOString(),
        serviceEndsAt: endsAt.toISOString(),
        durationMinutes: duration,
      },
      exceptionPolicy: {
        rules: [
          { kind: "CANCELLATION", chargeKind: "NONE", minimumHoursBeforeService: 24, chargeValue: "0.00", adultFeeUsd: null, childFeeUsd: null, infantFeeUsd: null },
          { kind: "CANCELLATION", chargeKind: "PERCENTAGE", minimumHoursBeforeService: 0, chargeValue: "50.00", adultFeeUsd: null, childFeeUsd: null, infantFeeUsd: null },
        ],
        serviceStartsAt: params.serviceStartsAt.toISOString(),
      },
      guestLanguageCode: params.guestLanguageCode ?? "en",
      guideAssignmentId: null,
      customerInformation: {
        title: params.product.name,
        extras: [],
        location: params.product.serviceLocation,
        sourceLocale: "en",
        translations: [
          { name: params.product.name, locale: "en", pickupInformation: "Hotel pickup confirmed." },
        ],
      },
    };
  }

  // =========================================================================
  // CASE 1: FP-2026-SHOW-01 | Pending Cancellation Decision (Approval Queue & Manifest)
  // =========================================================================
  console.log("Seeding Case 1: Pending Cancellation Decision...");
  const b1Id = showcaseUuid("case-01");
  const b1StartsAt = dateTime(3, "08:30");
  const b1Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "175.00",
    totalUsd: "350.00",
    serviceStartsAt: b1StartsAt,
  });

  await database.booking.create({
    data: {
      id: b1Id,
      officialReference: "FP-2026-SHOW-01",
      partnerReference: "FP-SHOWCASE-01-CANCEL-PENDING",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY",
      serviceDate: day(3),
      departureLocalTime: "08:30",
      serviceStartsAt: b1StartsAt,
      serviceEndsAt: new Date(b1StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Dr. Alexander Wright",
      leadGuestPhone: "+44 7700 900123",
      leadGuestEmail: "alexander.wright@medical-travel.co.uk",
      pickupHotelName: "Marriott Mena House, Cairo",
      roomNumber: "Garden Villa 402",
      pickupLocalTime: "07:45",
      pickupPartnerNote: "Guest requested quiet vehicle for scenic morning tour.",
      notes: "VIP traveler. Medical practitioner visiting Cairo Antiquities symposium.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "350.00",
      passengers: [
        { ordinal: 0, name: "Dr. Alexander Wright", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Eleanor Wright", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-2),
      confirmedAt: day(-1),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "350.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "350.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "350.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-1),
          details: b1Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(3),
          departureLocalTime: "08:30",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-2) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-1) },
        ],
      },
      exceptionCases: {
        create: {
          kind: "CANCELLATION",
          status: "PENDING",
          requestNote: "Emergency hospital admission: Lead traveler hospitalized with acute appendicitis. Doctor report provided.",
          proposedAmount: "75.00",
          finalAmount: null,
          currencyCode: "USD",
          requestedAt: new Date(Date.now() - 3600000 * 2), // 2 hours ago
          requestedById: partnerUser.id,
          affectedAdultCount: 2,
          affectedEntitlementAmount: "350.00",
          policySnapshot: {
            kind: "CANCELLATION",
            counts: { adultCount: 2, childCount: 0, infantCount: 0 },
            beforeCounts: { adultCount: 2, childCount: 0, infantCount: 0 },
            bookingId: b1Id,
            currencyCode: "USD",
            selectedRule: {
              kind: "CANCELLATION",
              chargeKind: "PERCENTAGE",
              chargeValue: "50.00",
              minimumHoursBeforeService: 0,
              adultFeeUsd: null,
              childFeeUsd: null,
              infantFeeUsd: null,
            },
            partyRevision: 0,
            bookingVersion: 1,
            proposedCharge: "75.00",
            serviceStartsAt: b1StartsAt.toISOString(),
            automaticallyFree: false,
            confirmedB2bEntitlement: "350.00",
            selectedTravelerOrdinals: [0, 1],
          },
          decisionDetails: {
            proposedPolicyAmount: "75.00",
            totalEntitlement: "350.00",
            suggestedRefund: "275.00",
          },
        },
      },
    },
  });

  // =========================================================================
  // CASE 2: FP-2026-SHOW-02 | Partner Revisions Submitted (Diff Cards)
  // =========================================================================
  console.log("Seeding Case 2: Partner Revisions Submitted with Diffs...");
  const b2Id = showcaseUuid("case-02");
  const b2StartsAt = dateTime(5, "09:00");

  await database.booking.create({
    data: {
      id: b2Id,
      officialReference: "FP-2026-SHOW-02",
      partnerReference: "FP-SHOWCASE-02-PARTNER-REVISIONS",
      partnerCompanyId,
      productId: luxuryProduct.id,
      approvalStatus: "RESUBMITTED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "PENDING",
      serviceDate: day(5),
      departureLocalTime: "09:00",
      serviceStartsAt: b2StartsAt,
      serviceEndsAt: new Date(b2StartsAt.getTime() + 240 * 60000),
      adultCount: 3,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Elena Rostova",
      leadGuestPhone: "+33 6 12 34 56 78",
      leadGuestEmail: "elena.rostova@voyages-paris.fr",
      pickupHotelName: "Sofitel Winter Palace Luxor",
      roomNumber: "Royal Suite 412",
      pickupLocalTime: null,
      notes: "Family joined. Hotel upgraded from Nile Palace to Sofitel Winter Palace Luxor.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      passengers: [
        { ordinal: 0, name: "Elena Rostova", nationality: "FR", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Dmitri Rostov", nationality: "FR", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 2, name: "Natalia Rostova", nationality: "FR", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: partnerUser.id,
      submittedAt: day(-1),
      capacityReservation: {
        create: {
          productId: luxuryProduct.id,
          serviceDate: day(5),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 3,
          status: "HELD",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "CHANGES_REQUESTED", actorId: admin.id, createdAt: day(-2), reason: "Please verify third passenger name and final hotel." },
          { fromStatus: "CHANGES_REQUESTED", toStatus: "RESUBMITTED", actorId: partnerUser.id, createdAt: day(-1), reason: "Added sister Natalia Rostova and confirmed Sofitel Winter Palace suite." },
        ],
      },
    },
  });

  // Attach the audit event with diffs that triggers the gold diff cards!
  await database.administrativeAuditEvent.create({
    data: {
      actorId: partnerUser.id,
      partnerCompanyId,
      category: "BOOKING",
      entityType: "BOOKING",
      entityId: b2Id,
      action: "BOOKING_REQUEST_UPDATED",
      createdAt: day(-1),
      detail: JSON.stringify({
        actor: { name: partnerUser.name ?? "Partner Admin" },
        reason: "Added third guest (sister Natalia joined) and upgraded hotel to Sofitel Winter Palace Luxor Suite 412.",
        before: {
          adultCount: 2,
          pickupHotelName: "Nile Palace Luxor",
          roomNumber: "102",
        },
        after: {
          adultCount: 3,
          pickupHotelName: "Sofitel Winter Palace Luxor",
          roomNumber: "Royal Suite 412",
        },
      }),
    },
  });

  // =========================================================================
  // CASE 3: FP-2026-SHOW-03 | Submitted Booking (Approvals Queue)
  // =========================================================================
  console.log("Seeding Case 3: Submitted Booking...");
  const b3Id = showcaseUuid("case-03");
  const b3StartsAt = dateTime(4, "09:00");

  await database.booking.create({
    data: {
      id: b3Id,
      officialReference: "FP-2026-SHOW-03",
      partnerReference: "FP-SHOWCASE-03-SUBMITTED",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "SUBMITTED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "PENDING",
      serviceDate: day(4),
      departureLocalTime: "09:00",
      serviceStartsAt: b3StartsAt,
      serviceEndsAt: new Date(b3StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Claire Beauchamp",
      leadGuestPhone: "+1 415 555 0199",
      leadGuestEmail: "claire.b@highlandtours.com",
      pickupHotelName: "Four Seasons Hotel Cairo at The First Residence",
      roomNumber: "Deluxe Suite 1204",
      pickupLocalTime: null,
      notes: "First-time visitor to Egypt. Dietary preferences: vegetarian for lunch stop.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      passengers: [
        { ordinal: 0, name: "Claire Beauchamp", nationality: "US", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "James Fraser", nationality: "US", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-1),
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(4),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "HELD",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 4: FP-2026-SHOW-04 | Changes Requested by Admin (Feedback Message)
  // =========================================================================
  console.log("Seeding Case 4: Changes Requested by Admin...");
  const b4Id = showcaseUuid("case-04");
  const b4StartsAt = dateTime(6, "10:00");

  await database.booking.create({
    data: {
      id: b4Id,
      officialReference: "FP-2026-SHOW-04",
      partnerReference: "FP-SHOWCASE-04-CHANGES-REQUESTED",
      partnerCompanyId,
      productId: seaProduct.id,
      approvalStatus: "CHANGES_REQUESTED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "PENDING",
      serviceDate: day(6),
      departureLocalTime: "10:00",
      serviceStartsAt: b4StartsAt,
      serviceEndsAt: new Date(b4StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Marco Silva",
      leadGuestPhone: "+351 912 345 678",
      leadGuestEmail: "marco.silva@lisbontours.pt",
      pickupHotelName: "Steigenberger ALDAU Beach Hotel Hurghada",
      roomNumber: null, // intentionally left missing
      pickupLocalTime: null,
      notes: "Guest arriving on late flight. Requires boat tour time slot verification.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      passengers: [
        { ordinal: 0, name: "Marco Silva", nationality: "PT", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Lucia Silva", nationality: "PT", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-2),
      capacityReservation: {
        create: {
          productId: seaProduct.id,
          serviceDate: day(6),
          departureLocalTime: "10:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "HELD",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-2) },
          {
            fromStatus: "SUBMITTED",
            toStatus: "CHANGES_REQUESTED",
            actorId: admin.id,
            createdAt: day(-1),
            reason: "Admin review: Please supply room number and guest WhatsApp number for Hurghada harbor gate clearance.",
          },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 5: FP-2026-SHOW-05 | Ready for Departure (Emerald Happy Path)
  // =========================================================================
  console.log("Seeding Case 5: Ready for the tour time slot Happy Path...");
  const b5Id = showcaseUuid("case-05");
  const b5StartsAt = dateTime(1, "07:45");
  const b5ReqDoc = defaultProduct.documentRequirements[0] ?? {
    id: randomUUID(),
    code: "DEMO_VOUCHER",
    title: "Travel confirmation PDF",
  };
  const b5Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "160.00",
    totalUsd: "320.00",
    serviceStartsAt: b5StartsAt,
    requiredDocs: [b5ReqDoc],
  });

  await database.booking.create({
    data: {
      id: b5Id,
      officialReference: "FP-2026-SHOW-05",
      partnerReference: "FP-SHOWCASE-05-READY-GREEN",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY",
      serviceDate: day(1),
      departureLocalTime: "07:45",
      serviceStartsAt: b5StartsAt,
      serviceEndsAt: new Date(b5StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Ambassador Jean-Luc Picard",
      leadGuestPhone: "+33 1 42 68 55 00",
      leadGuestEmail: "jl.picard@diplomatie.gouv.fr",
      pickupHotelName: "The St. Regis Cairo",
      roomNumber: "Royal Suite 2801",
      pickupLocalTime: "07:15",
      pickupPartnerNote: "VIP Guests. Executive Mercedes Sprinter reserved. Chauffeur Mahmoud (+20 100 123 4567) will meet guests in main lobby at 07:15.",
      pickupInternalNote: "All maritime and antiquities security permits cleared. Guide Tarek assigned. Fresh cold water and moist towelettes onboard.",
      pickupAssignedById: admin.id,
      pickupAssignedAt: new Date(Date.now() - 3600000 * 5),
      notes: "High-level delegation. Flawless execution required.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "320.00",
      passengers: [
        { ordinal: 0, name: "Ambassador Jean-Luc Picard", nationality: "FR", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Beverly Crusher", nationality: "FR", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-3),
      confirmedAt: day(-2),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "320.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "320.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "320.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-2),
          details: b5Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(1),
          departureLocalTime: "07:45",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-2) },
        ],
      },
    },
  });

  // Attach uploaded voucher document for Case 5
  try {
    await docService.upload({
      bookingId: b5Id,
      scopePartnerCompanyId: partnerCompanyId,
      code: b5ReqDoc.code,
      passengerOrdinal: null,
      fileName: "Ambassador-Picard-Travel-Voucher.pdf",
      declaredMimeType: "application/pdf",
      bytes: demoPdf("Official Diplomatic Travel Voucher"),
      actorId: partnerUser.id,
    });
  } catch (err: any) {
    console.warn("Could not upload demo PDF voucher for Case 5:", err.message);
  }

  // =========================================================================
  // CASE 6: FP-2026-SHOW-06 | Missing Logistics (Hotel & Room Pending)
  // =========================================================================
  console.log("Seeding Case 6: Missing Logistics (Hotel & Room)...");
  const b6Id = showcaseUuid("case-06");
  const b6StartsAt = dateTime(2, "08:00");
  const b6Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "140.00",
    totalUsd: "280.00",
    serviceStartsAt: b6StartsAt,
  });

  await database.booking.create({
    data: {
      id: b6Id,
      officialReference: "FP-2026-SHOW-06",
      partnerReference: "FP-SHOWCASE-06-MISSING-LOGISTICS",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      missingRequirements: [
        { key: "hotel-name", kind: "HOTEL_NAME", title: "Hotel name", code: null, passengerOrdinal: null },
        { key: "room-number", kind: "ROOM_NUMBER", title: "Room number", code: null, passengerOrdinal: null },
      ],
      serviceDate: day(2),
      departureLocalTime: "08:00",
      serviceStartsAt: b6StartsAt,
      serviceEndsAt: new Date(b6StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Liam O'Connor",
      leadGuestPhone: "+353 87 123 4567",
      leadGuestEmail: "liam.oconnor@dublintravel.ie",
      pickupHotelName: null,
      roomNumber: null,
      pickupLocalTime: null,
      notes: "Guest changing hotels upon arrival in Cairo. Partner will update room details.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "280.00",
      passengers: [
        { ordinal: 0, name: "Liam O'Connor", nationality: "IE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Siobhan O'Connor", nationality: "IE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-2),
      confirmedAt: day(-1),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "280.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "280.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "280.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-1),
          details: b6Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(2),
          departureLocalTime: "08:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-2) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 7: FP-2026-SHOW-07 | Missing Documents (Tab Pulsing Badge)
  // =========================================================================
  console.log("Seeding Case 7: Missing Required Documents...");
  const b7Id = showcaseUuid("case-07");
  const b7StartsAt = dateTime(2, "08:30");
  const b7ReqDoc = defaultProduct.documentRequirements[0] ?? {
    id: randomUUID(),
    code: "DEMO_VOUCHER",
    title: "Travel confirmation PDF",
  };
  const b7Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "150.00",
    totalUsd: "300.00",
    serviceStartsAt: b7StartsAt,
    requiredDocs: [b7ReqDoc],
  });

  await database.booking.create({
    data: {
      id: b7Id,
      officialReference: "FP-2026-SHOW-07",
      partnerReference: "FP-SHOWCASE-07-MISSING-DOCS",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      missingRequirements: [
        {
          key: `document:${b7ReqDoc.id}:booking`,
          kind: "DOCUMENT",
          title: b7ReqDoc.title,
          code: b7ReqDoc.code,
          passengerOrdinal: null,
        },
      ],
      serviceDate: day(2),
      departureLocalTime: "08:30",
      serviceStartsAt: b7StartsAt,
      serviceEndsAt: new Date(b7StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Fatima Al-Mansoor",
      leadGuestPhone: "+971 50 123 4567",
      leadGuestEmail: "fatima.mansoor@emirates-voyages.ae",
      pickupHotelName: "Four Seasons Hotel Cairo at Nile Plaza",
      roomNumber: "904",
      pickupLocalTime: "08:00",
      pickupPartnerNote: "Pickup arranged. Awaiting guest voucher confirmation upload.",
      notes: "Logistics complete. Required travel voucher pending partner upload.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "300.00",
      passengers: [
        { ordinal: 0, name: "Fatima Al-Mansoor", nationality: "AE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Rashid Al-Mansoor", nationality: "AE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-2),
      confirmedAt: day(-1),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "300.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "300.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "300.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-1),
          details: b7Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(2),
          departureLocalTime: "08:30",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-2) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 8: FP-2026-SHOW-08 | Partial Cancellation Applied (Split Party)
  // =========================================================================
  console.log("Seeding Case 8: Partial Cancellation Applied...");
  const b8Id = showcaseUuid("case-08");
  const b8StartsAt = dateTime(4, "09:00");
  const b8Snapshot = buildSnapshotDetails({
    product: luxuryProduct,
    adultCount: 4,
    basePrice: "100.00",
    totalUsd: "400.00",
    serviceStartsAt: b8StartsAt,
  });

  await database.booking.create({
    data: {
      id: b8Id,
      officialReference: "FP-2026-SHOW-08",
      partnerReference: "FP-SHOWCASE-08-PARTIAL-CANCEL",
      partnerCompanyId,
      productId: luxuryProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY",
      cancelledEntitlementAmount: "100.00",
      serviceDate: day(4),
      departureLocalTime: "09:00",
      serviceStartsAt: b8StartsAt,
      serviceEndsAt: new Date(b8StartsAt.getTime() + 240 * 60000),
      adultCount: 3, // 3 remaining adults active on tour
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Sven Hedin Family",
      leadGuestPhone: "+46 8 123 456",
      leadGuestEmail: "sven.hedin@nordic-travel.se",
      pickupHotelName: "Hilton Luxor Resort & Spa",
      roomNumber: "Deluxe Nile View 312",
      pickupLocalTime: "08:15",
      pickupPartnerNote: "3 active guests on manifest. 1 guest cancelled due to altitude fatigue.",
      notes: "Originally 4 adults. 1 adult cancelled per approved exception ($30 fee applied, $70 refunded).",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "400.00",
      passengers: [
        { ordinal: 0, name: "Sven Hedin", nationality: "SE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Astrid Hedin", nationality: "SE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 2, name: "Bjorn Hedin", nationality: "SE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-4),
      confirmedAt: day(-3),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "400.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "400.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "400.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-3),
          details: b8Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: luxuryProduct.id,
          serviceDate: day(4),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 3,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-4) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-3) },
        ],
      },
      exceptionCases: {
        create: {
          kind: "CANCELLATION",
          status: "APPLIED",
          requestNote: "One family member unwell with travel fatigue. 3 guests continuing tour as scheduled.",
          proposedAmount: "30.00",
          finalAmount: "30.00",
          currencyCode: "USD",
          requestedAt: day(-1),
          requestedById: partnerUser.id,
          decidedAt: new Date(),
          decidedById: admin.id,
          decisionReason: "Partial cancellation approved. $30.00 administrative fee applied; 3 guests remain active.",
          affectedAdultCount: 1,
          affectedEntitlementAmount: "100.00",
          policySnapshot: {
            kind: "CANCELLATION",
            counts: { adultCount: 1, childCount: 0, infantCount: 0 },
            beforeCounts: { adultCount: 4, childCount: 0, infantCount: 0 },
            bookingId: b8Id,
            currencyCode: "USD",
            selectedRule: {
              kind: "CANCELLATION",
              chargeKind: "PERCENTAGE",
              chargeValue: "30.00",
              minimumHoursBeforeService: 24,
              adultFeeUsd: null,
              childFeeUsd: null,
              infantFeeUsd: null,
            },
            partyRevision: 0,
            bookingVersion: 1,
            proposedCharge: "30.00",
            serviceStartsAt: b8StartsAt.toISOString(),
            automaticallyFree: false,
            confirmedB2bEntitlement: "400.00",
            selectedTravelerOrdinals: [3],
          },
          decisionDetails: {
            affectedTravelers: [3],
            cancelledAdults: 1,
            remainingAdults: 3,
            originalAdults: 4,
            feeCharged: "30.00",
            refundAmount: "70.00",
          },
        },
      },
    },
  });

  // =========================================================================
  // CASE 9: FP-2026-SHOW-09 | Full Cancellation Approved (Waived / 100% Refund)
  // =========================================================================
  console.log("Seeding Case 9: Full Cancellation Approved & Fee Waived...");
  const b9Id = showcaseUuid("case-09");
  const b9StartsAt = dateTime(7, "09:30");
  const b9Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "135.00",
    totalUsd: "270.00",
    serviceStartsAt: b9StartsAt,
  });

  await database.booking.create({
    data: {
      id: b9Id,
      officialReference: "FP-2026-SHOW-09",
      partnerReference: "FP-SHOWCASE-09-FULL-CANCEL-WAIVED",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "CANCELLED",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      cancelledEntitlementAmount: "270.00",
      serviceDate: day(7),
      departureLocalTime: "09:30",
      serviceStartsAt: b9StartsAt,
      serviceEndsAt: new Date(b9StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Sophie & Thomas Mueller",
      leadGuestPhone: "+49 30 1234 5678",
      leadGuestEmail: "t.mueller@berlintravel.de",
      pickupHotelName: "Kempinski Nile Hotel Cairo",
      roomNumber: "614",
      pickupLocalTime: null,
      notes: "Flight cancelled by airline >48h prior. Full waiver approved per commercial agreement.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "270.00",
      passengers: [
        { ordinal: 0, name: "Sophie Mueller", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Thomas Mueller", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-5),
      confirmedAt: day(-4),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "270.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "270.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "270.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-4),
          details: b9Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(7),
          departureLocalTime: "09:30",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "RELEASED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-5) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-4) },
        ],
      },
      exceptionCases: {
        create: {
          kind: "CANCELLATION",
          status: "WAIVED",
          requestNote: "Connecting flight cancelled by carrier; passengers unable to reach Cairo before tour date.",
          proposedAmount: "0.00",
          finalAmount: "0.00",
          currencyCode: "USD",
          requestedAt: day(-2),
          requestedById: partnerUser.id,
          decidedAt: day(-1),
          decidedById: admin.id,
          decisionReason: "Fee waived per contractual courtesy clause (>48h Lufthansa cancellation notice).",
          affectedAdultCount: 2,
          affectedEntitlementAmount: "270.00",
          policySnapshot: {
            kind: "CANCELLATION",
            counts: { adultCount: 2, childCount: 0, infantCount: 0 },
            beforeCounts: { adultCount: 2, childCount: 0, infantCount: 0 },
            bookingId: b9Id,
            currencyCode: "USD",
            selectedRule: {
              kind: "CANCELLATION",
              chargeKind: "NONE",
              chargeValue: "0.00",
              minimumHoursBeforeService: 48,
              adultFeeUsd: null,
              childFeeUsd: null,
              infantFeeUsd: null,
            },
            partyRevision: 0,
            bookingVersion: 1,
            proposedCharge: "0.00",
            serviceStartsAt: b9StartsAt.toISOString(),
            automaticallyFree: true,
            confirmedB2bEntitlement: "270.00",
            selectedTravelerOrdinals: [0, 1],
          },
          decisionDetails: {
            feeCharged: "0.00",
            refundAmount: "270.00",
            fullWaiver: true,
          },
        },
      },
    },
  });

  // =========================================================================
  // CASE 10: FP-2026-SHOW-10 | No-Show Recorded & Full Penalty Charged
  // =========================================================================
  console.log("Seeding Case 10: No-Show Recorded...");
  const b10Id = showcaseUuid("case-10");
  const b10StartsAt = dateTime(-1, "08:00");
  const b10Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 1,
    basePrice: "180.00",
    totalUsd: "180.00",
    serviceStartsAt: b10StartsAt,
  });

  await database.booking.create({
    data: {
      id: b10Id,
      officialReference: "FP-2026-SHOW-10",
      partnerReference: "FP-SHOWCASE-10-NO-SHOW",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "CANCELLED",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      cancelledEntitlementAmount: "0.00",
      serviceDate: day(-1),
      departureLocalTime: "08:00",
      serviceStartsAt: b10StartsAt,
      serviceEndsAt: new Date(b10StartsAt.getTime() + 180 * 60000),
      adultCount: 1,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Viktor Petrov",
      leadGuestPhone: "+380 67 123 4567",
      leadGuestEmail: "viktor.petrov@kyivtravel.ua",
      pickupHotelName: "InterContinental Cairo Semiramis",
      roomNumber: "518",
      pickupLocalTime: "07:30",
      notes: "Driver waited 35 minutes in hotel lobby; hotel front desk confirmed guest was not reachable.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "180.00",
      passengers: [
        { ordinal: 0, name: "Viktor Petrov", nationality: "UA", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-3),
      confirmedAt: day(-2),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "180.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "180.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "180.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-2),
          details: b10Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(-1),
          departureLocalTime: "08:00",
          capacityMode: "UNLIMITED",
          units: 1,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-2) },
        ],
      },
      exceptionCases: {
        create: {
          kind: "CANCELLATION",
          status: "APPLIED",
          requestNote: "Guest did not appear at lobby pickup. Dispatch driver waited 35 minutes; phone unreachable.",
          proposedAmount: "180.00",
          finalAmount: "180.00",
          currencyCode: "USD",
          requestedAt: day(-1),
          requestedById: admin.id,
          decidedAt: day(-1),
          decidedById: admin.id,
          decisionReason: "Admin approved the full cancellation charge for non-attendance. Chauffeur wait-time logged.",
          affectedAdultCount: 1,
          affectedEntitlementAmount: "180.00",
          policySnapshot: {
            kind: "CANCELLATION",
            counts: { adultCount: 1, childCount: 0, infantCount: 0 },
            beforeCounts: { adultCount: 1, childCount: 0, infantCount: 0 },
            bookingId: b10Id,
            currencyCode: "USD",
            selectedRule: {
              kind: "CANCELLATION",
              chargeKind: "FULL",
              chargeValue: "0.00",
              minimumHoursBeforeService: 0,
              adultFeeUsd: null,
              childFeeUsd: null,
              infantFeeUsd: null,
            },
            partyRevision: 0,
            bookingVersion: 1,
            proposedCharge: "180.00",
            serviceStartsAt: b10StartsAt.toISOString(),
            automaticallyFree: false,
            confirmedB2bEntitlement: "180.00",
            selectedTravelerOrdinals: [0],
          },
          decisionDetails: {
            penaltyCharged: "180.00",
            refundAmount: "0.00",
            fullPenalty: true,
          },
        },
      },
    },
  });

  // =========================================================================
  // CASE 11: FP-2026-SHOW-11 | Wallet-Funded with Consumed Add-on Extras
  // =========================================================================
  console.log("Seeding Case 11: Wallet-Funded with Consumed Add-on Extras...");
  const b11Id = showcaseUuid("case-11");
  const b11StartsAt = dateTime(3, "09:00");
  const b11Choice = defaultProduct.optionGroups[0]?.choices[0];
  const b11ChoiceId = b11Choice?.id ?? randomUUID();

  // Snapshot with base + add-on line
  const b11Duration = defaultProduct.durationMinutes ?? 180;
  const b11EndsAt = new Date(b11StartsAt.getTime() + b11Duration * 60000);
  const b11Snapshot = {
    fx: { unitsPerUsd: "1.00000000", effectiveFrom: day(-90).toISOString(), rateVersionId: null },
    lines: [
      {
        code: "ADULT",
        kind: "BASE" as const,
        label: "Adult",
        source: "GLOBAL_BASE",
        quantity: 2,
        totalUsd: "280.00",
        amountUsd: "140.00",
        chargeUnit: "ADULT",
        basePriceId: null,
        partnerOverrideId: null,
        unitSettlementAmount: "140.00",
        totalSettlementAmount: "280.00",
        settlementCurrencyCode: "USD",
      },
      {
        code: "EXTRA_PICKUP",
        kind: "ADDON" as const,
        label: "Private pickup upgrade",
        source: "EXTRA_SERVICE",
        quantity: 1,
        totalUsd: "40.00",
        amountUsd: "40.00",
        chargeUnit: "UNIT",
        basePriceId: null,
        partnerOverrideId: null,
        unitSettlementAmount: "40.00",
        totalSettlementAmount: "40.00",
        settlementCurrencyCode: "USD",
      },
    ],
    product: {
      id: defaultProduct.id,
      code: defaultProduct.code,
      name: defaultProduct.name,
      categoryId: defaultProduct.categoryId,
    },
    promotion: null,
    adjustment: null,
    quoteToken: createHash("sha256").update("320.00").digest("hex"),
    requirements: { documents: [], hotelName: true, roomNumber: true },
    baseUsdAmount: "280.00",
    addonUsdAmount: "40.00",
    discountUsdAmount: "0.00",
    finalUsdAmount: "320.00",
    settlementAmount: "320.00",
    settlementCurrencyCode: "USD",
    travelerCounts: { adultCount: 2, childCount: 0, infantCount: 0 },
    serviceTiming: {
      timeZone: "Africa/Cairo",
      serviceStartsAt: b11StartsAt.toISOString(),
      serviceEndsAt: b11EndsAt.toISOString(),
      durationMinutes: b11Duration,
    },
    exceptionPolicy: {
      rules: [
        { kind: "CANCELLATION", chargeKind: "NONE", minimumHoursBeforeService: 24, chargeValue: "0.00", adultFeeUsd: null, childFeeUsd: null, infantFeeUsd: null },
      ],
      serviceStartsAt: b11StartsAt.toISOString(),
    },
    guestLanguageCode: "en",
    guideAssignmentId: null,
    customerInformation: {
      title: defaultProduct.name,
      extras: [{ label: "Private pickup upgrade", choiceId: b11ChoiceId }],
      location: defaultProduct.serviceLocation,
      sourceLocale: "en",
      translations: [],
    },
  };

  await database.booking.create({
    data: {
      id: b11Id,
      officialReference: "FP-2026-SHOW-11",
      partnerReference: "FP-SHOWCASE-11-WALLET-EXTRAS",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY",
      selectedOptionChoiceIds: [b11ChoiceId],
      consumedOptionChoiceIds: [b11ChoiceId], // Marked consumed!
      serviceDate: day(3),
      departureLocalTime: "09:00",
      serviceStartsAt: b11StartsAt,
      serviceEndsAt: b11EndsAt,
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Amira & Tariq Hassan",
      leadGuestPhone: "+966 50 123 4567",
      leadGuestEmail: "tariq.hassan@riyadhtravel.sa",
      pickupHotelName: "Fairmont Nile City Cairo",
      roomNumber: "Signature Suite 1902",
      pickupLocalTime: "08:15",
      pickupPartnerNote: "Private luxury Mercedes pickup booked and confirmed.",
      notes: "Settled seamlessly via Partner Prepaid Wallet balance. Extra services consumed.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "320.00",
      passengers: [
        { ordinal: 0, name: "Tariq Hassan", nationality: "SA", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Amira Hassan", nationality: "SA", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-2),
      confirmedAt: day(-1),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "280.00",
          addonUsdAmount: "40.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "320.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "320.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-1),
          details: b11Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(3),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      walletFunding: {
        create: {
          partnerCompanyId,
          // A visual fixture has no verified Wallet payment or settlement journal.
          source: "ACCOUNT",
          capturedUsd: "0.00",
          appliedUsd: "0.00",
          appliedSettlementAmount: "0.00",
          policy: { mode: "OPTIONAL" },
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-2) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 12: FP-2026-SHOW-12 | Completed Tour with Financial Reconciliation & Receipt
  // =========================================================================
  console.log("Seeding Case 12: Completed Tour with Financial Reconciliation...");
  const b12Id = showcaseUuid("case-12");
  const b12StartsAt = dateTime(-5, "09:00");
  const b12Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "210.00",
    totalUsd: "420.00",
    serviceStartsAt: b12StartsAt,
  });

  await database.booking.create({
    data: {
      id: b12Id,
      officialReference: "FP-2026-SHOW-12",
      partnerReference: "FP-SHOWCASE-12-COMPLETED-FINANCE",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "COMPLETED",
      readinessStatus: "READY",
      operationalCompletedAt: day(-5),
      financialPostedAt: day(-4),
      serviceDate: day(-5),
      departureLocalTime: "09:00",
      serviceStartsAt: b12StartsAt,
      serviceEndsAt: new Date(b12StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "David & Sarah Jenkins",
      leadGuestPhone: "+44 20 7946 0912",
      leadGuestEmail: "sarah.jenkins@londonvoyages.co.uk",
      pickupHotelName: "Sofitel Cairo Nile El Gezirah",
      roomNumber: "Prestige Suite 1408",
      pickupLocalTime: "08:30",
      pickupPartnerNote: "Tour completed successfully. Guest review: 5 stars.",
      notes: "Full tour operated. Payment collected by Partner and verified by Finance.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "420.00",
      passengers: [
        { ordinal: 0, name: "David Jenkins", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Sarah Jenkins", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-10),
      confirmedAt: day(-9),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "420.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "420.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "420.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-9),
          details: b12Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(-5),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-10) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-9) },
        ],
      },
    },
  });

  // Record customer collection receipt for Case 12
  try {
    const receiptStorage = createFinanceReceiptStorage();
    const receiptKey = `${showcaseUuid("case-12-receipt")}.blob`;
    const receiptBytes = demoPdf("Official Customer Collection Receipt - Completed Tour");
    try {
      await receiptStorage.get(receiptKey);
    } catch (error) {
      if (!(error instanceof DocumentStorageNotFoundError)) throw error;
      await receiptStorage.put(receiptKey, receiptBytes);
    }

    await database.financeReceipt.create({
      data: {
        id: showcaseUuid("case-12-receipt-id"),
        partnerCompanyId,
        bookingId: b12Id,
        purpose: "COLLECTION",
        collector: "PARTNER",
        originalFileName: "Official-Partner-Collection-Receipt-FP-SHOW-12.pdf",
        mimeType: "application/pdf",
        byteSize: receiptBytes.length,
        storageKey: receiptKey,
        uploadedByUserId: partnerUser.id,
        claimedAt: day(-4),
      },
    });

    await database.bookingCustomerCollection.create({
      data: {
        id: showcaseUuid("case-12-collection-id"),
        bookingId: b12Id,
        collector: "PARTNER",
        kind: "PAYMENT",
        signedAmount: "420.00",
        currencyCode: "USD",
        methodCode: "DEMO_CASH",
        occurredAt: day(-5),
        reference: "REC-FP-SHOW-12-PAID",
        note: "Full tour collection received by Partner and verified by Finance.",
        receiptStorageKey: receiptKey,
        recordedByUserId: partnerUser.id,
      },
    });
  } catch (err: any) {
    console.warn("Could not create collection receipt for Case 12:", err.message);
  }

  // =========================================================================
  // CASE 13: FP-2026-SHOW-13 | Admin Requirement Waiver (Alternative Accommodation)
  // =========================================================================
  console.log("Seeding Case 13: Admin Requirement Waiver...");
  const b13Id = showcaseUuid("case-13");
  const b13StartsAt = dateTime(3, "08:00");
  const b13Snapshot = buildSnapshotDetails({
    product: luxuryProduct,
    adultCount: 2,
    basePrice: "190.00",
    totalUsd: "380.00",
    serviceStartsAt: b13StartsAt,
  });

  await database.booking.create({
    data: {
      id: b13Id,
      officialReference: "FP-2026-SHOW-13",
      partnerReference: "FP-SHOWCASE-13-ADMIN-WAIVER",
      partnerCompanyId,
      productId: luxuryProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY_WITH_WAIVER", // Violet status pill!
      serviceDate: day(3),
      departureLocalTime: "08:00",
      serviceStartsAt: b13StartsAt,
      serviceEndsAt: new Date(b13StartsAt.getTime() + 240 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Captain James Sterling",
      leadGuestPhone: "+1 212 555 0188",
      leadGuestEmail: "captain.sterling@yachtcharters.com",
      pickupHotelName: "Luxor Marina Private Dock",
      roomNumber: null, // intentionally null
      pickupLocalTime: "07:30",
      pickupPartnerNote: "Pickup at Luxor Marina Gate 3. Yacht berth #12.",
      notes: "Guest staying on private chartered yacht 'Nile Crown'. Room number requirement waived by Admin.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "380.00",
      passengers: [
        { ordinal: 0, name: "Captain James Sterling", nationality: "US", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Victoria Sterling", nationality: "US", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-3),
      confirmedAt: day(-2),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "380.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "380.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "380.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-2),
          details: b13Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: luxuryProduct.id,
          serviceDate: day(3),
          departureLocalTime: "08:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      requirementWaivers: {
        create: {
          requirementKey: "room-number",
          partyRevision: 0,
          actorId: admin.id,
          reason: "Guest staying on private chartered yacht 'Nile Crown' at Luxor Marina Dock 4. No hotel room number applicable.",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-2) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 14: FP-2026-SHOW-14 | Dedicated Staff Operator Assigned
  // =========================================================================
  console.log("Seeding Case 14: Dedicated Staff Assigned...");
  const b14Id = showcaseUuid("case-14");
  const b14StartsAt = dateTime(2, "09:00");
  const b14Snapshot = buildSnapshotDetails({
    product: defaultProduct,
    adultCount: 2,
    basePrice: "165.00",
    totalUsd: "330.00",
    serviceStartsAt: b14StartsAt,
  });

  await database.booking.create({
    data: {
      id: b14Id,
      officialReference: "FP-2026-SHOW-14",
      partnerReference: "FP-SHOWCASE-14-STAFF-ASSIGNED",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE",
      completionStatus: "NOT_READY",
      readinessStatus: "READY",
      serviceDate: day(2),
      departureLocalTime: "09:00",
      serviceStartsAt: b14StartsAt,
      serviceEndsAt: new Date(b14StartsAt.getTime() + 180 * 60000),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      leadGuestName: "Klaus & Greta Weber",
      leadGuestPhone: "+49 89 1234 5678",
      leadGuestEmail: "klaus.weber@bavaria-tours.de",
      pickupHotelName: "Steigenberger Hotel El Tahrir Cairo",
      roomNumber: "805",
      pickupLocalTime: "08:15",
      pickupPartnerNote: "Dedicated platform operations specialist assigned to oversee airport-to-tour transition.",
      notes: "Operations dispatch monitored by assigned platform coordinator.",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "330.00",
      passengers: [
        { ordinal: 0, name: "Klaus Weber", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Greta Weber", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-3),
      confirmedAt: day(-2),
      commercialSnapshot: {
        create: {
          baseUsdAmount: "330.00",
          addonUsdAmount: "0.00",
          discountUsdAmount: "0.00",
          finalUsdAmount: "330.00",
          settlementCurrencyCode: "USD",
          settlementAmount: "330.00",
          unitsPerUsd: "1.00000000",
          confirmedByUserId: admin.id,
          confirmedAt: day(-2),
          details: b14Snapshot,
        },
      },
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(2),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "CONFIRMED",
        },
      },
      staffAssignments: {
        create: {
          userId: staffUser.id,
          assignedByUserId: admin.id,
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: day(-2) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 15: Draft Booking (Partner Workspace Pre-Submission)
  // =========================================================================
  console.log("Seeding Case 15: Draft Booking...");
  const b15Id = showcaseUuid("BOOKING_15");

  await database.booking.create({
    data: {
      id: b15Id,
      officialReference: "FP-2026-SHOW-15",
      partnerReference: "FP-SHOWCASE-15-DRAFT",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "DRAFT",
      completionStatus: "NOT_READY",
      readinessStatus: "PENDING",
      leadGuestName: "Helena & Carlos Gomez",
      leadGuestPhone: "+34 612 345 678",
      leadGuestEmail: "helena.gomez@madrid-travel.es",
      guestLanguageCode: "es",
      serviceDate: day(5),
      departureLocalTime: "10:00",
      serviceStartsAt: dateTime(5, "10:00"),
      serviceEndsAt: dateTime(5, "13:30"),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      requestedCapacityUnits: 2,
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "190.00",
      pickupHotelName: "Kempinski Nile Hotel Cairo",
      roomNumber: "412",
      pickupLocalTime: "09:15",
      notes: "Draft reservation being finalized by partner agency.",
      passengers: [
        { ordinal: 0, name: "Helena Gomez", nationality: "ES", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Carlos Gomez", nationality: "ES", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: partnerUser.id,
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(5),
          departureLocalTime: "10:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "HELD",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "DRAFT", actorId: partnerUser.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 16: Newly Submitted Booking (First Approval Waiting Queue)
  // =========================================================================
  console.log("Seeding Case 16: Newly Submitted Booking (Approval Queue)...");
  const b16Id = showcaseUuid("BOOKING_16");

  await database.booking.create({
    data: {
      id: b16Id,
      officialReference: "FP-2026-SHOW-16",
      partnerReference: "FP-SHOWCASE-16-SUBMITTED",
      partnerCompanyId,
      productId: luxuryProduct.id,
      approvalStatus: "SUBMITTED",
      completionStatus: "NOT_READY",
      readinessStatus: "PENDING",
      leadGuestName: "Lord Arthur Henderson & Family",
      leadGuestPhone: "+44 7700 900077",
      leadGuestEmail: "arthur.henderson@mayfair-advisors.co.uk",
      guestLanguageCode: "en",
      serviceDate: day(3),
      departureLocalTime: "08:30",
      serviceStartsAt: dateTime(3, "08:30"),
      serviceEndsAt: dateTime(3, "12:00"),
      adultCount: 4,
      childCount: 0,
      infantCount: 0,
      requestedCapacityUnits: 4,
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "440.00",
      pickupHotelName: "Four Seasons Hotel Cairo at The First Residence",
      roomNumber: "Presidential Suite 801",
      pickupLocalTime: "07:45",
      notes: "First-time VIP guests requesting English speaking senior Egyptologist guide.",
      passengers: [
        { ordinal: 0, name: "Lord Arthur Henderson", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Lady Beatrice Henderson", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 2, name: "Charles Henderson", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 3, name: "Emily Henderson", nationality: "GB", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: partnerUser.id,
      submittedAt: day(-1),
      capacityReservation: {
        create: {
          productId: luxuryProduct.id,
          serviceDate: day(3),
          departureLocalTime: "08:30",
          capacityMode: "UNLIMITED",
          units: 4,
          status: "HELD",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-1) },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 17: Booking Rejected (Admin Rejection Workflow)
  // =========================================================================
  console.log("Seeding Case 17: Booking Rejected...");
  const b17Id = showcaseUuid("BOOKING_17");

  await database.booking.create({
    data: {
      id: b17Id,
      officialReference: "FP-2026-SHOW-17",
      partnerReference: "FP-SHOWCASE-17-REJECTED",
      partnerCompanyId,
      productId: defaultProduct.id,
      approvalStatus: "REJECTED",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      leadGuestName: "Dmitri & Svetlana Voronin Group",
      leadGuestPhone: "+49 30 1234567",
      leadGuestEmail: "dmitri.voronin@berlin-expeditions.de",
      guestLanguageCode: "de",
      serviceDate: day(1),
      departureLocalTime: "09:00",
      serviceStartsAt: dateTime(1, "09:00"),
      serviceEndsAt: dateTime(1, "13:00"),
      adultCount: 6,
      childCount: 0,
      infantCount: 0,
      requestedCapacityUnits: 6,
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "570.00",
      pickupHotelName: "Steigenberger Hotel El Tahrir Cairo",
      roomNumber: "620",
      pickupLocalTime: "08:15",
      notes: "Rejected due to private boat vessel maintenance and sold out group allocation.",
      passengers: [
        { ordinal: 0, name: "Dmitri Voronin", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Svetlana Voronin", nationality: "DE", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: admin.id,
      submittedAt: day(-3),
      capacityReservation: {
        create: {
          productId: defaultProduct.id,
          serviceDate: day(1),
          departureLocalTime: "09:00",
          capacityMode: "UNLIMITED",
          units: 6,
          status: "RELEASED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-3) },
          { fromStatus: "SUBMITTED", toStatus: "REJECTED", actorId: admin.id, createdAt: day(-2), reason: "Rejected due to private boat vessel maintenance and sold out group allocation." },
        ],
      },
    },
  });

  // =========================================================================
  // CASE 18: Booking Withdrawn (Partner Withdrawal Workflow)
  // =========================================================================
  console.log("Seeding Case 18: Booking Withdrawn...");
  const b18Id = showcaseUuid("BOOKING_18");

  await database.booking.create({
    data: {
      id: b18Id,
      officialReference: "FP-2026-SHOW-18",
      partnerReference: "FP-SHOWCASE-18-WITHDRAWN",
      partnerCompanyId,
      productId: luxuryProduct.id,
      approvalStatus: "WITHDRAWN",
      completionStatus: "NOT_READY",
      readinessStatus: "NOT_READY",
      leadGuestName: "Nadia & Youssef Mansi",
      leadGuestPhone: "+20 100 234 5678",
      leadGuestEmail: "nadia.mansi@cairo-voyages.com",
      guestLanguageCode: "ar",
      serviceDate: day(4),
      departureLocalTime: "11:00",
      serviceStartsAt: dateTime(4, "11:00"),
      serviceEndsAt: dateTime(4, "14:30"),
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
      requestedCapacityUnits: 2,
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      declaredPartnerCollectionAmount: "220.00",
      pickupHotelName: "Marriott Mena House, Cairo",
      roomNumber: "Garden View 214",
      pickupLocalTime: "10:15",
      notes: "Partner withdrew submission before approval due to client rebooking alternative tour dates.",
      passengers: [
        { ordinal: 0, name: "Nadia Mansi", nationality: "EG", birthDate: null, identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Youssef Mansi", nationality: "EG", birthDate: null, identityNumber: null, identityExpiry: null },
      ],
      createdByUserId: partnerUser.id,
      updatedByUserId: partnerUser.id,
      submittedAt: day(-4),
      capacityReservation: {
        create: {
          productId: luxuryProduct.id,
          serviceDate: day(4),
          departureLocalTime: "11:00",
          capacityMode: "UNLIMITED",
          units: 2,
          status: "RELEASED",
        },
      },
      lifecycleEvents: {
        create: [
          { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(-4) },
          { fromStatus: "SUBMITTED", toStatus: "WITHDRAWN", actorId: partnerUser.id, createdAt: day(-3), reason: "Partner withdrew submission before approval due to client rebooking alternative tour dates." },
        ],
      },
    },
  });

  // =========================================================================
  // 18 REALISTIC OPERATIONAL BOOKINGS (FP-2026-101 to FP-2026-118)
  // Total Platform Bookings for Partner 1: 18 Showcase + 18 Operational = 36 Bookings
  // =========================================================================
  console.log("Seeding 18 Operational Bookings (Past, Today, Tomorrow, Future)...");

  type OpBookingDef = {
    id: string;
    ref: string;
    partnerRef: string;
    product: typeof defaultProduct;
    dateOffset: number;
    time: string;
    status: "CONFIRMED" | "SUBMITTED" | "DRAFT";
    completion: "COMPLETED" | "NOT_READY";
    readiness: "READY" | "PENDING";
    adults: number;
    children: number;
    infants: number;
    leadName: string;
    leadPhone: string;
    leadEmail: string;
    hotel: string;
    room: string | null;
    pickupTime: string;
    guestLang: string;
    price: string;
    pickupNote?: string;
    notes?: string;
    passengers: Array<{ ordinal: number; name: string; nationality: string; ageYears?: number }>;
  };

  const opBookingsData: OpBookingDef[] = [
    // --- Past Operated (Completed) ---
    {
      id: showcaseUuid("op-101"),
      ref: "FP-2026-101",
      partnerRef: "BK-PRT1-101",
      product: defaultProduct,
      dateOffset: -3,
      time: "08:15",
      status: "CONFIRMED",
      completion: "COMPLETED",
      readiness: "READY",
      adults: 3,
      children: 0,
      infants: 0,
      leadName: "Sophie Dubois & Family",
      leadPhone: "+33 6 12 34 56 78",
      leadEmail: "sophie.dubois@paris-voyages.fr",
      hotel: "Steigenberger Hotel El Tahrir Cairo",
      room: "304",
      pickupTime: "07:30",
      guestLang: "fr",
      price: "450.00",
      notes: "Tour completed successfully. Guest review: 5/5 stars.",
      passengers: [
        { ordinal: 0, name: "Sophie Dubois", nationality: "FR" },
        { ordinal: 1, name: "Marc Dubois", nationality: "FR" },
        { ordinal: 2, name: "Elise Dubois", nationality: "FR" },
      ],
    },
    {
      id: showcaseUuid("op-102"),
      ref: "FP-2026-102",
      partnerRef: "BK-PRT1-102",
      product: luxuryProduct,
      dateOffset: -2,
      time: "09:30",
      status: "CONFIRMED",
      completion: "COMPLETED",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Oliver & Charlotte Davies",
      leadPhone: "+44 20 7123 4567",
      leadEmail: "oliver.davies@london-escapes.co.uk",
      hotel: "Sofitel Cairo Nile El Gezirah",
      room: "512",
      pickupTime: "08:45",
      guestLang: "en",
      price: "380.00",
      notes: "Private Nile sail executed smoothly. All services confirmed.",
      passengers: [
        { ordinal: 0, name: "Oliver Davies", nationality: "GB" },
        { ordinal: 1, name: "Charlotte Davies", nationality: "GB" },
      ],
    },
    {
      id: showcaseUuid("op-103"),
      ref: "FP-2026-103",
      partnerRef: "BK-PRT1-103",
      product: defaultProduct,
      dateOffset: -2,
      time: "09:00",
      status: "CONFIRMED",
      completion: "COMPLETED",
      readiness: "READY",
      adults: 2,
      children: 1,
      infants: 0,
      leadName: "Matthias & Anja Becker",
      leadPhone: "+49 89 9876 5432",
      leadEmail: "matthias.becker@munich-tours.de",
      hotel: "Kempinski Nile Hotel Cairo",
      room: "201",
      pickupTime: "08:15",
      guestLang: "de",
      price: "410.00",
      notes: "Family tour with diving briefing for child participant.",
      passengers: [
        { ordinal: 0, name: "Matthias Becker", nationality: "DE" },
        { ordinal: 1, name: "Anja Becker", nationality: "DE" },
        { ordinal: 2, name: "Lukas Becker", nationality: "DE", ageYears: 9 },
      ],
    },
    {
      id: showcaseUuid("op-104"),
      ref: "FP-2026-104",
      partnerRef: "BK-PRT1-104",
      product: luxuryProduct,
      dateOffset: -1,
      time: "09:45",
      status: "CONFIRMED",
      completion: "COMPLETED",
      readiness: "READY",
      adults: 4,
      children: 0,
      infants: 0,
      leadName: "Ahmed & Layla Al-Rashid",
      leadPhone: "+971 4 391 2345",
      leadEmail: "ahmed.alrashid@gulf-expeditions.ae",
      hotel: "Cairo Marriott Hotel & Omar Khayyam Casino",
      room: "1102",
      pickupTime: "09:00",
      guestLang: "ar",
      price: "620.00",
      notes: "Private group sail. Arabic speaking guide provided.",
      passengers: [
        { ordinal: 0, name: "Ahmed Al-Rashid", nationality: "AE" },
        { ordinal: 1, name: "Layla Al-Rashid", nationality: "AE" },
        { ordinal: 2, name: "Khalid Al-Rashid", nationality: "AE" },
        { ordinal: 3, name: "Fatima Al-Rashid", nationality: "AE" },
      ],
    },

    // --- TODAY'S TOURS (Day 0) - Active Pickups Desk Highlights ---
    {
      id: showcaseUuid("op-105"),
      ref: "FP-2026-105",
      partnerRef: "BK-PRT1-105",
      product: defaultProduct,
      dateOffset: 0,
      time: "08:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Dr. Ethan & Grace Miller",
      leadPhone: "+1 617 555 0192",
      leadEmail: "ethan.miller@boston-adventures.com",
      hotel: "Cairo Marriott Hotel & Omar Khayyam Casino",
      room: "409",
      pickupTime: "07:15",
      guestLang: "en",
      price: "340.00",
      pickupNote: "Morning pickup at main lobby. Chauffeur Mahmoud assigned (Silver Mercedes Van).",
      notes: "VIP guests on diving safari. Morning briefing confirmed.",
      passengers: [
        { ordinal: 0, name: "Dr. Ethan Miller", nationality: "US" },
        { ordinal: 1, name: "Grace Miller", nationality: "US" },
      ],
    },
    {
      id: showcaseUuid("op-106"),
      ref: "FP-2026-106",
      partnerRef: "BK-PRT1-106",
      product: luxuryProduct,
      dateOffset: 0,
      time: "09:30",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Isabella Martinez",
      leadPhone: "+34 91 555 1234",
      leadEmail: "isabella.martinez@iberia-lux.es",
      hotel: "Marriott Mena House, Cairo",
      room: "105",
      pickupTime: "08:45",
      guestLang: "es",
      price: "380.00",
      pickupNote: "Historic palace wing reception. Chauffeur Tarek dispatched.",
      notes: "Private felucca sail. Spanish speaking Egyptologist assigned.",
      passengers: [
        { ordinal: 0, name: "Isabella Martinez", nationality: "ES" },
        { ordinal: 1, name: "Mateo Gomez", nationality: "ES" },
      ],
    },
    {
      id: showcaseUuid("op-107"),
      ref: "FP-2026-107",
      partnerRef: "BK-PRT1-107",
      product: defaultProduct,
      dateOffset: 0,
      time: "11:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 3,
      children: 0,
      infants: 0,
      leadName: "Liam & Emma Wilson",
      leadPhone: "+1 416 555 0144",
      leadEmail: "liam.wilson@toronto-travel.ca",
      hotel: "Four Seasons Hotel Cairo at Nile Plaza",
      room: "820",
      pickupTime: "10:15",
      guestLang: "en",
      price: "495.00",
      pickupNote: "Concierge desk pickup. Water and light snacks requested.",
      notes: "Introductory scuba session at protected marine preserve.",
      passengers: [
        { ordinal: 0, name: "Liam Wilson", nationality: "CA" },
        { ordinal: 1, name: "Emma Wilson", nationality: "CA" },
        { ordinal: 2, name: "Aiden Wilson", nationality: "CA" },
      ],
    },
    {
      id: showcaseUuid("op-108"),
      ref: "FP-2026-108",
      partnerRef: "BK-PRT1-108",
      product: luxuryProduct,
      dateOffset: 0,
      time: "14:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Hiroshi & Yoko Tanaka",
      leadPhone: "+81 3 5555 0199",
      leadEmail: "hiroshi.tanaka@tokyo-voyages.jp",
      hotel: "InterContinental Cairo Semiramis",
      room: "614",
      pickupTime: "13:15",
      guestLang: "en",
      price: "380.00",
      pickupNote: "Nile-side entrance pickup. Private vehicle assigned.",
      notes: "Afternoon sunset cruise with refreshments included.",
      passengers: [
        { ordinal: 0, name: "Hiroshi Tanaka", nationality: "JP" },
        { ordinal: 1, name: "Yoko Tanaka", nationality: "JP" },
      ],
    },

    // --- TOMORROW'S TOURS (Day 1) ---
    {
      id: showcaseUuid("op-109"),
      ref: "FP-2026-109",
      partnerRef: "BK-PRT1-109",
      product: defaultProduct,
      dateOffset: 1,
      time: "08:30",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Hans & Ingrid Lindqvist",
      leadPhone: "+46 8 123 4567",
      leadEmail: "hans.lindqvist@nordic-expeditions.se",
      hotel: "The St. Regis Cairo",
      room: "1402",
      pickupTime: "07:45",
      guestLang: "en",
      price: "330.00",
      pickupNote: "Valet entrance pickup. Chauffeur assigned.",
      notes: "Early tour time slot for Red Sea private boat transition.",
      passengers: [
        { ordinal: 0, name: "Hans Lindqvist", nationality: "SE" },
        { ordinal: 1, name: "Ingrid Lindqvist", nationality: "SE" },
      ],
    },
    {
      id: showcaseUuid("op-110"),
      ref: "FP-2026-110",
      partnerRef: "BK-PRT1-110",
      product: luxuryProduct,
      dateOffset: 1,
      time: "10:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 1,
      infants: 0,
      leadName: "Lucas & Mia Rossi",
      leadPhone: "+39 06 698 1234",
      leadEmail: "lucas.rossi@roma-viaggi.it",
      hotel: "Steigenberger Hotel El Tahrir Cairo",
      room: "318",
      pickupTime: "09:15",
      guestLang: "it",
      price: "420.00",
      pickupNote: "Child seat requested for transfer.",
      notes: "Family cruise with Italian speaking coordinator.",
      passengers: [
        { ordinal: 0, name: "Lucas Rossi", nationality: "IT" },
        { ordinal: 1, name: "Mia Rossi", nationality: "IT" },
        { ordinal: 2, name: "Matteo Rossi", nationality: "IT", ageYears: 7 },
      ],
    },
    {
      id: showcaseUuid("op-111"),
      ref: "FP-2026-111",
      partnerRef: "BK-PRT1-111",
      product: defaultProduct,
      dateOffset: 1,
      time: "13:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Alexander & Ekaterina Smirnov",
      leadPhone: "+49 30 555 9012",
      leadEmail: "ekaterina.smirnov@berlin-luxury.de",
      hotel: "Fairmont Nile City",
      room: "905",
      pickupTime: "12:15",
      guestLang: "en",
      price: "340.00",
      pickupNote: "North tower lobby reception.",
      notes: "Diving gear sizes pre-registered in manifest.",
      passengers: [
        { ordinal: 0, name: "Alexander Smirnov", nationality: "DE" },
        { ordinal: 1, name: "Ekaterina Smirnov", nationality: "DE" },
      ],
    },

    // --- FUTURE CONFIRMED (Days 2 to 4) ---
    {
      id: showcaseUuid("op-112"),
      ref: "FP-2026-112",
      partnerRef: "BK-PRT1-112",
      product: luxuryProduct,
      dateOffset: 2,
      time: "09:00",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Benjamin & Chloe Taylor",
      leadPhone: "+61 2 9876 5432",
      leadEmail: "benjamin.taylor@sydney-voyages.com.au",
      hotel: "Conrad Cairo",
      room: "701",
      pickupTime: "08:15",
      guestLang: "en",
      price: "380.00",
      notes: "Honeymoon couple. Welcome amenities confirmed.",
      passengers: [
        { ordinal: 0, name: "Benjamin Taylor", nationality: "AU" },
        { ordinal: 1, name: "Chloe Taylor", nationality: "AU" },
      ],
    },
    {
      id: showcaseUuid("op-113"),
      ref: "FP-2026-113",
      partnerRef: "BK-PRT1-113",
      product: defaultProduct,
      dateOffset: 3,
      time: "08:30",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Gabriel & Valentina Morales",
      leadPhone: "+52 55 1234 5678",
      leadEmail: "gabriel.morales@cdmx-tours.mx",
      hotel: "Ramses Hilton",
      room: "1208",
      pickupTime: "07:45",
      guestLang: "es",
      price: "330.00",
      notes: "Spanish language tour option confirmed.",
      passengers: [
        { ordinal: 0, name: "Gabriel Morales", nationality: "MX" },
        { ordinal: 1, name: "Valentina Morales", nationality: "MX" },
      ],
    },
    {
      id: showcaseUuid("op-114"),
      ref: "FP-2026-114",
      partnerRef: "BK-PRT1-114",
      product: luxuryProduct,
      dateOffset: 4,
      time: "09:30",
      status: "CONFIRMED",
      completion: "NOT_READY",
      readiness: "READY",
      adults: 4,
      children: 0,
      infants: 0,
      leadName: "Sebastian & Clara Fischer",
      leadPhone: "+41 22 555 0133",
      leadEmail: "sebastian.fischer@geneve-voyages.ch",
      hotel: "Sofitel Cairo Nile El Gezirah",
      room: "416",
      pickupTime: "08:45",
      guestLang: "de",
      price: "760.00",
      notes: "VIP delegation private sail with catering included.",
      passengers: [
        { ordinal: 0, name: "Sebastian Fischer", nationality: "CH" },
        { ordinal: 1, name: "Clara Fischer", nationality: "CH" },
        { ordinal: 2, name: "Maximilian Fischer", nationality: "CH" },
        { ordinal: 3, name: "Laura Fischer", nationality: "CH" },
      ],
    },

    // --- QUEUE: SUBMITTED (Days 5 & 6) ---
    {
      id: showcaseUuid("op-115"),
      ref: "FP-2026-115",
      partnerRef: "BK-PRT1-115",
      product: defaultProduct,
      dateOffset: 5,
      time: "10:00",
      status: "SUBMITTED",
      completion: "NOT_READY",
      readiness: "PENDING",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "William & Olivia Brown",
      leadPhone: "+1 312 555 0177",
      leadEmail: "william.brown@chicago-expeditions.com",
      hotel: "Cairo Marriott Hotel & Omar Khayyam Casino",
      room: "618",
      pickupTime: "09:15",
      guestLang: "en",
      price: "330.00",
      notes: "Newly submitted booking in administrative approval queue.",
      passengers: [
        { ordinal: 0, name: "William Brown", nationality: "US" },
        { ordinal: 1, name: "Olivia Brown", nationality: "US" },
      ],
    },
    {
      id: showcaseUuid("op-116"),
      ref: "FP-2026-116",
      partnerRef: "BK-PRT1-116",
      product: luxuryProduct,
      dateOffset: 6,
      time: "08:00",
      status: "SUBMITTED",
      completion: "NOT_READY",
      readiness: "PENDING",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Antoine & Camille Laurent",
      leadPhone: "+33 1 42 68 55 00",
      leadEmail: "camille.laurent@paris-privilege.fr",
      hotel: "Kempinski Nile Hotel Cairo",
      room: "524",
      pickupTime: "07:15",
      guestLang: "fr",
      price: "380.00",
      notes: "Waiting for administrative permit verification.",
      passengers: [
        { ordinal: 0, name: "Antoine Laurent", nationality: "FR" },
        { ordinal: 1, name: "Camille Laurent", nationality: "FR" },
      ],
    },

    // --- WORKSPACE: DRAFTS (Days 7 & 10) ---
    {
      id: showcaseUuid("op-117"),
      ref: "FP-2026-117",
      partnerRef: "BK-PRT1-117",
      product: defaultProduct,
      dateOffset: 7,
      time: "09:00",
      status: "DRAFT",
      completion: "NOT_READY",
      readiness: "PENDING",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Noah & Emma Van Dijk",
      leadPhone: "+31 20 555 1234",
      leadEmail: "noah.vandijk@amsterdam-travel.nl",
      hotel: "Marriott Mena House, Cairo",
      room: "312",
      pickupTime: "08:15",
      guestLang: "en",
      price: "330.00",
      notes: "Draft booking being assembled by partner agency.",
      passengers: [
        { ordinal: 0, name: "Noah Van Dijk", nationality: "NL" },
        { ordinal: 1, name: "Emma Van Dijk", nationality: "NL" },
      ],
    },
    {
      id: showcaseUuid("op-118"),
      ref: "FP-2026-118",
      partnerRef: "BK-PRT1-118",
      product: luxuryProduct,
      dateOffset: 10,
      time: "11:00",
      status: "DRAFT",
      completion: "NOT_READY",
      readiness: "PENDING",
      adults: 2,
      children: 0,
      infants: 0,
      leadName: "Frederik & Astrid Jensen",
      leadPhone: "+45 33 12 34 56",
      leadEmail: "frederik.jensen@kobenhavn-tours.dk",
      hotel: "Four Seasons Hotel Cairo at The First Residence",
      room: "714",
      pickupTime: "10:15",
      guestLang: "en",
      price: "380.00",
      notes: "Future draft reservation for upcoming travel package.",
      passengers: [
        { ordinal: 0, name: "Frederik Jensen", nationality: "DK" },
        { ordinal: 1, name: "Astrid Jensen", nationality: "DK" },
      ],
    },
  ];

  for (const b of opBookingsData) {
    const sStartsAt = dateTime(b.dateOffset, b.time);
    const sEndsAt = new Date(sStartsAt.getTime() + 180 * 60000);
    const snapshot = buildSnapshotDetails({
      product: b.product,
      adultCount: b.adults,
      basePrice: (Number(b.price) / b.adults).toFixed(2),
      totalUsd: b.price,
      serviceStartsAt: sStartsAt,
    });

    await database.booking.create({
      data: {
        id: b.id,
        officialReference: b.ref,
        partnerReference: b.partnerRef,
        partnerCompanyId,
        productId: b.product.id,
        approvalStatus: b.status,
        completionStatus: b.completion,
        readinessStatus: b.readiness,
        serviceDate: day(b.dateOffset),
        departureLocalTime: b.time,
        serviceStartsAt: sStartsAt,
        serviceEndsAt: sEndsAt,
        adultCount: b.adults,
        childCount: b.children,
        infantCount: b.infants,
        requestedCapacityUnits: b.adults + b.children,
        leadGuestName: b.leadName,
        leadGuestPhone: b.leadPhone,
        leadGuestEmail: b.leadEmail,
        pickupHotelName: b.hotel,
        roomNumber: b.room,
        pickupLocalTime: b.pickupTime,
        pickupPartnerNote: b.pickupNote ?? null,
        guestLanguageCode: b.guestLang,
        notes: b.notes ?? null,
        customerCurrencyCode: "USD",
        settlementCurrencyCode: "USD",
        declaredPartnerCollectionAmount: b.price,
        passengers: b.passengers.map((p) => ({
          ordinal: p.ordinal,
          name: p.name,
          nationality: p.nationality,
          birthDate: null,
          identityNumber: null,
          identityExpiry: null,
          ageYears: p.ageYears ?? null,
        })),
        createdByUserId: partnerUser.id,
        updatedByUserId: b.status === "CONFIRMED" ? admin.id : partnerUser.id,
        submittedAt: b.status !== "DRAFT" ? day(b.dateOffset - 2) : null,
        confirmedAt: b.status === "CONFIRMED" ? day(b.dateOffset - 1) : null,
        ...(b.status === "CONFIRMED"
          ? {
              commercialSnapshot: {
                create: {
                  baseUsdAmount: b.price,
                  addonUsdAmount: "0.00",
                  discountUsdAmount: "0.00",
                  finalUsdAmount: b.price,
                  settlementCurrencyCode: "USD",
                  settlementAmount: b.price,
                  unitsPerUsd: "1.00000000",
                  confirmedByUserId: admin.id,
                  confirmedAt: day(b.dateOffset - 1),
                  details: snapshot,
                },
              },
            }
          : {}),
        capacityReservation: {
          create: {
            productId: b.product.id,
            serviceDate: day(b.dateOffset),
            departureLocalTime: b.time,
            capacityMode: "UNLIMITED",
            units: b.adults + b.children,
            status: b.status === "CONFIRMED" ? "CONFIRMED" : "HELD",
          },
        },
        lifecycleEvents: {
          create: [
            { fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partnerUser.id, createdAt: day(b.dateOffset - 2) },
            ...(b.status === "CONFIRMED"
              ? [{ fromStatus: "SUBMITTED" as const, toStatus: "CONFIRMED" as const, actorId: admin.id, createdAt: day(b.dateOffset - 1) }]
              : []),
          ],
        },
      },
    });
  }

  // =========================================================================
  // SHOWCASE BUSINESS MESSAGES & UNREAD BADGES
  // =========================================================================
  console.log("Seeding interactive business messages and unread badges...");
  await database.businessMessage.createMany({
    data: [
      {
        id: showcaseUuid("msg-b1-1"),
        bookingId: b1Id,
        visibility: "SHARED",
        createdByUserId: partnerUser.id,
        body: "Hello Support, we uploaded the medical report for Dr. Wright. Please review the cancellation fee waiver request as soon as possible.",
        createdAt: day(-2),
      },
      {
        id: showcaseUuid("msg-b1-2"),
        bookingId: b1Id,
        visibility: "SHARED",
        createdByUserId: admin.id,
        body: "Thank you. Our medical review coordinator is reviewing the clinic certificate. We will update the exception decision shortly.",
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("msg-b2-1"),
        bookingId: b2Id,
        visibility: "SHARED",
        createdByUserId: partnerUser.id,
        body: "We updated the pickup location to The Nile Ritz-Carlton and modified the tour time slot to 09:30 AM as requested by the client.",
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("msg-b2-2"),
        bookingId: b2Id,
        visibility: "SHARED",
        createdByUserId: admin.id,
        body: "Please confirm if child safety booster seats are needed for the transfer from the Ritz-Carlton.",
        createdAt: day(0),
      },
      {
        id: showcaseUuid("msg-b4-1"),
        bookingId: b4Id,
        visibility: "SHARED",
        createdByUserId: admin.id,
        body: "The passport photo uploaded for traveler #2 is blurry. Please upload a clear photo page so we can issue the security permits.",
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("msg-b5-1"),
        bookingId: b5Id,
        visibility: "SHARED",
        createdByUserId: partnerUser.id,
        body: "VIP guests confirmed. Chauffeur contact and hotel room verified. Thank you!",
        createdAt: day(-2),
      },
      {
        id: showcaseUuid("msg-b5-2"),
        bookingId: b5Id,
        visibility: "SHARED",
        createdByUserId: admin.id,
        body: "Everything is prepared on our side. Chauffeur Mahmoud is briefed and permits are active.",
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("msg-b8-1"),
        bookingId: b8Id,
        visibility: "SHARED",
        createdByUserId: partnerUser.id,
        body: "We have submitted a dispute regarding the $50 partial cancellation fee calculation on traveler #2.",
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("msg-b8-2"),
        bookingId: b8Id,
        visibility: "SHARED",
        createdByUserId: admin.id,
        body: "The dispute case has been received by our operations team and is under active review.",
        createdAt: day(0),
      },
      {
        id: showcaseUuid("msg-b16-1"),
        bookingId: b16Id,
        visibility: "SHARED",
        createdByUserId: partnerUser.id,
        body: "This is a high-profile VIP delegation staying in the Presidential Suite. Kindly assign your top Egyptologist guide.",
        createdAt: day(-1),
      },
    ],
  });

  // =========================================================================
  // SHOWCASE DISPUTES: 4 Cases (OPEN, UNDER_REVIEW, WAITING_FOR_PARTNER, RESOLVED)
  // =========================================================================
  console.log("Seeding showcase disputes...");
  const dispute1Id = showcaseUuid("DISPUTE_1");
  const dispute2Id = showcaseUuid("DISPUTE_2");
  const dispute3Id = showcaseUuid("DISPUTE_3");
  const dispute4Id = showcaseUuid("DISPUTE_4");

  await database.dispute.create({
    data: {
      id: dispute1Id,
      partnerCompanyId,
      targetType: "BOOKING",
      targetId: b8Id,
      bookingId: b8Id,
      subject: "Contested Partial Cancellation Fee Calculation",
      reason: "Guest cancelled traveler #2 due to emergency medical conditions documented in clinic certificate; requesting $50 cancellation fee waiver per Partner agreement.",
      status: "OPEN",
      openedByUserId: partnerUser.id,
      createdAt: day(-1),
      events: {
        create: [
          {
            action: "DISPUTE_OPENED",
            toStatus: "OPEN",
            note: "Partner opened fee dispute with medical document attachment.",
            actorId: partnerUser.id,
          },
        ],
      },
    },
  });

  await database.dispute.create({
    data: {
      id: dispute2Id,
      partnerCompanyId,
      targetType: "BOOKING",
      targetId: b1Id,
      bookingId: b1Id,
      subject: "Medical Cancellation Penalty Waiver Request",
      reason: "Lead guest Dr. Wright underwent emergency surgical procedure. Hospital admission documentation provided. Partner requests full refund of penalty fee.",
      status: "UNDER_REVIEW",
      openedByUserId: partnerUser.id,
      createdAt: day(-3),
      events: {
        create: [
          {
            action: "DISPUTE_OPENED",
            toStatus: "OPEN",
            note: "Partner submitted medical evidence for full cancellation refund.",
            actorId: partnerUser.id,
            createdAt: day(-3),
          },
          {
            action: "DISPUTE_STATUS_CHANGED",
            fromStatus: "OPEN",
            toStatus: "UNDER_REVIEW",
            note: "Case escalated to Senior Operations Manager for clinic certificate verification.",
            actorId: admin.id,
            createdAt: day(-2),
          },
        ],
      },
    },
  });

  await database.dispute.create({
    data: {
      id: dispute3Id,
      partnerCompanyId,
      targetType: "BOOKING",
      targetId: b4Id,
      bookingId: b4Id,
      subject: "Certified Passport Translation Required",
      reason: "Platform requested notarized identity translation for foreign passenger with non-Latin script passport.",
      status: "WAITING_FOR_PARTNER",
      openedByUserId: partnerUser.id,
      createdAt: day(-2),
      events: {
        create: [
          {
            action: "DISPUTE_OPENED",
            toStatus: "OPEN",
            note: "Clarification requested regarding travel permit processing requirements.",
            actorId: partnerUser.id,
            createdAt: day(-2),
          },
          {
            action: "DISPUTE_STATUS_CHANGED",
            fromStatus: "OPEN",
            toStatus: "WAITING_FOR_PARTNER",
            note: "Please provide official sworn translation before security permits expire.",
            actorId: admin.id,
            createdAt: day(-1),
          },
        ],
      },
    },
  });

  await database.dispute.create({
    data: {
      id: dispute4Id,
      partnerCompanyId,
      targetType: "BOOKING",
      targetId: b12Id,
      bookingId: b12Id,
      subject: "Private Docking Fee Ledger Credit Correction",
      reason: "Initial tour settlement ledger contained duplicate billing entry for Luxor private dock mooring.",
      status: "RESOLVED",
      openedByUserId: partnerUser.id,
      createdAt: day(-5),
      events: {
        create: [
          {
            action: "DISPUTE_OPENED",
            toStatus: "OPEN",
            note: "Discrepancy reported by partner accounting.",
            actorId: partnerUser.id,
            createdAt: day(-5),
          },
          {
            action: "DISPUTE_RESOLVED",
            fromStatus: "OPEN",
            toStatus: "RESOLVED",
            note: "Ledger corrected by platform finance manager. $45 credit posting verified.",
            actorId: admin.id,
            createdAt: day(-4),
          },
        ],
      },
    },
  });

  // =========================================================================
  // PARTNER WALLET SETUP (/partner/wallet)
  // Total: $20,500.00 | Reserved: $2,000.00 | Available: $18,500.00 | Pending: $5,000.00
  // =========================================================================
  console.log("Seeding Partner Wallet (Top-ups, Payouts, Balances, Destinations)...");

  // Import fixture history on one connection; rebuild summaries before commit.
  await withShowcaseFinanceFixture(async tx => {
    // Wallet Payment Method
    const methodId = showcaseUuid("wallet-method-bank");
    const methodRevisionId = showcaseUuid("wallet-method-bank-rev-1");
    await tx.walletPaymentMethod.upsert({
      where: { id: methodId },
      update: {},
      create: {
        id: methodId,
        name: "International Wire Transfer (SWIFT / ACH)",
        kind: "BANK_TRANSFER",
        status: "PUBLISHED",
        sortOrder: 1,
        draft: {},
        revisions: {
          create: {
            id: methodRevisionId,
            version: 1,
            name: "International Wire Transfer (SWIFT / ACH)",
            kind: "BANK_TRANSFER",
            currencies: ["USD", "EUR", "GBP", "EGP"],
            details: {
              bankName: "National Bank of Egypt (NBE)",
              swiftBic: "NBEGEGCX",
              beneficiary: "Fourth Piramida Tourism LLC",
              accountNumber: "1098472910023",
              instructions: "Reference your Partner ID in the transfer memo for automatic matching.",
            },
            actorId: admin.id,
          },
        },
      },
    });

    // Wallet Destination
    const destId = showcaseUuid("wallet-dest-hsbc");
    const destRevisionId = showcaseUuid("wallet-dest-hsbc-rev-1");
    await tx.walletDestination.upsert({
      where: { id: destId },
      update: {},
      create: {
        id: destId,
        partnerCompanyId,
        label: "HSBC Bank Egypt (Corporate USD)",
        isActive: true,
        version: 1,
        revisions: {
          create: {
            id: destRevisionId,
            version: 1,
            maskedLabel: "HSBC Bank Egypt (•••• 5678)",
            currencies: ["USD"],
            encryptedDetails: sealData(JSON.stringify({ accountName: partnerUser.partnerCompany?.legalName ?? "Fictional showcase company", accountNumber: "EG540001000200000012345678", bankName: "HSBC Bank Egypt", instructions: "Branch: Zamalek; SWIFT: HSBCEGCX. Fictional showcase data." }), `wallet-destination:${partnerCompanyId}:${destRevisionId}`),
            status: "VERIFIED",
            verifiedById: admin.id,
            verifiedAt: day(-15),
            verificationNote: "Corporate bank statement verified by Finance Manager.",
          },
        },
      },
    });

    // Receipt for Top-Up 1 ($25,000 USD)
    const topUp1ReceiptKey = `${showcaseUuid("case-topup-1-receipt")}.blob`;
    const topUp1Pdf = demoPdf("Official SWIFT Wire Credit Confirmation - $25,000.00 USD");
    try {
      const rStorage = createFinanceReceiptStorage();
      await rStorage.put(topUp1ReceiptKey, topUp1Pdf);
    } catch {}

    const topUp1ReceiptId = showcaseUuid("topup-1-receipt-id");
    await tx.financeReceipt.create({
      data: {
        id: topUp1ReceiptId,
        partnerCompanyId,
        purpose: "WALLET_TOP_UP",
        collector: null,
        originalFileName: "SWIFT-Credit-Advise-25000-USD.pdf",
        mimeType: "application/pdf",
        byteSize: topUp1Pdf.length,
        storageKey: topUp1ReceiptKey,
        uploadedByUserId: partnerUser.id,
        claimedAt: day(-14),
      },
    });

    // Financial Operation for Top-Up 1 ($25,000 Credited)
    const opTopUp1Id = showcaseUuid("op-topup-1");
    await tx.financialOperation.create({
      data: {
        id: opTopUp1Id,
        partnerCompanyId,
        action: "TOP_UP_APPROVED",
        requestId: showcaseUuid("topup-1-req"),
        requestHash: "hash-topup-1",
        businessKey: "TOPUP:25000:USD:HSBC-WIRE-8891",
        actorId: admin.id,
        sourceType: "WALLET_TOP_UP",
        sourceId: showcaseUuid("topup-request-1"),
        reason: "Wire transfer verified and credited to partner wallet.",
        details: {
          gross: "25000.00",
          fee: "0.00",
          net: "25000.00",
          creditUsd: "25000.00",
          currency: "USD",
        },
        postings: {
          create: [
            {
              account: "WALLET",
              currencyCode: "USD",
              signedAmount: "25000.00",
            },
            {
              account: "OFFLINE_CLEARING",
              currencyCode: "USD",
              signedAmount: "-25000.00",
            },
          ],
        },
      },
    });

    await tx.walletTopUpRequest.create({
      data: {
        id: showcaseUuid("topup-request-1"),
        partnerCompanyId,
        requestId: showcaseUuid("topup-1-req"),
        requestHash: "hash-topup-1",
        methodRevisionId,
        receiptId: topUp1ReceiptId,
        amount: "25000.00",
        currencyCode: "USD",
        reference: "SWIFT-2026-NBE-991204",
        referenceKey: "SWIFT-2026-NBE-991204",
        paymentDate: day(-14),
        status: "APPROVED",
        creditedUsd: "25000.00",
        decisionOperationId: opTopUp1Id,
        review: {
          gross: "25000.00",
          fee: "0.00",
          net: "25000.00",
          creditUsd: "25000.00",
          currency: "USD",
          actorId: admin.id,
          reason: "Wire transfer verified and credited to partner wallet.",
        },
        submittedById: partnerUser.id,
        createdAt: day(-14),
      },
    });

    // Receipt for Top-Up 2 ($5,000 USD Pending)
    const topUp2ReceiptKey = `${showcaseUuid("case-topup-2-receipt")}.blob`;
    const topUp2Pdf = demoPdf("Pending Wire Deposit Slip - $5,000.00 USD");
    try {
      const rStorage = createFinanceReceiptStorage();
      await rStorage.put(topUp2ReceiptKey, topUp2Pdf);
    } catch {}

    const topUp2ReceiptId = showcaseUuid("topup-2-receipt-id");
    await tx.financeReceipt.create({
      data: {
        id: topUp2ReceiptId,
        partnerCompanyId,
        purpose: "WALLET_TOP_UP",
        collector: null,
        originalFileName: "HSBC-Deposit-Slip-5000-USD.pdf",
        mimeType: "application/pdf",
        byteSize: topUp2Pdf.length,
        storageKey: topUp2ReceiptKey,
        uploadedByUserId: partnerUser.id,
        claimedAt: day(-1),
      },
    });

    await tx.walletTopUpRequest.create({
      data: {
        id: showcaseUuid("topup-request-2"),
        partnerCompanyId,
        requestId: showcaseUuid("topup-2-req"),
        requestHash: "hash-topup-2",
        methodRevisionId,
        receiptId: topUp2ReceiptId,
        amount: "5000.00",
        currencyCode: "USD",
        reference: "SWIFT-2026-HSBC-449102",
        referenceKey: "SWIFT-2026-HSBC-449102",
        paymentDate: day(-1),
        status: "PENDING_REVIEW",
        submittedById: partnerUser.id,
        createdAt: day(-1),
      },
    });

    // Financial Operation for Payout 1 ($4,500 Paid)
    const opPayout1Id = showcaseUuid("op-payout-1");
    await tx.financialOperation.create({
      data: {
        id: opPayout1Id,
        partnerCompanyId,
        action: "PAYOUT_PAID",
        requestId: showcaseUuid("payout-1-req"),
        requestHash: "hash-payout-1",
        businessKey: "PAYOUT:4500:USD:HSBC-WIRE-0112",
        actorId: admin.id,
        sourceType: "WALLET_PAYOUT",
        sourceId: showcaseUuid("payout-request-1"),
        reason: "Bank payout wire transfer executed.",
        details: {
          paidAmount: "4500.00",
          fee: "0.00",
          currency: "USD",
        },
        postings: {
          create: [
            {
              account: "WALLET",
              currencyCode: "USD",
              signedAmount: "-4500.00",
            },
            {
              account: "OFFLINE_CLEARING",
              currencyCode: "USD",
              signedAmount: "4500.00",
            },
          ],
        },
      },
    });

    const payout1ReceiptKey = `${showcaseUuid("case-payout-1-receipt")}.blob`;
    const payout1Pdf = demoPdf("Official Bank Wire Confirmation - Payout Execution");
    try {
      const rStorage = createFinanceReceiptStorage();
      await rStorage.put(payout1ReceiptKey, payout1Pdf);
    } catch {}

    const payout1ReceiptId = showcaseUuid("payout-1-receipt-id");
    await tx.financeReceipt.create({
      data: {
        id: payout1ReceiptId,
        partnerCompanyId,
        purpose: "WALLET_PAYOUT",
        collector: null,
        originalFileName: "HSBC-Outward-Wire-Confirmation.pdf",
        mimeType: "application/pdf",
        byteSize: payout1Pdf.length,
        storageKey: payout1ReceiptKey,
        uploadedByUserId: admin.id,
        claimedAt: day(-8),
      },
    });

    await tx.walletPayoutRequest.create({
      data: {
        id: showcaseUuid("payout-request-1"),
        partnerCompanyId,
        requestId: showcaseUuid("payout-1-req"),
        requestHash: "hash-payout-1",
        fundingSource: "WALLET",
        sourceAmount: "4500.00",
        sourceCurrency: "USD",
        payoutAmount: "4500.00",
        payoutCurrency: "USD",
        feeAmount: "0.00",
        destinationRevisionId: destRevisionId,
        terms: { note: "Direct bank payout to HSBC Zamalek account" },
        status: "PAID",
        submittedById: partnerUser.id,
        createdAt: day(-8),
      },
    });

    await tx.walletPaymentAttempt.create({
      data: {
        id: showcaseUuid("payout-1-attempt"),
        payoutRequestId: showcaseUuid("payout-request-1"),
        operationId: opPayout1Id,
        receiptId: payout1ReceiptId,
        status: "PAID",
        paidAmount: "4500.00",
        paidCurrency: "USD",
        externalReference: "HSBC-OUT-991203",
        occurredAt: day(-8),
        ownerId: admin.id,
      },
    });

    // Payout 2 ($2,000 USD Active Reservation)
    await tx.walletReservation.create({
      data: {
        id: showcaseUuid("wallet-res-payout-2"),
        partnerCompanyId,
        sourceType: "PAYOUT",
        sourceId: showcaseUuid("payout-request-2"),
        amount: "2000.00",
        status: "ACTIVE",
      },
    });

    await tx.walletPayoutRequest.create({
      data: {
        id: showcaseUuid("payout-request-2"),
        partnerCompanyId,
        requestId: showcaseUuid("payout-2-req"),
        requestHash: "hash-payout-2",
        fundingSource: "WALLET",
        sourceAmount: "2000.00",
        sourceCurrency: "USD",
        payoutAmount: "2000.00",
        payoutCurrency: "USD",
        feeAmount: "0.00",
        destinationRevisionId: destRevisionId,
        terms: { note: "Quarterly commission dividend withdrawal" },
        status: "PENDING_REVIEW",
        submittedById: partnerUser.id,
        createdAt: day(-1),
      },
    });

    // =========================================================================
    // PARTNER STATEMENTS & LEDGER ENTRIES (/partner/statements)
    // Closed (August), Resolved (September), Awaiting Review (Early Oct), Prepared (Late Oct)
    // =========================================================================
    console.log("Seeding Partner Statements and Ledger Entries...");

    const led1 = await tx.ledgerEntry.create({
      data: {
        id: showcaseUuid("ledger-1"),
        partnerCompanyId,
        currencyCode: "USD",
        signedAmount: "4850.00",
        type: "BOOKING_B2B_CHARGE",
        origin: "SYSTEM",
        sourceEntityType: "BOOKING",
        sourceEntityId: showcaseUuid("op-101"),
        memo: "Commission settlement for completed tour FP-2026-101",
        postedAt: day(-55),
        idempotencyKey: showcaseUuid("ledger-1-key"),
        createdByUserId: admin.id,
      },
    });

    const led2 = await tx.ledgerEntry.create({
      data: {
        id: showcaseUuid("ledger-2"),
        partnerCompanyId,
        currencyCode: "USD",
        signedAmount: "6470.00",
        type: "BOOKING_B2B_CHARGE",
        origin: "SYSTEM",
        sourceEntityType: "BOOKING",
        sourceEntityId: showcaseUuid("op-102"),
        memo: "Commission settlement for completed tour FP-2026-102",
        postedAt: day(-25),
        idempotencyKey: showcaseUuid("ledger-2-key"),
        createdByUserId: admin.id,
      },
    });

    const led3 = await tx.ledgerEntry.create({
      data: {
        id: showcaseUuid("ledger-3"),
        partnerCompanyId,
        currencyCode: "USD",
        signedAmount: "5420.00",
        type: "BOOKING_B2B_CHARGE",
        origin: "SYSTEM",
        sourceEntityType: "BOOKING",
        sourceEntityId: showcaseUuid("op-103"),
        memo: "Commission settlement for completed tour FP-2026-103",
        postedAt: day(-7),
        idempotencyKey: showcaseUuid("ledger-3-key"),
        createdByUserId: admin.id,
      },
    });

    // Statement 1: August (CLOSED)
    const stmt1Id = showcaseUuid("stmt-1");
    await tx.partnerStatement.create({
      data: {
        id: stmt1Id,
        partnerCompanyId,
        currencyCode: "USD",
        periodStart: day(-60),
        periodEnd: day(-30),
        openingBalance: "0.00",
        closingBalance: "4850.00",
        status: "CLOSED",
        preparedAt: day(-29),
        issuedAt: day(-28),
        acceptedAt: day(-27),
        closedAt: day(-26),
        preparedByUserId: admin.id,
        lines: {
          create: [
            {
              ledgerEntryId: led1.id,
              signedAmount: "4850.00",
              type: "BOOKING_B2B_CHARGE",
              postedAt: day(-55),
              memo: "Commission settlement for completed tour FP-2026-101",
            },
          ],
        },
        events: {
          create: [
            { action: "STATEMENT_PREPARED", actorId: admin.id, createdAt: day(-29) },
            { action: "STATEMENT_ISSUED", actorId: admin.id, createdAt: day(-28) },
            { action: "STATEMENT_ACCEPTED", actorId: partnerUser.id, createdAt: day(-27) },
            { action: "STATEMENT_CLOSED", actorId: admin.id, createdAt: day(-26) },
          ],
        },
      },
    });

    // Statement 2: September (RESOLVED)
    const stmt2Id = showcaseUuid("stmt-2");
    await tx.partnerStatement.create({
      data: {
        id: stmt2Id,
        partnerCompanyId,
        currencyCode: "USD",
        periodStart: day(-30),
        periodEnd: day(-15),
        openingBalance: "4850.00",
        closingBalance: "11320.00",
        status: "RESOLVED",
        preparedAt: day(-14),
        issuedAt: day(-13),
        acceptedAt: day(-12),
        preparedByUserId: admin.id,
        lines: {
          create: [
            {
              ledgerEntryId: led2.id,
              signedAmount: "6470.00",
              type: "BOOKING_B2B_CHARGE",
              postedAt: day(-25),
              memo: "Commission settlement for completed tour FP-2026-102",
            },
          ],
        },
        events: {
          create: [
            { action: "STATEMENT_PREPARED", actorId: admin.id, createdAt: day(-14) },
            { action: "STATEMENT_ISSUED", actorId: admin.id, createdAt: day(-13) },
            { action: "STATEMENT_DISPUTED", actorId: partnerUser.id, note: "Luxor docking fee discrepancy noted.", createdAt: day(-12) },
            { action: "STATEMENT_RESOLVED", actorId: admin.id, note: "Dispute resolved with $45 credit posting.", createdAt: day(-11) },
          ],
        },
      },
    });

    // Statement 3: October Early (AWAITING_PARTNER_REVIEW)
    const stmt3Id = showcaseUuid("stmt-3");
    await tx.partnerStatement.create({
      data: {
        id: stmt3Id,
        partnerCompanyId,
        currencyCode: "USD",
        periodStart: day(-15),
        periodEnd: day(-1),
        openingBalance: "11320.00",
        closingBalance: "16740.00",
        status: "AWAITING_PARTNER_REVIEW",
        preparedAt: day(-2),
        issuedAt: day(-1),
        preparedByUserId: admin.id,
        lines: {
          create: [
            {
              ledgerEntryId: led3.id,
              signedAmount: "5420.00",
              type: "BOOKING_B2B_CHARGE",
              postedAt: day(-7),
              memo: "Commission settlement for completed tour FP-2026-103",
            },
          ],
        },
        events: {
          create: [
            { action: "STATEMENT_PREPARED", actorId: admin.id, createdAt: day(-2) },
            { action: "STATEMENT_ISSUED", actorId: admin.id, createdAt: day(-1) },
          ],
        },
      },
    });

    // Statement 4: October Late (PREPARED - visible in Platform Workspace)
    const stmt4Id = showcaseUuid("stmt-4");
    await tx.partnerStatement.create({
      data: {
        id: stmt4Id,
        partnerCompanyId,
        currencyCode: "USD",
        periodStart: day(-1),
        periodEnd: day(15),
        openingBalance: "16740.00",
        closingBalance: "21190.00",
        status: "PREPARED",
        preparedAt: day(0),
        preparedByUserId: admin.id,
        events: {
          create: [
            { action: "STATEMENT_PREPARED", actorId: admin.id, createdAt: day(0) },
          ],
        },
      },
    });

    // 1 Confirmed Partner Money Transfer for /partner/finance
    await tx.partnerMoneyTransfer.create({
      data: {
        id: showcaseUuid("pmt-1"),
        partnerCompanyId,
        kind: "PAYMENT",
        amount: "3000.00",
        currencyCode: "USD",
        methodCode: "DEMO_CASH",
        occurredAt: day(-10),
        reference: "WIRE-TR-2026-001",
        note: "Settlement payment from partner agency",
        recordedByUserId: admin.id,
      },
    });
  });

  // =========================================================================
  // NOTIFICATIONS: Including Unread Messages for Partner 1 Badge Display
  // =========================================================================
  console.log("Seeding showcase notifications with active unread badges...");
  await database.notification.createMany({
    data: [
      // UNREAD MESSAGE 1: FP-2026-SHOW-02 (Elena Rostova)
      {
        id: showcaseUuid("NOTIF_MSG_B2"),
        recipientUserId: partnerUser.id,
        category: "MESSAGE",
        priority: "HIGH",
        title: "New Message: FP-2026-SHOW-02",
        body: "Please confirm if child safety booster seats are needed for the transfer from the Ritz-Carlton.",
        deepLink: `/partner/bookings?messageBookingId=${b2Id}`,
        sourceEntityType: "BUSINESS_MESSAGE",
        sourceEntityId: showcaseUuid("msg-b2-2"),
        bookingId: b2Id,
        readAt: null, // UNREAD! Triggers badge (1) on desk!
        createdAt: day(0),
      },
      // UNREAD MESSAGE 2: FP-2026-SHOW-04 (Marco Silva)
      {
        id: showcaseUuid("NOTIF_MSG_B4"),
        recipientUserId: partnerUser.id,
        category: "MESSAGE",
        priority: "HIGH",
        title: "New Message: FP-2026-SHOW-04",
        body: "The passport photo uploaded for traveler #2 is blurry. Please upload a clear photo page.",
        deepLink: `/partner/bookings?messageBookingId=${b4Id}`,
        sourceEntityType: "BUSINESS_MESSAGE",
        sourceEntityId: showcaseUuid("msg-b4-1"),
        bookingId: b4Id,
        readAt: null, // UNREAD! Triggers badge (1) on desk!
        createdAt: day(-1),
      },
      // Other system notifications
      {
        id: showcaseUuid("NOTIF_1"),
        recipientUserId: admin.id,
        category: "BOOKING_APPROVAL",
        priority: "HIGH",
        title: "Cancellation Decision Required",
        body: "Partner submitted urgent cancellation request for FP-2026-SHOW-01 (Dr. Alexander Wright).",
        deepLink: "/ops/approvals",
        sourceEntityType: "BOOKING",
        sourceEntityId: b1Id,
        bookingId: b1Id,
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("NOTIF_2"),
        recipientUserId: admin.id,
        category: "BOOKING_APPROVAL",
        priority: "NORMAL",
        title: "Booking Amendments Resubmitted",
        body: "Partner updated pickup location and tour time slot for FP-2026-SHOW-02 (Elena Rostova).",
        deepLink: "/ops/approvals",
        sourceEntityType: "BOOKING",
        sourceEntityId: b2Id,
        bookingId: b2Id,
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("NOTIF_3"),
        recipientUserId: partnerUser.id,
        category: "BOOKING_UPDATE",
        priority: "HIGH",
        title: "Changes Requested by Platform",
        body: "Admin requested clearer passport photo copy for FP-2026-SHOW-04 (Marco Silva).",
        deepLink: "/partner/bookings",
        sourceEntityType: "BOOKING",
        sourceEntityId: b4Id,
        bookingId: b4Id,
        createdAt: day(-2),
      },
      {
        id: showcaseUuid("NOTIF_4"),
        recipientUserId: admin.id,
        category: "BOOKING_LOGISTICS",
        priority: "NORMAL",
        title: "Tour Cleared for the tour time slot",
        body: "All travel documents and hotel pickup details confirmed for FP-2026-SHOW-05 (Jean-Luc Picard).",
        deepLink: "/ops/logistics/pickup",
        sourceEntityType: "BOOKING",
        sourceEntityId: b5Id,
        bookingId: b5Id,
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("NOTIF_5"),
        recipientUserId: admin.id,
        category: "DISPUTE",
        priority: "NORMAL",
        title: "New Dispute Filed",
        body: "Partner filed fee dispute on FP-2026-SHOW-08 regarding partial cancellation fee.",
        deepLink: "/ops/disputes",
        sourceEntityType: "DISPUTE",
        sourceEntityId: dispute1Id,
        bookingId: b8Id,
        createdAt: day(-1),
      },
      {
        id: showcaseUuid("NOTIF_6"),
        recipientUserId: partnerUser.id,
        category: "BOOKING_UPDATE",
        priority: "LOW",
        title: "Document Requirement Waiver Granted",
        body: "Border authority waiver accepted for Captain James Sterling (FP-2026-SHOW-13).",
        deepLink: "/partner/bookings",
        sourceEntityType: "BOOKING",
        sourceEntityId: b13Id,
        bookingId: b13Id,
        createdAt: day(-1),
      },
    ],
    skipDuplicates: true,
  });

  await checkFinancialIntegrity();
  console.log("Showcase cases successfully created!");

  // Summary counts
  const totalCount = await database.booking.count({
    where: { partnerCompanyId },
  });
  console.log(`Total Bookings active in database for Partner: ${totalCount}`);

  return {
    success: true,
    totalCount,
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"))) {
  runShowcaseSeed()
    .then((res) => {
      console.log("Showcase seed completed successfully:", res);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Showcase seed failed:", err);
      process.exit(1);
    })
    .finally(() => database.$disconnect());
}
