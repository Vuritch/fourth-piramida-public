import { permittedRecipients } from "../access/notification-access.js";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";

type Transaction = Pick<typeof database, "user" | "notification" | "notificationPreference" | "outboundMail" | "platformLanguage" | "uiTranslation">;
export type BookingEventBody = Readonly<{ text: string; source: string; values: Record<string, string> }>;

type BookingDetailsRow = {
  serviceDate?: Date | null;
  departureLocalTime?: string | null;
  guestLanguageCode?: string | null;
  adultCount?: number | null;
  childCount?: number | null;
  infantCount?: number | null;
  version?: number | null;
  product?: { name: string } | null;
} | null;

type BookingReader = {
  booking: {
    findUnique: (args: unknown) => Promise<BookingDetailsRow>;
  };
};

export async function notifyBookingEvent(tx: Transaction, booking: Readonly<{
  id: string; partnerCompanyId: string; officialReference: string | null;
}>, eventId: string, title: string, audience: "ADMIN" | "PARTNER" | "BOTH", customBody?: string | BookingEventBody, mandatoryOperationalWarning = false, category: "BOOKING" | "PICKUP" = "BOOKING", links?: { platform: string; partner: string }, access?: { permission: string; sourceType: string }) {
  const body = typeof customBody === "string" ? customBody : customBody?.text;
  const users = await permittedRecipients(tx, await tx.user.findMany({ where: { OR: [
    ...(audience !== "PARTNER" ? [{ role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } }] : []),
    ...(audience !== "ADMIN" ? [{ partnerCompanyId: booking.partnerCompanyId,
      role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] } }] : []),
  ] }, select: { id: true, role: true, email: true, preferredLanguageCode: true } }), access?.permission ?? "bookings.view", booking.id);
  if (!users.length) return { partnerNotified: false };
  const disabled = new Set((await tx.notificationPreference.findMany({ where: {
    userId: { in: users.map((user) => user.id) }, category, enabled: false,
  }, select: { userId: true } })).map((preference) => preference.userId));
  const recipients = users.filter((user) => mandatoryOperationalWarning || ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") || !disabled.has(user.id));
  const created = await tx.notification.createManyAndReturn({ data: recipients.map((user) => {
    const lowerTitle = title.toLowerCase();
    const isCancellation = lowerTitle.includes("cancellation") || lowerTitle.includes("cancelled");
    const isApproval = !isCancellation && (lowerTitle.includes("approval") || lowerTitle.includes("submitted"));
    const isPlatformUser = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "");
    const adminPath = (isApproval || isCancellation) ? "/approvals" : "/bookings";
    const actionSuffix = isPlatformUser
      ? (isCancellation ? "&tab=CANCELLATIONS" : "")
      : (isCancellation ? "&action=cancellation" : "");
    const ref = booking.officialReference ?? "A booking";
    let fallbackBody = `${ref} requires your attention.`;
    if (lowerTitle.includes("document")) {
      fallbackBody = `A document for booking ${ref} was uploaded or updated.`;
    } else if (lowerTitle.includes("confirmed")) {
      fallbackBody = `Booking ${ref} has been confirmed and is ready for tour service.`;
    } else if (lowerTitle.includes("rejected")) {
      fallbackBody = `Booking ${ref} was rejected by Admin. Please review the notes.`;
    } else if (lowerTitle.includes("changes requested")) {
      fallbackBody = `Admin requested modifications for booking ${ref}. Please review and update.`;
    } else if (lowerTitle.includes("resubmitted")) {
      fallbackBody = `Booking ${ref} was resubmitted with updates for approval.`;
    } else if (lowerTitle.includes("submitted")) {
      fallbackBody = `New booking ${ref} was submitted for approval.`;
    } else if (lowerTitle.includes("withdrawn")) {
      fallbackBody = `Booking ${ref} was withdrawn.`;
    } else if (lowerTitle.includes("cancelled")) {
      fallbackBody = `Booking ${ref} was cancelled.`;
    } else if (lowerTitle.includes("cancellation request")) {
      fallbackBody = `Cancellation request for ${ref} is awaiting review.`;
    }
    const isActionRequired = mandatoryOperationalWarning || lowerTitle.includes("rejected") || lowerTitle.includes("changes requested") || lowerTitle.includes("missing");
    const sectionSuffix = lowerTitle.includes("document") ? "&section=documents" : "";
    return {
      recipientUserId: user.id, category, title,
      priority: isActionRequired ? "HIGH" as const : "NORMAL" as const,
      body: body ?? fallbackBody,
      deepLink: links ? (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") ? links.platform : links.partner) : `${["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") ? adminPath : "/partner/bookings"}?bookingId=${booking.id}${actionSuffix}${sectionSuffix}`,
      sourceEntityType: access?.sourceType ?? "booking_event", sourceEntityId: eventId,
    };
  }), skipDuplicates: true, select: { recipientUserId: true, body: true } });
  if (mailDeliveryConfigured()) {
    const emailCategoryKey = `EMAIL_${category}`;
    const emailDisabled = new Set((await tx.notificationPreference.findMany({ where: {
      userId: { in: recipients.map((user) => user.id) },
      category: emailCategoryKey,
      enabled: false,
    }, select: { userId: true } })).map((preference) => preference.userId));

    const emailRecipients = recipients.filter((user) => !emailDisabled.has(user.id));

    if (emailRecipients.length > 0) {
      let details: { label: string; value: string }[] | undefined;
      let bookingVersion: number | undefined;

      if ("booking" in tx && typeof (tx as { booking?: { findUnique?: unknown } }).booking?.findUnique === "function") {
        try {
          const reader = tx as unknown as BookingReader;
          const row = await reader.booking.findUnique({
            where: { id: booking.id },
            select: {
              serviceDate: true,
              departureLocalTime: true,
              guestLanguageCode: true,
              adultCount: true,
              childCount: true,
              infantCount: true,
              version: true,
              product: { select: { name: true } },
            },
          });
          if (row) {
            bookingVersion = row.version ?? 1;
            details = [];
            if (row.product?.name) details.push({ label: "Tour Experience", value: row.product.name });
            if (row.serviceDate) {
              const dateStr = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(row.serviceDate));
              details.push({ label: "Tour Date", value: dateStr });
            }
            if (row.departureLocalTime) {
              details.push({ label: "Tour Time Slot", value: `${row.departureLocalTime} (Africa/Cairo)` });
            }
            if (row.guestLanguageCode) {
              const langNames: Record<string, string> = { en: "English", ar: "Arabic", de: "German", pl: "Polish", fr: "French", es: "Spanish", it: "Italian" };
              details.push({ label: "Guide Language", value: langNames[row.guestLanguageCode] ?? row.guestLanguageCode.toUpperCase() });
            }
            const pax = (row.adultCount ?? 0) + (row.childCount ?? 0) + (row.infantCount ?? 0);
            if (pax > 0) details.push({ label: "Guests", value: `${pax} Traveler${pax === 1 ? "" : "s"}` });
          }
        } catch {
          // Safe fallback if tx cannot query booking
        }
      }

      const bookingReference = booking.officialReference ?? booking.id;
      const badge = category === "PICKUP" ? "PICKUP DISPATCH" : "BOOKING NOTICE";
      const isConfirmed = title.toLowerCase().includes("confirmed") && Boolean(booking.officialReference);

      for (const notification of created) {
        const user = emailRecipients.find((recipient) => recipient.id === notification.recipientUserId);
        if (!user) continue;
        const adminPath = title.toLowerCase().includes("approval") || title.toLowerCase().includes("submitted") ? "/approvals" : "/bookings";
        const targetPath = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") ? adminPath : "/partner/bookings";
        const ctaUrl = `${env.WEB_ORIGIN}${links ? ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") ? links.platform : links.partner : `${targetPath}?bookingId=${booking.id}`}`;

        await tx.outboundMail.create({
          data: await prepareLocalizedTransactionalEmail(
            user.email,
            user.id,
            title,
            typeof customBody === "object" ? customBody.source : customBody ? "{customBody}" : "{reference} requires your attention.",
            typeof customBody === "object" ? customBody.values : { reference: bookingReference, customBody: body ?? "" },
            new Date(Date.now() + 24 * 3600000),
            {
              reader: tx,
              businessCategory: category,
              priority: mandatoryOperationalWarning ? 50 : 0,
              bookingReference,
              ctaUrl,
              ctaLabel: "View Booking",
              badge,
              details,
              voucherBookingId: isConfirmed ? booking.id : undefined,
              voucherLocale: isConfirmed ? (user.preferredLanguageCode || "en") : undefined,
              voucherBookingVersion: isConfirmed ? (bookingVersion ?? 1) : undefined,
            },
          ),
        });
      }
    }
  }
  return { partnerNotified: created.some(notification => recipients.some(user =>
    user.id === notification.recipientUserId && !["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? ""))) };
}
