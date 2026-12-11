import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import { uiCatalog } from "../packages/localization/src/catalog.ts";

const root = path.resolve(import.meta.dirname, "..");
const sources = new Set(uiCatalog.map((entry) => entry.source));
const normalize = (value) => value.replace(/\s+/g, " ").trim();
const hasText = (value) => /[\p{L}]/u.test(value);
const attrs = new Set(["title", "description", "eyebrow", "placeholder", "aria-label", "alt", "portalName", "label", "helperText", "emptyMessage", "summary", "caption", "subtitle", "hint", "tooltip"]);
const displayFields = /^(label|pluralLabel|shortTitle|title|description|desc|badge|summary|categoryLabel|userTitle|userDescription|status|kind|type|mode|action|category|message|note|text|heading|caption|name|displayName|billingTerms|businessType)$/;

// These are business identities, free-text history, locations or numeric data.
// Translate interface labels around them; preserve the value originally entered.
const data = {
  // Period labels already use t()/Intl; reply identities and quoted text remain verbatim.
  "finance-period-select": ["displayLabel"],
  // Admin-entered reasons remain verbatim; monthly labels use t() and localized Intl month names.
  "general-fx-management": ["reason"],
  "monthly-finance-panel": ["label", "displayPeriodBadge", "fxModalError"],
  "operations-monitor": ["meta.title", "meta.description", "diagnostic.headline", "diagnostic.rootCause", "diagnostic.failureMessage", "diagnostic.actionLink?.label", "diagnostic.actionLink.label", "step", "diag.headline", "diag.rootCause", "diag.defaultHint", "diag.steps", "job.name"], // Background worker metadata translated via dictionary.
  "storage-monitor": ["row.name", "file.connected.title", "reconciliationError", "getCategoryBadge(family.namespace).label"], // Company and connected entity titles are preserved as entered.
  // Persisted identities or labels already composed with the translator.
  "wallet-action-form": ["a.name"],
  // Persisted identities or labels already composed with the translator.
  "payment-terms-panel": ["tourTitle"],
  "tour-gallery": ["tourName"],
  "payment-method-management": ["conflictMethod.name"],
  // Persisted identities or labels already composed with the translator.
  "finance-workspace": ["item.title", "impactLabel", "selectedRecord.title", "selectedRecord.rawLedger.type", "selectedRecord.rawTransfer.kind", "activePeriodLabel"],
  "finance-payment-requests-panel": ["partnerName", "req.note", "m.name", "receiptFile.name"],
  "modern-image": ["loadingLabel"],
  // Restored service labels and tour names are accepted business identities.
  "booking-status-correction-dialog": ["option.label", "item.actor.name"],
  "cancellation-fee-controls": ["label", "currentMeta.title", "currentMeta.description", "currentMeta.actionGuide"],
  // Agency and group names are business identities entered by workspace admins.
  "product-partner-access-management": ["target.name", "option.name", "name", "selectedPartnerName"],
  // Staff names and custom role names/descriptions belong to their workspace.
  // Success notices are translated when they are set, before rendering.
  "team-workspace": ["notice", "role.name", "role.description", "user.name", "user.accessRole.name", "user.accessRole?.name", "invitation.name", "invitation.accessRole.name", "reassignTarget?.name", "reassignTarget?.accessRole.name", "workspaceLabel", "label", "hint", "title", "description", "card.label", "card.description"],
  "permission-picker": ["badgeInfo.label", "desc"],
  "role-table": ["role.name", "role.description"],
  "role-card": ["role.name", "role.description"],
  "role-preview-sheet": ["role.name", "role.description", "badgeInfo.label", "desc"],
  "booking-staff-assignments": ["user.name"],
  // Preserve the rejection/withdrawal explanation entered by the Admin or Partner.
  "booking-manifest-panel": ["rejectionReason", "withdrawalReason"],
  "staff-home": ["access.role?.name"],
  "staff-invitation-form": ["invitation.name"],
  // Collection notes are free text recorded by the operator.
  "booking-collection-panel": ["item.note"],
  // Bank labels, receiving instructions and reviewer notes are user-entered business data.
  // name is the selected agency identity. Movement helpers translate title/badge;
  // feeText combines a translated label with an Intl-formatted currency amount.
  "wallet-workspace": ["d.label", "m.name", "r.name", "detail.note", "name", "badge.label", "title", "feeText", "financialPeriodLabel", "wireFeeReason", "statusText"],
  // The import preview shows the translator's proposed target text verbatim.
  // Passing it through t() would misrepresent the file the Admin is reviewing.
  "language-management": ["item.translation.name"],
  // Company and Tour identities are persisted business data, not UI copy.
  "readiness-dashboard-workspace": ["item.name", "row.partner.name"],
  // Audit lookup names are current business identities, displayed verbatim beside translated labels.
  "audit-center-workspace": ["p.name"],
  // Global recovery must work even if the localization provider fails. These
  // values come from cached configured translations with emergency fallbacks.
  "global-error": ["text.title", "text.body", "text.retry"],
  // Booking tag labels are persisted business data, including archived/custom tags.
  "app-shell": ["user.name"], "approval-queue-workspace": ["heldCapacityCount", "corr.actor.name", "label", "item.booking.product?.name", "item.reason", "currentRestoration.reason", "unitTypeLabel"],
  "workspace-shell": ["user.name", "firstName"],
  // Company/person names are recorded data; title combines a translated label with the company name.
  // Reaction summaries contain user-selected emoji and counts, not interface copy.
  "chat-provider": ["title", "c.name", "message.sender.name", "selectedAttachment.name", "message.replyTo.sender.name", "p.replyToSnippet.name", "p.replyToSnippet.text", "chat.replyingTo.sender.name", "reactionSummary"],
  "profile-dialog": ["user.name"],
  // The calendar uses Intl.DateTimeFormat with the selected interface locale.
  "booking-month-calendar": ["monthLabel"],
  // KPI notes are already translated React nodes, including parameterized counts.
  "platform-overview": ["kpi.note"],
  "statement-reconciliation-panel": ["correction.actor.name"],
  "booking-correction-panel": ["event.actor.name"], "booking-table": ["partnerName"], "booking-dialog": ["langName", "initialProductName", "dateSummary"],
  // Reviewer names are recorded user identities, not interface copy.
  "booking-document-panel": ["slot.label", "selectedFile.name", "document.reviewedBy?.name"],
  "booking-amendment-panel": ["event.actor.name"],
  // Notices and traveler labels are composed with t(); reviewer names are recorded identities.
  "booking-cancellation-workspace": ["notice", "label", "item.actor.name"],
  "guide-assignment-dialog": ["guide.name", "name", "title"],
  "product-guide-settings": ["row.guide.name", "dateLabel", "langName", "daysSummary"],
  "business-message-panel": ["message.createdBy.name"], "complete-profile-form": ["legalName", "contactName"],
  "dispute-case-controls": ["u.name", "e.label"],
  "dispute-workspace": ["detail.assignedTo?.name","detail.targetContext.label", "t.label","row.openedBy.name", "detail.openedBy.name", "event.actor.name", "event.note", "item.uploadedBy.name", "selectedPartner.displayName", "p.displayName", "detail.partnerCompany.displayName", "row.partnerCompany?.displayName", "agencyName", "attachment.name"],
  "hotel-management": ["hotel.name", "s.name", "selectedSuggestion.name", "h.name", "archiveTargetHotel?.name"],
  "invitation-acceptance": ["partnerName", "details.name"], "partner-app-shell": ["user.name"], "not-found-view": ["user.name", "firstName"],
  "partner-company-overview": ["companyName", "item.productName"], "partner-settings-workspace": ["req.requestedBy.name", "currencyRequestsError"], "partner-detail": ["pendingCurrencyRequest.requestedBy.name", "req.requestedBy.name", "req.reviewedBy.name", "entry.name", "revokeTarget?.name", "removeTarget?.name", "primaryOperator.name"],
  "partner-registration-form": ["legalName", "contactName"],
  "partner-restricted-access": ["companyName", "user.name"], "partner-dialog": ["legalName", "city", "country", "targetStatus"], "partner-pending-approval-state": ["companyName"],
  // Dialog composition receives translated React nodes; section titles translate at the call site.
  "editor-dialog": ["title", "description", "summary", "lockedReason"],
  "auth-loading-overlay": ["title", "subtitle"],
  "language-switch-transition": ["transition.targetNativeName", "transition.targetName"],
  // Toast notifications receive translated React nodes / strings at caller site
  "toast": ["item.title", "item.message", "item.action.label", "item.secondaryAction.label"],
  // Form alerts receive translated React nodes / strings at caller site
  "form-alert": ["title", "message", "issue", "action.label"],
  // Calendar heading, month and weekday labels come from locale-aware formatters.
  "date-input": ["monthLabel", "calendarData.monthLabel", "label"],
  // Scheduled weekdays are localized with Intl.DateTimeFormat/Intl.ListFormat(locale).
  "tour-guide-availability": ["dayNames"],
  "platform-settings-workspace": ["user.name"], "statement-workspace": ["pName", "disp.label", "finDisp.label", "modalBalDisp.label", "event.actor.name", "event.note", "excursionName", "hotelName", "tourName"],
  "email-center-workspace": ["sc.title", "sc.badge", "sc.desc"],
  // Labels are built with translateUi; trip/category names arrive localized from the public catalog API.
  "public-site": ["link.label", "column.title", "trip.category.name", "trip.name", "duration", "title", "subtitle", "text", "item.name"],
  // These catalog views receive translated record fields from their authorized API.
  // A source field supplies the display value while that business translation is pending.
  "booking-tag-management": ["tag.label"],
  "partner-group-management": ["group.name", "group.description"],
  "partner-product-catalog": ["product.category.name", "product.content.name", "option.label", "choice.label", "rate.label", "category.name", "selectedCategory"],
  "product-dialog": ["product.name"],
  "product-extra-services-management": ["service.label", "service.description"],
  "product-options-management": ["group.label", "choice.label"],
  "product-table": ["p.name"],
  "promotion-management": ["p.name"],
  // Public catalog identities are localized by its API; cities retain their business names.
  // priceLabel is built exclusively with parameterized t() calls above the render.
  "public-trip-details": ["trip.category.name", "trip.name"],
  "public-trip-dialog-body": ["trip.category.name", "trip.name", "option.label", "choice.label"],
  "public-trips-catalog": ["item.name", "trip.category.name", "trip.name", "category", "city", "priceLabel"],
  "voucher-manifest": ["p.name"],
  "voucher-service-date": ["formattedDate"],
};
// The left side of these fallbacks translates every supported API code.
const mappedFallbacks = { "notification-preferences": ["row.category"], "operations-monitor": ["job.name", "job.status", "item.status"] };
const findings = []; let filesChecked = 0, reviewedData = 0;
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    if (["node_modules", ".next", "dist", "generated"].includes(item.name) || item.name.startsWith(".next-")) return [];
    const file = path.join(dir, item.name);
    return item.isDirectory() ? files(file) : item.name.endsWith(".tsx") ? [file] : [];
  });
}
for (const file of files(path.join(root, "apps/web"))) {
  filesChecked++;
  const relative = path.relative(root, file).replaceAll("\\", "/");
  const component = path.basename(file, ".tsx");
  const original = fs.readFileSync(file, "utf8");
  const ast = parse(original, { sourceType: "module", plugins: ["typescript", "jsx"] });
  const parents = new WeakMap();
  const translatedCall = (n) => n?.type === "CallExpression" && n.callee?.type === "Identifier" && ["t", "translateUi"].includes(n.callee.name);
  const isTranslatedExpr = (n) => !n ? false
    : translatedCall(n) ? true
    : n.type === "ConditionalExpression" ? isTranslatedExpr(n.consequent) && isTranslatedExpr(n.alternate)
    : n.type === "LogicalExpression" ? isTranslatedExpr(n.right)
    : ["ParenthesizedExpression", "TSAsExpression"].includes(n.type) ? isTranslatedExpr(n.expression)
    : false;
  const localBindings = new Map();
  function scanBindings(node) {
    if (node.type === "VariableDeclarator" && node.id?.type === "Identifier") {
      const name = node.id.name;
      localBindings.set(name, localBindings.get(name) !== false && isTranslatedExpr(node.init));
    } else if (node.type === "AssignmentExpression" && node.left?.type === "Identifier") {
      localBindings.set(node.left.name, isTranslatedExpr(node.right) && localBindings.get(node.left.name) !== false);
    }
    for (const [key, value] of Object.entries(node)) {
      if (["loc", "comments", "tokens", "extra"].includes(key) || key.endsWith("Comments")) continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === "object" && typeof child.type === "string") scanBindings(child);
      }
    }
  }
  scanBindings(ast);
  function rendered(node) {
    let child = node;
    for (let parent = parents.get(child); parent; parent = parents.get(parent)) {
      if (parent.type === "JSXExpressionContainer") return parents.get(parent)?.type !== "JSXAttribute";
      if ((parent.type === "ConditionalExpression" && [parent.consequent, parent.alternate].includes(child)) ||
        (parent.type === "LogicalExpression" && parent.right === child) || ["TSAsExpression", "ParenthesizedExpression"].includes(parent.type)) { child = parent; continue; }
      return false;
    }
    return false;
  }
  const report = (node, kind, value = original.slice(node.start, node.end)) => findings.push({ file: relative, line: node.loc.start.line, kind, source: normalize(value).slice(0, 200) });
  function visit(node, skip = false) {
    const tag = node.type === "JSXElement" ? node.openingElement.name.name : "";
    if (tag === "T") {
      const attribute = node.openingElement.attributes.find((attr) => attr.name?.name === "source");
      const source = attribute?.value?.type === "StringLiteral" ? attribute.value.value : attribute?.value?.expression?.type === "StringLiteral" ? attribute.value.expression.value : null;
      if (source && hasText(source) && !sources.has(normalize(source))) report(node, "missing-catalog-entry", source);
    }
    skip ||= ["T", "LocalizedCode", "script", "style", "code", "pre", "svg"].includes(tag);
    if (!skip && node.type === "JSXText" && hasText(node.value)) report(node, "untranslated-text", node.value);
    if (!skip && rendered(node)) {
      if (node.type === "StringLiteral" && hasText(node.value)) report(node, "untranslated-literal", node.value);
      if (node.type === "TemplateLiteral" && node.quasis.some((part) => hasText(part.value.cooked ?? ""))) report(node, "untranslated-template");
      const candidate = ["MemberExpression", "OptionalMemberExpression"].includes(node.type) && displayFields.test(node.property?.name) ||
        node.type === "Identifier" && /label|title|description|summary|text|category|mode|type|kind|status|error|notice|message|duration|name|country|region|city|portal|hint|weekday|period|unit|role|reason|prompt|problem|blocker|issue/i.test(node.name);
      if (candidate) {
        const expression = original.slice(node.start, node.end);
        if ((data[component] ?? []).includes(expression)) reviewedData++;
        else if (node.type === "Identifier" && localBindings.get(node.name) === true) reviewedData++;
        else if ((mappedFallbacks[component] ?? []).includes(expression) && parents.get(node)?.type === "LogicalExpression" && parents.get(node).right === node) reviewedData++;
        else report(node, "untranslated-display-value");
      }
      if (node.type === "CallExpression" && /^(formatStatus|statusLabel|prettyEnum|formatLedgerType|formatPickupMode)$/.test(node.callee?.name ?? "")) report(node, "untranslated-enum");
      if (["MemberExpression", "OptionalMemberExpression"].includes(node.type) && node.computed &&
        (node.object?.type === "ObjectExpression" || /labels|titles|headers/i.test(node.object?.name ?? "")) &&
        !["localeLabels", "mimeLabels", "environmentLabels", "jobLabels", "statusLabels", "labels"].includes(node.object?.name ?? "")) report(node, "untranslated-lookup");
      if (node.type === "CallExpression" && node.callee?.type === "MemberExpression" && node.callee.property?.name === "toLowerCase" ||
        node.type === "BinaryExpression" && /\.toLowerCase\(\)/.test(original.slice(node.start, node.end))) report(node, "untranslated-formatting");
    }
    if (!skip && node.type === "JSXAttribute" && attrs.has(node.name?.name) && node.value?.type === "StringLiteral" && hasText(node.value.value)) {
      const consumer = parents.get(node)?.name?.name;
      if (!["AuthHeroPanel", "PageHeader", "BrandLogo"].includes(consumer)) report(node, "untranslated-attribute", node.value.value);
      else if (!sources.has(normalize(node.value.value))) report(node, "missing-catalog-entry", node.value.value);
    }
    for (const [key, value] of Object.entries(node)) {
      if (["loc", "comments", "tokens", "extra"].includes(key) || key.endsWith("Comments")) continue;
      for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === "object" && typeof child.type === "string") {
        parents.set(child, node); visit(child, skip);
      }
    }
  }
  visit(ast);
}
// A new persisted enum must have a display label in the centralized translator.
const schema = fs.readFileSync(path.join(root, "packages/database/prisma/schema.prisma"), "utf8");
const codeLabels = fs.readFileSync(path.join(root, "apps/web/components/localized-code.tsx"), "utf8");
for (const match of schema.matchAll(/enum \w+ \{([^}]+)\}/g)) {
  for (const code of match[1].split("\n").map((value) => value.trim()).filter((value) => /^[A-Z][A-Z_]+$/.test(value))) {
    if (!codeLabels.includes(`case "${code}"`)) findings.push({ file: "apps/web/components/localized-code.tsx", line: 1, kind: "untranslated-enum-code", source: code });
  }
}
if (findings.length) { console.error(JSON.stringify(findings, null, 2)); process.exitCode = 1; }
console.log(`Localization audit: ${filesChecked} components/pages checked; ${reviewedData} business values reviewed; ${findings.length} untranslated code findings.`);
