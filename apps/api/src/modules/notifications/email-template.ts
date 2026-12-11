import QRCode from "qrcode";
import { env } from "../../env.js";

export type EmailCardDetail = Readonly<{
  label: string;
  value: string;
}>;

export type EmailTemplateInput = Readonly<{
  subject: string;
  body: string;
  badge?: string | undefined;
  bookingReference?: string | undefined;
  ctaUrl?: string | undefined;
  ctaLabel?: string | undefined;
  details?: readonly EmailCardDetail[] | undefined;
  locale?: string | undefined;
  direction?: "LTR" | "RTL" | undefined;
  sourceSubject?: string | undefined;
  translate?: ((source: string) => string) | undefined;
  supportPhone?: string | undefined;
  supportEmail?: string | undefined;
  hasAttachment?: boolean | undefined;
  attachmentName?: string | undefined;
  logoUrl?: string | undefined;
  qrCodeUrl?: string | undefined;
}>;

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

const SUPPORT_PHONE = "+20 2 3345 6789";
const SUPPORT_EMAIL = "operations@fourth-piramida.com";

/**
 * Generates a clean, lightweight, vector SVG QR code string synchronously.
 */
export function generateInlineQrSvg(text: string, sizePx = 86): string {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const s = qr.modules.size;
    let path = "";
    for (let r = 0; r < s; r++) {
      for (let c = 0; c < s; c++) {
        if (qr.modules.get(r, c)) {
          path += `M${c} ${r}h1v1h-1z `;
        }
      }
    }
    const m = 1;
    const total = s + m * 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-${m} -${m} ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" style="display: block; width: ${sizePx}px; height: ${sizePx}px; margin: 0 auto; border-radius: 4px;"><rect x="-${m}" y="-${m}" width="${total}" height="${total}" fill="#ffffff"/><path fill="#0b1329" d="${path.trim()}"/></svg>`;
  } catch {
    return "";
  }
}

/**
 * Renders a state-of-the-art, responsive branded HTML email template
 * using Fourth Piramida's luxury Cairo Royal Navy & Gold identity,
 * featuring the official brand logo, departure cards, live vector QR pass stubs,
 * high-contrast action CTAs, and 24/7 operations footer.
 */
export function renderBrandedEmailHtml(input: EmailTemplateInput): string {
  const isArabic = /^ar(?:-|$)/i.test(input.locale ?? "");
  const isRtl = input.direction ? input.direction === "RTL" : isArabic;
  const emailCopy = (source: string, arabic?: string) => {
    const value = input.translate?.(source);
    return escapeHtml(value && value !== source ? value : isArabic && arabic ? arabic : source);
  };
  const dir = isRtl ? "rtl" : "ltr";
  const align = isRtl ? "right" : "left";
  const webOrigin = env.WEB_ORIGIN || "http://localhost:3000";

  // Auto-detect booking reference from text if not explicitly provided
  let ref = input.bookingReference;
  if (!ref) {
    const refMatch = input.body.match(/\b(FP-[A-Za-z0-9_-]+)\b/);
    if (refMatch) ref = refMatch[1];
  }

  // Auto-detect CTA URL from text if not explicitly provided
  let actionUrl = input.ctaUrl;
  if (!actionUrl) {
    const urlMatch = input.body.match(/https?:\/\/[^\s<>"']+/);
    if (urlMatch) actionUrl = urlMatch[0];
  }

  // Auto-detect CTA label if not provided
  let actionLabel = input.ctaLabel ? escapeHtml(input.ctaLabel) : undefined;
  if (actionUrl && !actionLabel) {
    const lowerSub = (input.sourceSubject ?? input.subject).toLowerCase();
    if (lowerSub.includes("reset")) actionLabel = emailCopy("Reset Password", "إعادة تعيين كلمة المرور");
    else if (lowerSub.includes("verify")) actionLabel = emailCopy("Verify Email", "تأكيد البريد الإلكتروني");
    else if (lowerSub.includes("invit")) actionLabel = emailCopy("Accept Invitation", "قبول الدعوة");
    else if (ref || lowerSub.includes("booking") || lowerSub.includes("tour time slot") || lowerSub.includes("departure") || lowerSub.includes("pickup")) {
      actionLabel = emailCopy("View Booking", "عرض تفاصيل الحجز");
    } else {
      actionLabel = emailCopy("View in Platform", "عرض في المنصة");
    }
  }

  // Clean body lines (strip bare URLs if rendered as button to avoid visual clutter)
  let cleanBody = input.body;
  if (actionUrl) {
    cleanBody = cleanBody.replace(actionUrl, "").trim();
  }

  // Intelligently parse key-value lines and operational notices out of raw body text
  // so that emails look like world-class modern products (Stripe, Airbnb, Linear)
  const rawLines = cleanBody.split("\n");
  const extractedDetails: EmailCardDetail[] = [];
  const calloutNotes: { title?: string | undefined; text: string; type: "info" | "warning" }[] = [];
  const narrativeLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      narrativeLines.push("");
      continue;
    }

    // Callout alerts: Note:, Important:, Warning:, Notice:, Security Notice:, Alert:, etc.
    const calloutMatch = trimmed.match(/^(Important|Warning|Notice|Note|Alert|Security Notice|Security|تنبيه|ملاحظة|هام):\s*(.+)$/i);
    if (calloutMatch) {
      const isWarn = /warning|urgent|alert/i.test(calloutMatch[1]!);
      calloutNotes.push({ title: calloutMatch[1], text: calloutMatch[2]!, type: isWarn ? "warning" : "info" });
      continue;
    }

    // Operational detail key-values: e.g. "Departure Date: 25 Oct 2026", "Tour Service: Private Cairo...", "Vehicle: Mercedes Sprinter"
    const kvMatch = trimmed.match(/^([\p{L}\p{M}\p{N}\s/&#-]{2,35})[:：]\s*(.+)$/u);
    if (kvMatch && !kvMatch[1]!.startsWith("http") && !kvMatch[1]!.startsWith("mailto") && !/[?.!]/.test(kvMatch[1]!)) {
      extractedDetails.push({ label: kvMatch[1]!.trim(), value: kvMatch[2]!.trim() });
      continue;
    }

    narrativeLines.push(trimmed);
  }

  // Merge explicit details with extracted details
  const effectiveDetails: EmailCardDetail[] = [];
  if (input.details && input.details.length > 0) {
    effectiveDetails.push(...input.details);
    for (const ext of extractedDetails) {
      if (!effectiveDetails.some((d) => d.label.toLowerCase() === ext.label.toLowerCase())) {
        effectiveDetails.push(ext);
      }
    }
  } else {
    effectiveDetails.push(...extractedDetails);
  }

  const paragraphs = narrativeLines
    .join("\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const formatted = escapeHtml(p).replace(/\n/g, "<br />");
      return `<p style="margin: 0 0 16px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14.5px; line-height: 1.75; color: #334155; text-align: ${align};">${formatted}</p>`;
    })
    .join("");

  const detailsRows = effectiveDetails
    .filter((d) => d.label && d.value)
    .map((d, index) => {
      const topBorder = index > 0 ? "border-top: 1px solid #f1ece1;" : "";
      const isMonospace = /reference|code|iban|token|plate|driver|date|time|amount|balance|phone/i.test(d.label);
      const fontFam = isMonospace
        ? "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      return `<tr>
        <td style="padding: 11px 0; ${topBorder} font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11.5px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; text-align: ${align}; vertical-align: middle; width: 40%;">
          ${escapeHtml(d.label)}
        </td>
        <td style="padding: 11px 0; ${topBorder} font-family: ${fontFam}; font-size: 13.5px; font-weight: 750; color: #0b1329; text-align: ${isRtl ? "left" : "right"}; vertical-align: middle; width: 60%;">
          ${escapeHtml(d.value)}
        </td>
      </tr>`;
    })
    .join("");

  const calloutsHtml = calloutNotes.map((note) => {
    const isWarn = note.type === "warning";
    const bg = isWarn ? "#fff7ed" : "#f8fafc";
    const border = isWarn ? "#f97316" : "#d4af37";
    const titleColor = isWarn ? "#9a3412" : "#856313";
    const textColor = isWarn ? "#7c2d12" : "#334155";
    const icon = isWarn ? "&#9888;" : "&#9432;";
    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin: 18px 0; background-color: ${bg}; border-inline-start: 4px solid ${border}; border-top: 1px solid #f1ece1; border-right: 1px solid #f1ece1; border-bottom: 1px solid #f1ece1; border-radius: 8px;">
      <tr>
        <td style="padding: 14px 18px; text-align: ${align};">
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: ${titleColor}; margin-bottom: 4px;">
            ${icon} ${note.title ? escapeHtml(note.title) : emailCopy("NOTICE", "ملاحظة تشغيلية")}
          </div>
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; line-height: 1.6; color: ${textColor}; font-weight: 600;">
            ${escapeHtml(note.text)}
          </div>
        </td>
      </tr>
    </table>`;
  }).join("");

  const showCard = Boolean(ref || effectiveDetails.length > 0);

  // Generate vector QR code when booking reference exists
  let qrSvg = "";
  if (ref) {
    const qrTargetUrl = input.qrCodeUrl || `${webOrigin}/verify/voucher?ref=${encodeURIComponent(ref)}`;
    qrSvg = generateInlineQrSvg(qrTargetUrl, 84);
  }

  const logoUrl = input.logoUrl || `${webOrigin}/brand/fourth-piramida-logo-email.png`;
  const phone = input.supportPhone || SUPPORT_PHONE;
  const email = input.supportEmail || SUPPORT_EMAIL;

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="${escapeHtml(input.locale ?? "en")}" dir="${dir}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(input.subject)}</title>
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #f7f6f2; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    @media only screen and (max-width: 620px) {
      .fp-container { width: 100% !important; max-width: 100% !important; border-radius: 0 !important; border-left: none !important; border-right: none !important; }
      .fp-content-pad { padding: 24px 20px !important; }
      .fp-header-pad { padding: 22px 20px 20px !important; }
      .fp-footer-pad { padding: 22px 20px !important; }
      .fp-qr-column { display: block !important; width: 100% !important; padding-top: 16px !important; text-align: center !important; }
      .fp-details-column { display: block !important; width: 100% !important; }
    }
    @media only screen and (max-width: 480px) {
      .fp-content-pad { padding: 18px 14px !important; }
      .fp-header-pad { padding: 16px 12px 14px !important; }
      .fp-footer-pad { padding: 16px 14px !important; }
      .fp-header-badge { display: none !important; }
      .fp-brand-title { font-size: 14px !important; letter-spacing: 1px !important; }
      .fp-brand-sub { font-size: 9.5px !important; letter-spacing: 0.5px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 28px 0; background-color: #f7f6f2; -webkit-font-smoothing: antialiased;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
    <tr>
      <td align="center" style="padding: 0 12px;">
        <!-- Card Container -->
        <table border="0" cellpadding="0" cellspacing="0" width="100%" class="fp-container" style="max-width: 600px; background-color: #ffffff; border: 1px solid #e7e2d6; border-radius: 18px; overflow: hidden; box-shadow: 0 6px 30px rgba(11, 19, 41, 0.06);">
          
          <!-- Branded Navy & Gold Top Header -->
          <tr>
            <td class="fp-header-pad" style="background: linear-gradient(135deg, #091024 0%, #111a36 60%, #19274d 100%); background-color: #0b1329; padding: 24px 32px 22px; border-bottom: 3.5px solid #d4af37;">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td style="vertical-align: middle; text-align: ${align};">
                    <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="display: inline-table;">
                      <tr>
                        <!-- Emblem badge containing the official Fourth Piramida logo -->
                        <td style="vertical-align: middle; padding-${isRtl ? "left" : "right"}: 14px;">
                          <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #ffffff; border: 1.5px solid #d4af37; border-radius: 12px; padding: 5px 12px; box-shadow: 0 3px 12px rgba(0, 0, 0, 0.25);">
                            <tr>
                              <td align="center" valign="middle">
                                <img src="${escapeHtml(logoUrl)}" alt="Fourth Piramida" height="34" style="display: block; height: 34px; max-width: 150px; width: auto; border: 0; outline: none;" />
                              </td>
                            </tr>
                          </table>
                        </td>
                        <td style="vertical-align: middle; text-align: ${align};">
                          <div class="fp-brand-title" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 17px; font-weight: 800; letter-spacing: 2px; color: #ffffff; text-transform: uppercase; line-height: 1.15;">
                            FOURTH PIRAMIDA
                          </div>
                          <div class="fp-brand-sub" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10.5px; font-weight: 700; letter-spacing: 1.2px; color: #d4af37; text-transform: uppercase; margin-top: 4px; line-height: 1.2;">
                            ${emailCopy("Cairo Operations Hub · Official B2B Network", "مركز عمليات القاهرة · شبكة B2B الرسمية")}
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td class="fp-header-badge" style="vertical-align: middle; text-align: ${isRtl ? "left" : "right"}; width: 100px;">
                    <span style="display: inline-block; padding: 4px 10px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 9px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; border-radius: 20px; background-color: rgba(212, 175, 55, 0.15); color: #d4af37; border: 1px solid rgba(212, 175, 55, 0.4);">
                      &#9679; ${emailCopy("OFFICIAL", "إشعار رسمي")}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content Body -->
          <tr>
            <td class="fp-content-pad" style="padding: 34px 34px 26px; text-align: ${align};">
              ${
                input.badge
                  ? `<div style="margin-bottom: 14px; text-align: ${align};">
                <span style="display: inline-block; padding: 4px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10.5px; font-weight: 800; letter-spacing: 1.1px; text-transform: uppercase; border-radius: 14px; background-color: #f7f3e6; color: #856313; border: 1.2px solid #d4af37;">
                  ${escapeHtml(input.badge)}
                </span>
              </div>`
                  : ""
              }

              <!-- Headline Subject -->
              <h1 style="margin: 0 0 20px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 22px; font-weight: 800; color: #0b1329; line-height: 1.35; letter-spacing: -0.3px; text-align: ${align};">
                ${escapeHtml(input.subject)}
              </h1>

              <!-- Notification Paragraphs -->
              <div style="margin-bottom: 22px;">
                ${paragraphs}
              </div>

              ${calloutsHtml}

              ${
                showCard
                  ? `<!-- Luxury Operational Tour Time Slot & Booking Card -->
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin: 26px 0; background-color: #fbfaf7; border: 1.5px solid #e7e0d2; border-radius: 14px; overflow: hidden; box-shadow: 0 2px 12px rgba(11, 19, 41, 0.04);">
                <tr>
                  <td style="padding: 16px 22px; background: linear-gradient(180deg, #f7f4ec 0%, #efeae0 100%); background-color: #f6f2e8; border-bottom: 1.5px solid #e5dfcf;">
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                      <tr>
                        <td style="vertical-align: middle; text-align: ${align};">
                          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #64748b;">
                            ${ref ? emailCopy("OFFICIAL BOOKING REFERENCE", "مرجع الحجز الرسمي") : emailCopy("OFFICIAL OPERATIONAL RECORD", "بيانات العملية المركزية")}
                          </div>
                          ${
                            ref
                              ? `<div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 20px; font-weight: 900; color: #0b1329; letter-spacing: 0.6px; margin-top: 4px;">
                            ${escapeHtml(ref)}
                          </div>`
                              : `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; font-weight: 800; color: #0b1329; letter-spacing: 0.3px; margin-top: 4px;">
                            ${input.badge ? escapeHtml(input.badge) : emailCopy("VERIFIED SPECIFICATIONS", "سجل معتمد")}
                          </div>`
                          }
                        </td>
                        <td style="vertical-align: middle; text-align: ${isRtl ? "left" : "right"}; width: 130px;">
                          <span style="display: inline-block; padding: 5px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 9.5px; font-weight: 800; letter-spacing: 0.8px; text-transform: uppercase; border-radius: 8px; background-color: #0b1329; color: #d4af37; border: 1px solid #d4af37;">
                            &#10003; ${emailCopy("VERIFIED", "سجل معتمد")}
                          </span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 18px 22px;">
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                      <tr>
                        <!-- Left Details Column -->
                        <td class="fp-details-column" style="vertical-align: top; ${qrSvg ? `width: 68%; padding-${isRtl ? "left" : "right"}: 16px;` : "width: 100%;"}">
                          ${
                            detailsRows
                              ? `<table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                            ${detailsRows}
                          </table>`
                              : `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; color: #64748b; line-height: 1.6;">
                            ${emailCopy("Operational details for this service are registered and verified in Cairo Central records.", "تفاصيل هذه الرحلة مسجلة وموثقة في سجلات عمليات القاهرة المركزية.")}
                          </div>`
                          }
                        </td>

                        ${
                          qrSvg
                            ? `<!-- Right Live QR Ticket Stub Column -->
                        <td class="fp-qr-column" style="vertical-align: middle; text-align: center; width: 32%;">
                          <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="margin: 0 auto; background-color: #ffffff; border: 1.5px solid #e5dfcf; border-radius: 12px; padding: 10px; box-shadow: 0 3px 12px rgba(11, 19, 41, 0.07);">
                            <tr>
                              <td align="center" valign="middle">
                                ${qrSvg}
                              </td>
                            </tr>
                            <tr>
                              <td align="center" style="padding-top: 6px;">
                                <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 8.5px; font-weight: 800; letter-spacing: 0.8px; color: #856313; text-transform: uppercase; display: block;">
                                  ${emailCopy("SCAN TO VERIFY", "امسح للتحقق")}
                                </span>
                                <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 8px; font-weight: 600; color: #94a3b8; display: block; margin-top: 1px;">
                                  ${emailCopy("Official Pass", "تصريح رحلة رسمي")}
                                </span>
                              </td>
                            </tr>
                          </table>
                        </td>`
                            : ""
                        }
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`
                  : ""
              }

              ${
                input.hasAttachment || (input.sourceSubject ?? input.subject).toLowerCase().includes("confirmed")
                  ? `<!-- Voucher Attachment Notice -->
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin: 20px 0; background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 1.5px solid #86efac; border-radius: 12px; overflow: hidden;">
                <tr>
                  <td style="padding: 14px 18px;">
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                      <tr>
                        <td style="vertical-align: middle; width: 34px;">
                          <div style="width: 32px; height: 32px; line-height: 32px; background-color: #dcfce7; border-radius: 8px; text-align: center; font-size: 16px;">
                            &#127915;
                          </div>
                        </td>
                        <td style="vertical-align: middle; padding-${isRtl ? "right" : "left"}: 12px; text-align: ${align};">
                          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12.5px; font-weight: 750; color: #166534;">
                            ${emailCopy("Official PDF Ticket & Voucher Attached", "قسيمة وتذكرة PDF رسمية مرفقة")}
                          </div>
                          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #15803d; margin-top: 2px;">
                            ${emailCopy("Includes vector QR check-in code, pickup point guidance, and operational milestones.", "تحتوي القسيمة على رمز QR لسرعة تسجيل الوصول وتعليمات نقطة التجمع الكاملة.")}
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`
                  : ""
              }

              ${
                actionUrl
                  ? `<!-- High-Contrast Primary Action CTA -->
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin: 28px 0 16px;">
                <tr>
                  <td align="${isRtl ? "right" : "left"}">
                    <table border="0" cellpadding="0" cellspacing="0" role="presentation">
                      <tr>
                        <td align="center" style="border-radius: 10px; background-color: #0b1329; box-shadow: 0 4px 14px rgba(11, 19, 41, 0.2);">
                          <a href="${escapeHtml(actionUrl)}" target="_blank" style="display: inline-block; padding: 14px 34px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13.5px; font-weight: 800; letter-spacing: 0.5px; color: #ffffff; text-decoration: none; border-radius: 10px; border: 1.5px solid #d4af37;">
                            ${actionLabel ?? emailCopy("View in Platform", "عرض في المنصة")} ${isRtl ? "&larr;" : "&rarr;"}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              <p style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; line-height: 1.5; color: #94a3b8; word-break: break-all; text-align: ${align};">
                ${emailCopy("Direct link:", "إذا لم يعمل الزر أعلاه، افتح الرابط المباشر:")} <a href="${escapeHtml(actionUrl)}" style="color: #856313; text-decoration: underline;">${escapeHtml(actionUrl)}</a>
              </p>`
                  : ""
              }
            </td>
          </tr>

          <!-- Operational Support Footer -->
          <tr>
            <td class="fp-footer-pad" style="background-color: #f5f2e8; border-top: 1.5px solid #e7e0d2; padding: 24px 34px; text-align: ${align};">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11.5px; font-weight: 800; color: #0b1329; text-transform: uppercase; letter-spacing: 1px; padding-bottom: 6px; text-align: ${align};">
                    ${emailCopy("Cairo Central Operations Hub", "مركز عمليات القاهرة المركزي")}
                  </td>
                </tr>
                <tr>
                  <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #5a6378; line-height: 1.6; text-align: ${align};">
                    ${emailCopy("24/7 Operations Desk · Phone:", "مكتب العمليات على مدار 24 ساعة · الهاتف:")} <a href="tel:${escapeHtml(phone.replace(/\s+/g, ""))}" style="color: #0b1329; font-weight: 700; text-decoration: none;" dir="ltr">${escapeHtml(phone)}</a> · ${emailCopy("Email:", "البريد الإلكتروني:")} <a href="mailto:${escapeHtml(email)}" style="color: #856313; font-weight: 600; text-decoration: underline;">${escapeHtml(email)}</a>
                  </td>
                </tr>
                <tr>
                  <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; color: #94a3b8; line-height: 1.5; padding-top: 10px; text-align: ${align};">
                    ${emailCopy("Automated operational dispatch from the Fourth Piramida B2B Portal.", "إشعار تشغيلي رسمي آمن عبر بوابة Fourth Piramida B2B.")}
                  </td>
                </tr>
                <tr>
                  <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; color: #94a3b8; padding-top: 4px; text-align: ${align};">
                    &copy; 2026 Fourth Piramida. ${emailCopy("All rights reserved.", "جميع الحقوق محفوظة.")}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
