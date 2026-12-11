import { builtInMessages, localeCandidates, uiMessageId, walletDefaults } from "@fourth-piramida/localization";
import { uiCatalog } from "@fourth-piramida/localization/catalog";
import { pagePermission } from "@fourth-piramida/access";

import { database } from "../../database.js";
import { prepareQueuedMail, type MailAttachment, type EmailClassification, type EmailBusinessCategory } from "../../mail.js";
import { defaultLanguageCode } from "./default-language.js";
import {
  renderBrandedEmailHtml,
  type EmailCardDetail,
} from "../notifications/email-template.js";

function fill(source: string, values: Record<string, string>): string {
  return source.replace(/\{([A-Za-z][\w]*)\}/g, (match, name: string) => values[name] ?? match);
}

const emailTemplateKeys = uiCatalog.filter(entry => entry.locations.includes("apps/api/src/modules/notifications/email-template.ts")).map(entry => entry.id);

export type TransactionalEmailOptions = Readonly<{
  reader?: Pick<typeof database, "user" | "platformLanguage" | "uiTranslation"> | undefined;
  classification?: EmailClassification | undefined;
  businessCategory?: EmailBusinessCategory | undefined;
  ctaUrl?: string | undefined;
  ctaLabel?: string | undefined;
  bookingReference?: string | undefined;
  badge?: string | undefined;
  details?: readonly EmailCardDetail[] | undefined;
  supportPhone?: string | undefined;
  supportEmail?: string | undefined;
  attachments?: readonly MailAttachment[] | undefined;
  voucherBookingId?: string | undefined;
  voucherLocale?: string | undefined;
  voucherBookingVersion?: number | undefined;
  accessPermission?: string | undefined;
  accessBookingId?: string | undefined;
  accessPartnerCompanyId?: string | null | undefined;
  preferenceCategory?: string | undefined;
  securityExpiresAt?: Date | undefined;
  priority?: number | undefined;
}>;

export async function prepareLocalizedTransactionalEmail(
  to: string,
  userId: string | null,
  subjectSource: string,
  bodySource: string,
  values: Record<string, string> = {},
  expiresAt?: Date,
  options?: TransactionalEmailOptions,
) {
  const reader = options?.reader ?? database;
  // An interactive transaction has one connection. Keep its metadata reads
  // sequential rather than issuing concurrent queries on that connection.
  const user = userId ? await reader.user.findUnique({ where: { id: userId }, select: { preferredLanguageCode: true, role: true, accessRole: { select: { permissions: true } } } }) : null;
  const fallbackRow = await reader.platformLanguage.findFirst({ where: { isDefault: true }, select: { code: true } });
  const fallback = options?.reader ? (fallbackRow?.code ?? "en") : await defaultLanguageCode();
  const preferred = user?.preferredLanguageCode;
  const enabledPreference = preferred ? await reader.platformLanguage.findUnique({ where: { code: preferred },
    select: { isEnabled: true, isSource: true, direction: true } }) : null;
  const active: string = enabledPreference?.isEnabled && preferred ? preferred : fallback;
  const activeMeta = enabledPreference?.isEnabled
    ? enabledPreference
    : await reader.platformLanguage.findUnique({ where: { code: fallback }, select: { isSource: true, direction: true } });
  const direction = activeMeta?.direction;
  const locales = activeMeta?.isSource
    ? [...new Set(localeCandidates(active))]
    : [...new Set([...localeCandidates(active), fallback])];
  const keys = [...new Set([...emailTemplateKeys, ...[subjectSource, bodySource, options?.ctaLabel, options?.badge,
    ...(options?.details ?? []).map(detail => detail.label)].filter((value): value is string => Boolean(value)).map(uiMessageId)])];
  const rows = await reader.uiTranslation.findMany({ where: { key: { in: keys },
    languageCode: { in: locales } },
    select: { key: true, languageCode: true, value: true } });
  const translations = new Map(rows.map(row => [`${row.languageCode}:${row.key}`, row.value]));
  const builtInMaps = new Map(locales.map(locale => [locale, builtInMessages(locale)]));
  const choose = (source: string) => {
    const key = uiMessageId(source);
    for (const locale of locales) {
      const value = translations.get(`${locale}:${key}`) ?? builtInMaps.get(locale)?.[key] ?? walletDefaults(locale)[source];
      if (value) return value;
    }
    return source;
  };

  const subject = fill(choose(subjectSource), values);
  const body = fill(choose(bodySource), values);
  const details = options?.details?.map(detail => ({ ...detail, label: choose(detail.label) }));
  const text = [body, ...(details ?? []).map(detail => `${detail.label}: ${detail.value}`).filter(line => !body.includes(line)),
    ...(options?.ctaUrl && !body.includes(options.ctaUrl) ? [options.ctaUrl] : [])].join("\n");
  const html = renderBrandedEmailHtml({
    subject,
    body,
    locale: active,
    direction: direction === "RTL" ? "RTL" : "LTR",
    sourceSubject: subjectSource,
    translate: choose,
    badge: options?.badge ? choose(options.badge) : undefined,
    bookingReference: options?.bookingReference ?? values["reference"],
    ctaUrl: options?.ctaUrl ?? values["url"],
    ctaLabel: options?.ctaLabel ? choose(options.ctaLabel) : undefined,
    details,
    supportPhone: options?.supportPhone,
    supportEmail: options?.supportEmail,
  });

  const target = options?.ctaUrl ? new URL(options.ctaUrl) : null;
  const canReceiveVoucher = !user || !user.role?.endsWith("_STAFF") || Boolean(user.accessRole?.permissions.includes("bookings.documents"));
  return prepareQueuedMail(to, subject, text, expiresAt, html, options?.attachments, {
    accessUserId: userId ?? undefined,
    accessPartnerCompanyId: options?.accessPartnerCompanyId,
    preferenceCategory: options?.preferenceCategory,
    accessPermission: options?.accessPermission ?? (target ? pagePermission(target.pathname) ?? undefined : undefined),
    accessBookingId: options?.accessBookingId ?? target?.searchParams.get("bookingId") ?? target?.searchParams.get("messageBookingId") ?? target?.searchParams.get("collectionBookingId") ?? target?.searchParams.get("draftId") ?? options?.voucherBookingId,
    classification: options?.classification,
    businessCategory: options?.businessCategory,
    badge: options?.badge,
    voucherBookingId: canReceiveVoucher ? options?.voucherBookingId : undefined,
    voucherLocale: options?.voucherLocale,
    voucherBookingVersion: options?.voucherBookingVersion,
    securityExpiresAt: options?.securityExpiresAt,
    priority: options?.priority,
  });
}

export async function sendLocalizedTransactionalEmail(
  to: string,
  userId: string | null,
  subjectSource: string,
  bodySource: string,
  values: Record<string, string> = {},
  options?: TransactionalEmailOptions,
): Promise<void> {
  const mail = await prepareLocalizedTransactionalEmail(to, userId, subjectSource, bodySource, values, undefined, options);
  await database.outboundMail.create({ data: mail });
}
