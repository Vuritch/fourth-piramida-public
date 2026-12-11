import { createHash } from "node:crypto";
import { database } from "../database.js";
import { env } from "../env.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";
import { demoPdf } from "./partner-workspace-seed.js";
import { BookingDraftService, type BookingDraftInput } from "../modules/bookings/booking-draft.service.js";
import { PrismaBookingDraftRepository } from "../modules/bookings/prisma-booking-draft.repository.js";
import { BookingLifecycleService } from "../modules/bookings/booking-lifecycle.service.js";
import { BookingQuoteService } from "../modules/bookings/booking-quote.service.js";
import { BookingAmendmentService } from "../modules/bookings/booking-amendment.service.js";
import { BookingExceptionService } from "../modules/bookings/booking-exception-workflow.service.js";
import { BookingRequirementsService } from "../modules/bookings/booking-requirements.service.js";
import { BookingOperationalCompletionService } from "../modules/bookings/booking-operational-completion.service.js";
import { BookingDocumentService } from "../modules/bookings/booking-document.service.js";
import { createBookingDocumentStorage, createFinanceReceiptStorage, createDisputeAttachmentStorage } from "../modules/bookings/booking-document-storage.js";
import { freezeVoucherContent } from "../modules/bookings/booking-voucher-content.js";
import { BookingPickupAssignmentService } from "../modules/bookings/booking-pickup-assignment.service.js";
import { ProductExtraServiceService, extraServiceInput } from "../modules/catalog/product-extra-services.service.js";
import { ProductOptionService } from "../modules/catalog/product-options.service.js";
import { PrismaProductOptionRepository } from "../modules/catalog/prisma-product-options.repository.js";
import { GuideService } from "../modules/catalog/guide.service.js";
import { localDateTimeToUtc } from "../modules/catalog/product-availability.service.js";
import { BookingCompletionService } from "../modules/finance/booking-completion.service.js";
import { CustomerCollectionService } from "../modules/finance/customer-collection.service.js";
import { FinanceReceiptService } from "../modules/finance/finance-receipt.service.js";
import { PartnerPaymentTermsService } from "../modules/finance/partner-payment-terms.service.js";
import { PartnerStatementService } from "../modules/finance/partner-statement.service.js";
import { DisputeService } from "../modules/finance/dispute.service.js";
import { inspectBookingLifecycle } from "../modules/bookings/booking-lifecycle-integrity.js";
import { inspectBookingReadiness } from "../modules/bookings/booking-readiness-integrity.js";
import { markExtraServiceConsumed } from "../modules/bookings/booking-extra-service-consumption.service.js";
export const LATEST_SEED_VERSION = "fourth-piramida-latest-project:v1";
const id = (key: string) => {
  const h = createHash("sha256").update(`${LATEST_SEED_VERSION}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const catalog = [{
  code: "CULTURE",
  location: "Cairo",
  names: ["Giza Pyramids and Sphinx", "Grand Egyptian Museum", "Saqqara and Memphis", "Old Cairo Heritage", "Citadel and Islamic Cairo", "Dahshur Pyramids", "Cairo Museum and Khan El Khalili", "Alexandria Heritage Day", "Fayoum Cultural Escape", "Cairo Evening Walking Tour"]
}, {
  code: "RED_SEA",
  location: "Hurghada",
  names: ["Giftun Island Snorkeling", "Orange Bay Beach Day", "Dolphin House Boat Trip", "Red Sea Introductory Dive", "Marsa Alam Reef Day", "Sharm Reef Snorkeling", "Ras Mohamed Marine Day", "El Gouna Lagoon Cruise", "Soma Bay Sailing", "Glass Bottom Boat"]
}, {
  code: "DESERT",
  location: "Hurghada",
  names: ["Eastern Desert Quad Safari", "Sunset Jeep Adventure", "Desert Stargazing", "Bedouin Village Experience", "Family Buggy Safari", "Makadi Desert Discovery", "Sharm Desert Safari", "Fayoum Desert Lakes", "Camel Ride at Sunset", "Desert Photography Walk"]
}, {
  code: "NILE",
  location: "Luxor",
  names: ["Luxor East Bank Temples", "Valley of the Kings", "Luxor West Bank Discovery", "Aswan Felucca Sail", "Philae Temple Visit", "Abu Simbel Day", "Nile Dinner Cruise", "Kom Ombo Temple", "Edfu Temple Discovery", "Luxor Sunset Sail"]
}, {
  code: "PRIVATE",
  location: "Cairo",
  names: ["Private Cairo Highlights", "Private Luxor Highlights", "Private Aswan Highlights", "Private Alexandria Highlights", "Private Hurghada City Tour", "Private Sharm City Tour", "Private Giza Family Day", "Private Museum Experience", "Private Nile Celebration", "Private Photography Day"]
}, {
  code: "TRANSFER",
  location: "Hurghada",
  names: ["Hurghada Airport Transfer", "Cairo Airport Transfer", "Luxor Airport Transfer", "Sharm Airport Transfer", "Marsa Alam Airport Transfer", "Hurghada to El Gouna", "Hurghada to Makadi Bay", "Luxor Station Transfer", "Aswan Hotel Transfer", "Cairo to Alexandria Transfer"]
}] as const;
const copy: Record<string, {
  categories: string[];
  description: string;
  pickup: string;
  cancellation: string;
  included: string;
  extra: string;
}> = {
  en: {
    categories: ["Culture and heritage", "Red Sea experiences", "Desert adventures", "Nile and temples", "Private experiences", "Airport and hotel transfers"],
    description: "Fictional local demonstration tour. Review tour time slot availability and your confirmed Partner price before booking.",
    pickup: "Enter your hotel name and room number. Your pickup time is confirmed separately.",
    cancellation: "Free cancellation at least 24 hours before the tour time slot. Later cancellation, including non-attendance: 50%. Accepted rules are frozen at confirmation.",
    included: "Scheduled service and local assistance",
    extra: "Optional extras are charged separately"
  },
  ar: {
    categories: ["الثقافة والتراث", "تجارب البحر الأحمر", "مغامرات الصحراء", "النيل والمعابد", "تجارب خاصة", "انتقالات المطار والفنادق"],
    description: "رحلة تجريبية محلية ببيانات وهمية. راجع موعد المغادرة وسعر الشريك المؤكد قبل الحجز.",
    pickup: "أدخل اسم الفندق ورقم الغرفة. يتم تأكيد وقت الاستلام بشكل منفصل.",
    cancellation: "إلغاء مجاني قبل المغادرة بـ24 ساعة على الأقل. الإلغاء المتأخر: 50٪. عدم الحضور: التكلفة كاملة. تثبت القواعد عند تأكيد الحجز.",
    included: "الخدمة المجدولة والمساعدة المحلية",
    extra: "تُحاسب الخدمات الإضافية بشكل منفصل"
  },
  de: {
    categories: ["Kultur und Geschichte", "Erlebnisse am Roten Meer", "Wüstenabenteuer", "Nil und Tempel", "Private Erlebnisse", "Flughafen- und Hoteltransfers"],
    description: "Fiktive lokale Demonstrationsreise. Prüfen Sie Abfahrt und bestätigten Partnerpreis vor der Buchung.",
    pickup: "Hotelname und Zimmernummer eingeben. Die Abholzeit wird separat bestätigt.",
    cancellation: "Kostenlose Stornierung mindestens 24 Stunden vor Abfahrt. Später: 50 %. Nichterscheinen: voller Preis. Regeln werden bei Bestätigung festgeschrieben.",
    included: "Geplante Leistung und lokale Betreuung",
    extra: "Optionale Extras werden separat berechnet"
  },
  pl: {
    categories: ["Kultura i zabytki", "Atrakcje Morza Czerwonego", "Przygody na pustyni", "Nil i świątynie", "Prywatne wycieczki", "Transfery lotniskowe i hotelowe"],
    description: "Fikcyjna wycieczka demonstracyjna. Przed rezerwacją sprawdź termin i potwierdzoną cenę partnera.",
    pickup: "Wpisz nazwę hotelu i numer pokoju. Godzina odbioru jest potwierdzana osobno.",
    cancellation: "Bezpłatne anulowanie co najmniej 24 godziny przed wyjazdem. Później: 50%. Nieobecność: pełna opłata. Zasady są utrwalane przy potwierdzeniu.",
    included: "Zaplanowana usługa i lokalna pomoc",
    extra: "Opcjonalne dodatki są płatne osobno"
  },
  fr: {
    categories: ["Culture et patrimoine", "Mer Rouge", "Aventures dans le désert", "Nil et temples", "Expériences privées", "Transferts aéroport et hôtel"],
    description: "Excursion fictive de démonstration locale. Vérifiez le départ et le tarif partenaire avant de réserver.",
    pickup: "Indiquez votre hôtel et numéro de chambre. L'heure de prise en charge est confirmée séparément.",
    cancellation: "Annulation gratuite au moins 24 heures avant le départ. Ensuite : 50 %. Absence : tarif complet. Règles figées à la confirmation.",
    included: "Service prévu et assistance locale",
    extra: "Les options sont facturées séparément"
  },
  ru: {
    categories: ["Культура и наследие", "Красное море", "Приключения в пустыне", "Нил и храмы", "Индивидуальные экскурсии", "Трансферы аэропорт и отель"],
    description: "Вымышленная демонстрационная экскурсия. Проверьте время отправления и цену партнёра до бронирования.",
    pickup: "Укажите название отеля и номер комнаты. Время встречи подтверждается отдельно.",
    cancellation: "Бесплатная отмена минимум за 24 часа до отправления. Позже: 50%. Неявка: полная стоимость. Правила фиксируются при подтверждении.",
    included: "Запланированная услуга и местная помощь",
    extra: "Дополнительные услуги оплачиваются отдельно"
  }
};
export async function latestSeedSummary() {
  const [products, bookings, extras, amendments, documents, collections, ledger, statements, disputes, notifications, languages] = await Promise.all([database.product.count(), database.booking.groupBy({
    by: ["approvalStatus", "completionStatus", "exceptionStatus", "readinessStatus"],
    _count: {
      _all: true
    }
  }), database.productOptionChoice.count({
    where: {
      extraPricingUnit: {
        not: null
      }
    }
  }), database.bookingAmendment.groupBy({
    by: ["status"],
    _count: {
      _all: true
    }
  }), database.bookingDocument.count(), database.bookingCustomerCollection.count(), database.ledgerEntry.count(), database.partnerStatement.count(), database.dispute.count(), database.notification.count(), database.guideAssignment.count()]);
  return {
    version: LATEST_SEED_VERSION,
    products,
    bookings,
    bookingCount: bookings.reduce((sum, row) => sum + row._count._all, 0),
    extras,
    amendments,
    documents,
    collections,
    ledger,
    statements,
    disputes,
    notifications,
    scheduledLanguageSlots: languages
  };
}

/** Fresh fictional fixtures only. Never resets a populated schema or rewrites a prior fixture on rerun. */
export async function seedLatestProject(bookingsPerPartner = 96) {
  assertSampleSeedAllowed();
  if (env.DOCUMENT_S3_BUCKET) throw new Error("Latest project fixtures require local document storage.");
  if (env.SMTP_HOST || env.SMTP_FROM) throw new Error("Disable SMTP in the seed process so fictional notifications never queue email.");
  if (!Number.isInteger(bookingsPerPartner) || bookingsPerPartner < 24 || bookingsPerPartner > 200) throw new Error("Choose 24 to 200 Bookings per active Partner.");
  const markerId = id("completed");
  if (await database.administrativeAuditEvent.findUnique({
    where: {
      id: markerId
    }
  })) return latestSeedSummary();
  if ((await database.booking.count()) || (await database.product.count()) || (await database.ledgerEntry.count())) throw new Error("Latest seed requires a fresh migrated schema. An incomplete run must be retried in a new schema; existing business rows are never overwritten.");
  const admin = await database.user.findFirst({
    where: {
      role: "PLATFORM_ADMIN"
    },
    orderBy: {
      createdAt: "asc"
    }
  });
  const partners = await database.user.findMany({
    where: {
      role: "PARTNER_ADMIN",
      partnerCompany: {
        status: "ACTIVE"
      }
    },
    distinct: ["partnerCompanyId"],
    orderBy: {
      createdAt: "asc"
    }
  });
  if (!admin || !partners.length) throw new Error("Preserve or bootstrap a Platform Admin and at least one active Partner account first.");
  const locales = await database.platformLanguage.findMany();
  for (const locale of locales.filter(x => x.isEnabled || x.isSource)) if (!copy[locale.code]) throw new Error(`Author business-content translations for ${locale.code} before running the latest seed.`);
  const anchor = new Date(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date()) + "T00:00:00Z");
  const date = (offset: number) => new Date(anchor.getTime() + offset * 86400000),
    day = (offset: number) => date(offset).toISOString().slice(0, 10);
  const drafts = new BookingDraftService(new PrismaBookingDraftRepository()),
    lifecycle = new BookingLifecycleService(),
    quotes = new BookingQuoteService(),
    amendments = new BookingAmendmentService(),
    requirements = new BookingRequirementsService(),
    exceptions = new BookingExceptionService();
  const extrasService = new ProductExtraServiceService(),
    guides = new GuideService(),
    documents = new BookingDocumentService(createBookingDocumentStorage()),
    collections = new CustomerCollectionService(),
    receipts = new FinanceReceiptService(createFinanceReceiptStorage()),
    finance = new BookingCompletionService(),
    statements = new PartnerStatementService();
  await database.settlementCurrency.upsert({
    where: {
      code: "USD"
    },
    update: {
      isEnabled: true
    },
    create: {
      code: "USD",
      displayName: "US Dollar",
      isEnabled: true
    }
  });
  for (const [currency, name, rate] of [["EUR", "Euro", "0.92"], ["GBP", "Pound Sterling", "0.78"], ["EGP", "Egyptian Pound", "50.00"], ["PLN", "Polish Zloty", "4.00"]]) {
    await database.settlementCurrency.upsert({
      where: {
        code: currency!
      },
      update: {
        isEnabled: true
      },
      create: {
        code: currency!,
        displayName: name!,
        isEnabled: true
      }
    });
    await database.commercialFxRate.create({
      data: {
        currencyCode: currency!,
        unitsPerUsd: rate!,
        referenceRate: rate!,
        referenceSource: "FICTIONAL DEMO RATE - NOT A LIVE MARKET QUOTE",
        effectiveFrom: date(-90),
        createdByUserId: admin.id
      }
    });
  }
  await database.paymentMethod.create({
    data: {
      code: "DEMO_CASH",
      name: "Fictional cash receipt",
      forCustomerCollection: true,
      forPartnerPayment: true,
      forPartnerPayout: true,
      requiresReference: true,
      createdByUserId: admin.id
    }
  });
  const products: {
    id: string;
    index: number;
    required: boolean;
    timed: boolean;
    guided: boolean;
    extras: string[];
  }[] = [];
  for (const [categoryIndex, category] of catalog.entries()) {
    const categoryId = id(`category:${category.code}`);
    await database.productCategory.create({
      data: {
        id: categoryId,
        code: `DEMO_${category.code}`,
        name: copy["en"]!.categories[categoryIndex]!,
        translations: {
          create: locales.filter(x => copy[x.code]).map(locale => ({
            locale: locale.code,
            name: copy[locale.code]!.categories[categoryIndex]!
          }))
        }
      }
    });
    for (const [variant, name] of category.names.entries()) {
      const index = categoryIndex * 10 + variant,
        productId = id(`product:${index}`),
        published = index < 52,
        timed = categoryIndex !== 5,
        guided = published && index % 4 === 0,
        required = index % 3 === 0;
      const bookingUnit = "PER_PERSON" as const;
      await database.product.create({
        data: {
          id: productId,
          code: `DEMO_${category.code}_${String(variant + 1).padStart(2, "0")}`,
          name,
          categoryId,
          serviceLocation: category.location,
          status: published ? "PUBLISHED" : index < 56 ? "DRAFT" : "ARCHIVED",
          publishedAt: published ? new Date() : null,
          archivedAt: index >= 56 ? new Date() : null,
          bookingUnit,
          durationMinutes: categoryIndex === 5 ? 90 : categoryIndex === 3 ? 240 : 180,
          guideLanguageMode: guided ? "REQUIRED" : "NONE",
          guestLanguageCodes: ["en", "ar", "de", "pl"],
          passengerNameMode: "OPTIONAL",
          nationalityMode: "OPTIONAL",
          birthDateMode: "OPTIONAL",
          identityNumberMode: "OPTIONAL",
          identityExpiryMode: "OPTIONAL",
          availabilityPolicy: {
            create: {
              serviceMode: timed ? "SCHEDULED" : "DATE_ONLY",
              timeZone: "Africa/Cairo",
              localStartTime: "09:00",
              capacityMode: "UNLIMITED",
              defaultCapacity: null,
              minLeadMinutes: 60,
              maxAdvanceDays: 180
            }
          },
          operatingSeasons: {
            create: {
              startDate: date(-90),
              endDate: date(180),
              weekdays: [0, 1, 2, 3, 4, 5, 6]
            }
          },
          ...(timed ? {
            departureRules: {
              create: ["09:00", "14:00"].map(localTime => ({
                startDate: date(-90),
                endDate: date(180),
                weekdays: [0, 1, 2, 3, 4, 5, 6],
                localTime
              }))
            }
          } : {}),
          ageBands: {
            create: [{
              code: "ADULT",
              minAgeYears: 12,
              maxAgeYears: null
            }, {
              code: "CHILD",
              minAgeYears: 2,
              maxAgeYears: 11
            }, {
              code: "INFANT",
              minAgeYears: 0,
              maxAgeYears: 1
            }]
          },
          basePrices: {
            create: [{
              chargeUnit: "ADULT" as const,
              amount: String(35 + index * 2)
            }, {
              chargeUnit: "CHILD" as const,
              amount: String(20 + index)
            }, {
              chargeUnit: "INFANT" as const,
              amount: "0.00"
            }].map(price => ({
              ...price,
              effectiveFrom: date(-90),
              createdByUserId: admin.id
            }))
          },
          documentRequirements: {
            create: {
              code: "DEMO_VOUCHER",
              title: required ? "Travel confirmation PDF" : "Optional travel confirmation PDF",
              scope: "BOOKING",
              isRequired: required,
              allowedMimeTypes: ["application/pdf", "image/png", "image/jpeg"],
              maxSizeBytes: 5 * 1024 * 1024
            }
          },
          exceptionRules: {
            create: [{
              kind: "CANCELLATION",
              minimumHoursBeforeService: 24,
              chargeKind: "NONE",
              chargeValue: "0"
            }, {
              kind: "CANCELLATION",
              minimumHoursBeforeService: 0,
              chargeKind: "PERCENTAGE",
              chargeValue: "50"
            }]
          },
          translations: {
            create: locales.filter(x => copy[x.code]).map(locale => {
              const c = copy[locale.code]!;
              return {
                locale: locale.code,
                name: locale.code === "en" ? name : `${c.categories[categoryIndex]} · ${category.location} · ${variant + 1}`,
                shortDescription: c.description,
                highlights: [c.categories[categoryIndex]!, category.location],
                included: [c.included],
                notIncluded: [c.extra],
                pickupInformation: c.pickup,
                cancellationCopy: c.cancellation
              };
            })
          }
        }
      });
      const extraIds: string[] = [];
      if (published) for (const [sortOrder, label, pricingUnit, amount] of [[0, "Private pickup upgrade", "PER_BOOKING", "25.00"], [1, "Lunch upgrade", "PER_PASSENGER", "15.00"], [2, "Equipment rental", "PER_UNIT", "10.00"]] as const) {
        const extra = await extrasService.save(productId, null, extraServiceInput.parse({
          label,
          pricingUnit,
          amount,
          description: "Fictional optional extra; the accepted quantity and price are frozen at confirmation.",
          maxQuantity: 5,
          sortOrder
        }), admin.id);
        extraIds.push(extra.id);
      }
      if (guided) for (const languageCode of ["en", "ar", "de", "pl"]) await guides.applyScheduleRule({
        productId,
        languageCode,
        startDate: day(0),
        endDate: day(90),
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        departureLocalTimes: timed ? ["09:00", "14:00"] : ["09:00"],
        reason: "Fictional language availability; no named human Guide is assigned."
      }, admin.id);
      if (published) products.push({
        id: productId,
        index,
        required,
        timed,
        guided,
        extras: extraIds
      });
    }
  }
  const scenarios: Record<string, string> = {};
  for (const [partnerIndex, partner] of partners.entries()) {
    const companyId = partner.partnerCompanyId!;
    await new PartnerPaymentTermsService().set(companyId, "DAYS_AFTER_COMPLETION", 7, admin.id, "Fictional seven-day local demonstration payment terms.");
    await database.partnerProductPriceOverride.create({
      data: {
        partnerCompanyId: companyId,
        productId: products[1]!.id,
        chargeUnit: "ADULT",
        amount: "32.00",
        effectiveFrom: date(-90),
        createdByUserId: admin.id
      }
    });
    await new ProductOptionService(new PrismaProductOptionRepository()).setPartnerPrice(products[1]!.id, products[1]!.extras[0]!, companyId, "BOOKING", "20.00", admin.id);
    for (let index = 0; index < bookingsPerPartner; index++) {
      const scenario = index % 24,
        historical = scenario >= 20,
        product = products[(index + partnerIndex * 7) % products.length]!;
      // Historical demonstrations use unguided tours: availability is not invented for past departures.
      const p = historical ? products[1 + index % 3]! : scenario >= 17 && scenario <= 19 && !product.timed ? products[scenario]! : product;
      const lateToday = localDateTimeToUtc(day(0), "14:00", "Africa/Cairo").getTime() > Date.now() + 3600000;
      const late = scenario >= 17 && scenario <= 19;
      const offset = historical ? -(2 + index % 30) : late ? lateToday ? 0 : 1 : scenario === 12 || scenario === 13 ? 1 : 2 + index % 58;
      const selected = index % 3 === 0 ? [...p.extras] : index % 3 === 1 ? [p.extras[0]!] : [];
      const key = `DEMO-V1-${partnerIndex + 1}-${String(index + 1).padStart(3, "0")}`;
      const input: BookingDraftInput = {
        productId: p.id,
        serviceDate: day(offset),
        departureLocalTime: p.timed ? late ? lateToday ? "14:00" : "09:00" : index % 2 ? "14:00" : "09:00" : null,
        guestLanguageCode: ["en", "ar", "de", "pl"][index % 4]!,
        adultCount: 2 + index % 3,
        childCount: index % 4 === 0 ? 1 : 0,
        infantCount: index % 8 === 0 ? 1 : 0,
        passengers: index % 4 === 0 ? [{
          ordinal: 2 + index % 3,
          name: "Fictional child",
          ageYears: 8,
          nationality: null,
          birthDate: null,
          identityNumber: null,
          identityExpiry: null
        }] : [],
        leadGuestName: ["Emma Wilson", "Jan Kowalski", "ليلى أحمد", "Anna Müller", "Luca Rossi", "Sofia Martin"][index % 6]! + ` ${partnerIndex + 1}-${index + 1}`,
        leadGuestPhone: `+201000${String(partnerIndex * 1000 + index).padStart(6, "0")}`,
        leadGuestEmail: null,
        partnerReference: key,
        notes: `FICTIONAL DEMO: scenario ${scenario}. No real travel or payment occurred.`,
        customerCollectionMode: (historical ? (scenario === 21 ? "FOURTH_PIRAMIDA" : "PARTNER") : (index % 2 === 0 ? "FOURTH_PIRAMIDA" : "PARTNER")),
        customerCurrencyCode: (historical ? (scenario === 21 ? "USD" : null) : (index % 2 === 0 ? "USD" : null)),
        customerSellingAmount: null,
        declaredPartnerCollectionAmount: (historical ? (scenario === 21 ? null : "250.00") : (index % 2 === 0 ? null : "250.00")),
        expectedFpCollectionAmount: (historical ? (scenario === 21 ? "250.00" : null) : (index % 2 === 0 ? "250.00" : null)),
        settlementCurrencyCode: historical ? "USD" : ["USD", "EUR", "GBP", "PLN"][index % 4]!,
        pickupHotelName: scenario === 22 ? null : ["Nile Garden Demo Hotel", "Red Sea Demo Resort", "Palm Bay Demo Hotel"][index % 3]!,
        roomNumber: scenario === 13 || scenario === 22 ? null : String(200 + index),
        requestedCapacityUnits: 1,
        selectedOptionChoiceIds: selected,
        selectedOptionQuantities: selected.includes(p.extras[2]!) ? {
          [p.extras[2]!]: 2
        } : {},
        promotionCode: null
      };
      const draft = await drafts.create(companyId, input, partner.id);
      scenarios[key] = draft.id;
      if (historical) {
        await createHistorical(draft.id, companyId, p, offset, admin.id);
        if (scenario === 23) {
          const pre = await database.booking.findUniqueOrThrow({ where: { id: draft.id }, select: { version: true, serviceStartsAt: true } });
          const req = await exceptions.request(draft.id, null, "CANCELLATION", admin.id, "Fictional cancellation for non-attendance when the tour time slot starts.", undefined, pre.serviceStartsAt ?? undefined, undefined, undefined, undefined, undefined, undefined, pre.version);
          const cur = await database.booking.findUniqueOrThrow({ where: { id: draft.id }, select: { version: true } });
          if (req.status === "PENDING") await exceptions.decide(draft.id, admin.id, "APPLY", "Fictional approved cancellation policy charge.", null, undefined, { caseId: req.id, expectedVersion: cur.version });
        }
      } else if (scenario !== 0) {
        const quote = await quotes.quote(draft.id, companyId);
        await lifecycle.submit(draft.id, companyId, draft.version, true, partner.id, quote.quoteToken);
        if (scenario === 3 || scenario === 4) {
          await lifecycle.requestChanges(draft.id, admin.id, "Fictional review: please verify the hotel and traveler details.", ["GUESTS", "PICKUP"]);
          if (scenario === 4) {
            const row = await database.booking.findUniqueOrThrow({
                where: {
                  id: draft.id
                }
              }),
              revised = await quotes.quote(row.id, companyId);
            await lifecycle.submit(row.id, companyId, row.version, true, partner.id, revised.quoteToken);
          }
        } else if (scenario === 5) await lifecycle.reject(draft.id, admin.id, "Fictional declined request: the proposed itinerary is unsuitable.");else if (scenario === 6) await lifecycle.withdraw(draft.id, partner.id, "Fictional withdrawal before confirmation.", companyId);else if (scenario >= 7) {
          await lifecycle.confirm(draft.id, admin.id);
          if (scenario === 7 && selected[0]) {
            const row = await database.booking.findUniqueOrThrow({
              where: {
                id: draft.id
              }
            });
            await markExtraServiceConsumed(row.id, selected[0], row.version, admin.id, "Fictional accepted extra service marked consumed.");
          }
          if (scenario === 8 || scenario === 9 || scenario === 10) {
            const row = await database.booking.findUniqueOrThrow({
              where: {
                id: draft.id
              }
            });
            const fields = scenario === 8 ? {
              adultCount: row.adultCount + 1,
              expectedFpCollectionAmount: row.customerCollectionMode === "FOURTH_PIRAMIDA" ? "280.00" : null
            } : {
              notes: `FICTIONAL DEMO: ${scenario === 9 ? "approved" : "rejected"} non-timing amendment.`
            };
            const request = await amendments.request(row.id, companyId, row.version, fields, partner.id, "Fictional amendment: customer requested a revised booking.");
            if (scenario !== 8) {
              const impact = await amendments.impact(row.id, request.id);
              await amendments.decide(row.id, request.id, admin.id, scenario === 9, "Fictional reviewed amendment decision.", impact.previewToken);
            }
          }
          if (scenario === 11 || scenario === 14 || scenario === 8) {
            const doc = await documents.upload({
              bookingId: draft.id,
              scopePartnerCompanyId: companyId,
              code: "DEMO_VOUCHER",
              passengerOrdinal: null,
              fileName: `${key}.pdf`,
              declaredMimeType: "application/pdf",
              bytes: demoPdf(key),
              actorId: partner.id
            });
            // Current uploads and permitted removals take effect immediately. Preserve
            // actual removal history; scenario 8 replaces a file during amendment review.
            if (scenario === 8 || scenario === 14) {
              await documents.remove(draft.id, doc.id, companyId, partner.id);
              if (scenario === 8) await documents.upload({
                bookingId: draft.id,
                scopePartnerCompanyId: companyId,
                code: "DEMO_VOUCHER",
                passengerOrdinal: null,
                fileName: `${key}-replacement.pdf`,
                declaredMimeType: "application/pdf",
                bytes: demoPdf(`${key} replacement`),
                actorId: partner.id
              });
            }
          }
          if (scenario === 15) {
            const context = await requirements.context(draft.id, null);
            for (const missing of context.missing) await requirements.waive(draft.id, missing.key, admin.id, "Fictional approved requirement waiver for this demonstration.");
          }
          if (scenario === 16) await new BookingPickupAssignmentService().assign(draft.id, admin.id, {
            expectedVersion: (await database.booking.findUniqueOrThrow({
              where: {
                id: draft.id
              }
            })).version,
            pickupLocalTime: "08:15",
            pickupPartnerNote: "Meet in the demo hotel lobby 10 minutes before pickup.",
            pickupInternalNote: "FICTIONAL: practice pickup coordination.",
            reason: "Fictional pickup assignment for this local example."
          });
          if (scenario >= 17 && scenario <= 19) {
            const row = await database.booking.findUniqueOrThrow({
                where: {
                  id: draft.id
                }
              }),
              partial = scenario === 18 && Math.floor(index / 24) % 2 === 1;
            const requested = await exceptions.request(draft.id, companyId, "CANCELLATION", partner.id, "Fictional late cancellation: customer changed their itinerary.", partial ? {
              adultCount: 1,
              childCount: 0,
              infantCount: 0
            } : undefined, new Date(), undefined, partial ? {
              travelerOrdinals: [0],
              expectedVersion: row.version
            } : undefined, undefined, undefined, undefined, row.version);
            if (scenario !== 17 && requested.status === "PENDING") {
              const cur = await database.booking.findUniqueOrThrow({ where: { id: draft.id }, select: { version: true } });
              await exceptions.decide(draft.id, admin.id, scenario === 18 ? Math.floor(index / 24) === 2 ? "WAIVE" : "APPLY" : "REJECT", "Fictional reviewed late cancellation decision.", null, undefined, { caseId: requested.id, expectedVersion: cur.version });
            }
          }
        }
      }
      await database.businessMessage.create({
        data: {
          bookingId: draft.id,
          visibility: "SHARED",
          createdByUserId: partner.id,
          body: `${key}: Fictional customer booking scenario. Please review tour time slot, language, extras, documents and hotel information.`
        }
      });
      if (historical && scenario !== 23) {
        const amount = scenario === 20 ? "100.00" : scenario === 21 ? "250.00" : "50.00";
        const receipt = await receipts.uploadCollection({
          bookingId: draft.id,
          scopePartnerCompanyId: null,
          collector: scenario === 21 ? "FOURTH_PIRAMIDA" : "PARTNER",
          actorId: admin.id,
          fileName: `${key}-receipt.pdf`,
          declaredMimeType: "application/pdf",
          bytes: demoPdf(`${key} fictional receipt`)
        });
        await collections.record({
          requestId: id(`collection:${key}`),
          bookingId: draft.id,
          scopePartnerCompanyId: null,
          collector: scenario === 21 ? "FOURTH_PIRAMIDA" : "PARTNER",
          kind: "PAYMENT",
          amount,
          currencyCode: "USD",
          methodCode: "DEMO_CASH",
          occurredAt: new Date(),
          reference: key,
          note: "FICTIONAL DEMO COLLECTION",
          actorId: admin.id,
          receiptId: receipt.id
        });
      }
    }
    console.log(JSON.stringify({
      event: "latest_seed_partner",
      partner: partnerIndex + 1,
      partners: partners.length,
      bookings: bookingsPerPartner
    }));
  }
  for (let pass = 0; pass < 3; pass++) {
    await new BookingOperationalCompletionService().run();
    const remaining = await database.booking.count({ where: {
      approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" },
      serviceEndsAt: { lte: new Date() }
    } });
    if (!remaining) break;
    if (pass === 2) throw new Error("Eligible fixture completion did not settle before financial processing.");
  }
  const historicalRows = await database.booking.findMany({
    where: {
      approvalStatus: "CONFIRMED",
      completionStatus: "COMPLETED",
      serviceEndsAt: {
        lt: new Date()
      },
      exceptionStatus: "NONE"
    }
  });
  for (const row of historicalRows) await finance.complete(row.id, admin.id);
  for (const [index, partner] of partners.entries()) {
    const statement = await statements.prepare({
      partnerCompanyId: partner.partnerCompanyId!,
      currencyCode: "USD",
      periodStart: date(-90),
      periodEnd: new Date(),
      actorId: admin.id
    });
    await statements.transition(statement.id, null, "ISSUE", admin.id, null);
    if (index % 3 === 0) await statements.transition(statement.id, partner.partnerCompanyId!, "ACCEPT", partner.id, null);
    if (index % 3 === 1) await statements.transition(statement.id, partner.partnerCompanyId!, "DISPUTE", partner.id, "Fictional statement query: please explain these collection allocations.");
    const target = await database.booking.findFirstOrThrow({
      where: {
        partnerCompanyId: partner.partnerCompanyId!,
        completionStatus: "COMPLETED"
      },
      orderBy: {
        createdAt: "asc"
      }
    });
    const disputes = new DisputeService(createDisputeAttachmentStorage());
    await disputes.open({
      targetType: "BOOKING",
      targetId: target.id,
      subject: "Fictional collection allocation question",
      reason: "Fictional demonstration: please explain the split between customer collection and Partner settlement.",
      actorId: partner.id,
      scopePartnerCompanyId: partner.partnerCompanyId!
    });
  }
  for (let batch = 0; batch < 20; batch++) {
    const result = await requirements.run(undefined, 200);
    if (!(await database.bookingReadinessWork.count({
      where: {
        status: {
          in: ["PENDING", "RETRY"]
        },
        nextAttemptAt: {
          lte: new Date()
        }
      }
    }))) break;
    if (batch === 19) throw new Error(`Readiness work did not settle: ${JSON.stringify(result)}`);
  }
  const [lifecycleReport, readinessReport] = await Promise.all([inspectBookingLifecycle(database), inspectBookingReadiness(database)]);
  if (lifecycleReport.findingCount || readinessReport.affectedBookings) throw new Error(`Seed integrity failed: ${JSON.stringify({
    lifecycleReport,
    readinessReport
  })}`);
  await database.administrativeAuditEvent.create({
    data: {
      id: markerId,
      actorId: admin.id,
      category: "SEED",
      entityType: "LOCAL_DEMO_DATASET",
      entityId: markerId,
      action: "LATEST_PROJECT_SEED_COMPLETED",
      detail: JSON.stringify({
        version: LATEST_SEED_VERSION,
        anchor: day(0),
        bookingsPerPartner,
        scenarios
      })
    }
  });
  return latestSeedSummary();
  async function createHistorical(bookingId: string, companyId: string, p: typeof products[number], offset: number, actorId: string) {
    // New, explicitly fictional past fixtures: authoritatively calculate prices and freeze
    // current policy once. No existing snapshot, capacity event or financial row is edited.
    await database.$transaction(async tx => {
      const row = await tx.booking.findUniqueOrThrow({
          where: {
            id: bookingId
          }
        }),
        product = await tx.product.findUniqueOrThrow({
          where: {
            id: p.id
          },
          include: {
            availabilityPolicy: true,
            exceptionRules: true
          }
        });
      const quote = await quotes.calculate(tx, bookingId, companyId, new Date());
      const startsAt = localDateTimeToUtc(day(offset), row.departureLocalTime ?? "09:00", "Africa/Cairo"),
        endsAt = new Date(startsAt.getTime() + product.durationMinutes! * 60000);
      const documents = await tx.productDocumentRequirement.findMany({
        where: {
          productId: p.id,
          isActive: true,
          visibility: "PARTNER_AND_PLATFORM"
        },
        select: {
          id: true,
          code: true,
          title: true,
          scope: true,
          isRequired: true,
          adultRequirement: true,
          childRequirement: true,
          infantRequirement: true
        }
      });
      await tx.bookingCommercialSnapshot.create({
        data: {
          bookingId,
          baseUsdAmount: quote.baseUsdAmount,
          addonUsdAmount: quote.addonUsdAmount,
          discountUsdAmount: quote.discountUsdAmount,
          finalUsdAmount: quote.finalUsdAmount,
          settlementCurrencyCode: quote.settlementCurrencyCode,
          settlementAmount: quote.settlementAmount,
          fxRateVersionId: quote.fx.rateVersionId,
          unitsPerUsd: quote.fx.unitsPerUsd,
          details: JSON.parse(JSON.stringify({
            ...quote,
            fixture: LATEST_SEED_VERSION,
            customerInformation: await freezeVoucherContent(tx, p.id, row.selectedOptionChoiceIds),
            requirements: {
              documents,
              roomNumber: true,
              hotelName: true
            },
            guestLanguageCode: row.guestLanguageCode,
            guideAssignmentId: null,
            serviceTiming: {
              serviceStartsAt: startsAt.toISOString(),
              serviceEndsAt: endsAt.toISOString(),
              durationMinutes: product.durationMinutes,
              timeZone: "Africa/Cairo"
            },
            exceptionPolicy: {
              serviceStartsAt: startsAt.toISOString(),
              rules: product.exceptionRules.map(rule => ({
                kind: rule.kind,
                minimumHoursBeforeService: rule.minimumHoursBeforeService,
                chargeKind: rule.chargeKind,
                chargeValue: rule.chargeValue.toFixed(2),
                adultFeeUsd: null,
                childFeeUsd: null,
                infantFeeUsd: null
              }))
            }
          })),
          confirmedByUserId: actorId
        }
      });
      await tx.capacityReservation.create({
        data: {
          bookingId,
          productId: p.id,
          serviceDate: date(offset),
          departureLocalTime: row.departureLocalTime,
          capacityMode: "UNLIMITED",
          units: row.adultCount + row.childCount + row.infantCount,
          status: "CONFIRMED",
          events: {
            create: [{
              status: "HELD",
              actorId,
              reason: "New fictional historical fixture"
            }, {
              status: "CONFIRMED",
              actorId,
              reason: "New fictional historical fixture"
            }]
          }
        }
      });
      await tx.booking.update({
        where: {
          id: bookingId
        },
        data: {
          approvalStatus: "CONFIRMED",
          confirmedAt: new Date(),
          serviceStartsAt: startsAt,
          serviceEndsAt: endsAt,
          serviceTimingSource: "CONFIRMATION",
          version: {
            increment: 1
          },
          updatedByUserId: actorId
        }
      });
      await tx.bookingLifecycleEvent.create({
        data: {
          bookingId,
          fromStatus: "DRAFT",
          toStatus: "CONFIRMED",
          actorId,
          reason: "New fictional historical fixture. No real travel occurred."
        }
      });
    });
  }
}
