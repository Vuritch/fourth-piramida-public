/** Explicit capabilities for existing API families. Unknown resources remain owner-only. */
export function apiPermissions(method: string, pathname: string, body: Record<string, unknown> = {}): readonly string[] {
  const read = method === "GET" || method === "HEAD";
  const path = pathname.toLowerCase().replace(/^\/api\/(platform|partner)(?=\/|$)/, "");
  if (/^\/chat(\/|$)/.test(path)) return [read || /\/(read|presence|typing|conversations|search)$/.test(path) ? "chat.view" : "chat.send"];
  if (/^\/(users|roles|staff-invitations)(\/|$)/.test(path) || /\/staff-assignments(\/|$)/.test(path)) return ["OWNER"];
  if (/^\/api\/(access-context|security-policy|localization\/preference)(\/|$)/.test(pathname) || /^\/api\/notifications(\/|$)/.test(pathname)) return [];
  if (path === "/access" || path.startsWith("/access/")) return [];
  if (read && path === "/navigation-summary") return [];
  if (path === "/me" || path.startsWith("/me/")) return read && (path === "/me" || path.endsWith("/settlement-currencies")) ? [] : [`settings.${read ? "view" : "edit"}`];
  if (path.startsWith("/overview")) return ["overview.view"];
  if (path.startsWith("/search")) return [];
  if (path.startsWith("/bookings")) {
    const rest = path.slice(9);
    if (rest === "/monthly-export") return ["finance.export"];
    if (rest === "/monthly-summary") return ["finance.view"];
    if (rest.endsWith("/cancellation-review")) return ["bookings.view"];
    if (rest === "/restoration-requests") return ["OWNER"];
    if (rest.endsWith("/status-context")) return ["bookings.view"];
    if (rest.endsWith("/status-preview")) return [pathname.startsWith("/api/partner/") ? "bookings.cancel" : "OWNER"];
    if (rest.includes("/status-corrections")) return ["OWNER"];
    if (rest.includes("/restoration-requests")) return [read ? "bookings.view" : pathname.startsWith("/api/partner/") && !rest.endsWith("/decision") ? "bookings.cancel" : "OWNER"];
    if (/\/(partner-balances|partner-transfers|partner-ledger|dues|payment-requests|receipts)(\/|$)/.test(rest)) return ["finance.view"];
    if (rest === "/payment-terms") return ["finance.view"];
    if (rest === "/payment-instructions") return ["finance.view"];
    if (rest.includes("pickup-desk")) return [rest.includes("export") ? "bookings.export" : "pickups.view"];
    if (rest === "/readiness") return ["readiness.view"];
    if (rest.includes("collections") || rest.includes("collection-requests") || rest.includes("collection-summary") || rest.includes("collection-receipts") || rest.includes("financial-reviews")) {
      return [read ? "collections.view" : rest.includes("reverse") ? "collections.reverse" : rest.includes("fx-conversion") || rest.includes("reconcile") ? "collections.convert" : rest.includes("receipts") ? "collections.receipts" : "collections.record"];
    }
    if (rest.includes("passenger-identities")) return ["bookings.identities"];
    if (/voucher|pdf/.test(rest)) return ["bookings.documents"];
    // Approvers need the document checklist, not upload/review or file-download powers.
    if (read && pathname.startsWith("/api/platform/") && /\/(documents|document-context)$/.test(rest)) return ["bookings.documents", "bookings.approve", "bookings.review_documents"];
    if (/\/documents(\/|$)|\/document-context$/.test(rest)) return [rest.endsWith("/review") ? "bookings.review_documents" : "bookings.documents"];
    if (/\/documents\/[\w-]+\/review$/.test(rest)) return ["bookings.review_documents"];
    if (!read && /\/documents(\/|$)/.test(rest)) return ["bookings.documents"];
    if (/\/(cancellation-revisions|restore)$/.test(rest)) return [read ? "bookings.view" : "bookings.exceptions"];
    if (read) return ["bookings.view"];
    if (rest === "/quote-preview" || rest === "/drafts") return ["bookings.create"];
    if (/\/(confirm|reject|request-changes|decision|adjustment-preview)$/.test(rest)) return ["bookings.approve"];
    if (/\/(complete|bulk-complete|ready-to-complete)$/.test(rest)) return ["bookings.complete"];
    if (/\/admin-corrections$/.test(rest)) return ["bookings.correct"];
    if (/\/consumed$/.test(rest)) return ["bookings.complete"];
    if (/\/pickup-assignment$/.test(rest)) return ["pickups.edit"];
    if (/\/requirements\/retry$/.test(rest)) return pathname.startsWith("/api/partner/") ? ["bookings.edit", "bookings.documents"] : ["readiness.edit"];
    if (/\/requirements\//.test(rest)) return ["readiness.edit"];
    if (/\/submit$/.test(rest)) return ["bookings.submit"];
    if (/cancellation|withdraw/.test(rest)) return ["bookings.cancel"];
    if (/exception|no-show|retry-cancellation-finance/.test(rest)) return ["bookings.exceptions"];
    if (/\/drafts\/|\/amendments\/|\/edit\//.test(rest)) return ["bookings.edit"];
    return ["OWNER"];
  }
  if (path.startsWith("/wallet")) {
    if (path.endsWith("/payment-reminder")) return ["finance.record"];
    if (/\/funding\/|\/booking-(?:policy|context)$/.test(path)) return ["bookings.view", "wallet.view"];
    if (read) return ["wallet.view"];
    if (/\/receipts\/wallet_top_up$/.test(path)) return ["wallet.topup"];
    if (/\/receipts\/wallet_payout(?:_return)?$/.test(path)) return ["wallet.release"];
    const action = path.split("/").at(-1) ?? "";
    if (["policy", "method", "route", "suspend"].includes(action)) return ["wallet.configure"];
    if (/recovery|offset|verification/.test(action)) return ["wallet.reverse"];
    if (action === "admin-adjustment") return ["wallet.approve"];
    if (action === "deduction-confirm") return ["wallet.payout"];
    if (action === "top-up-decision") return [body["decision"] === "WITHDRAW" ? "wallet.topup" : "wallet.approve"];
    if (action === "payout-transition") return [body["action"] === "CANCEL" ? "wallet.payout" : ["APPROVE", "REJECT"].includes(String(body["action"])) ? "wallet.approve" : "wallet.release"];
    if (["payout-paid", "payout-return"].includes(action)) return ["wallet.release"];
    if (action.startsWith("destination")) return [action === "destination-review" ? "wallet.approve" : "wallet.destinations"];
    if (action.startsWith("top-up")) return [action === "top-up-preview" ? "wallet.approve" : "wallet.topup"];
    if (action.startsWith("payout") || action.startsWith("transfer")) return ["wallet.payout"];
    return ["OWNER"];
  }
  if (path.startsWith("/catalog")) {
    if (/export|download/.test(path)) return ["tours.export"];
    if (path.includes("/guides")) return [`guides.${read ? "view" : method === "POST" && /\/guides$/.test(path) ? "create" : "edit"}`];
    if (path.includes("/guide-assignments")) return read ? ["guides.view", "tours.view"] : ["guides.edit", "tours.availability"];
    if (!read && /price-components|extra-services|promotions/.test(path)) return ["tours.pricing"];
    if (!read && /guest-languages/.test(path)) return ["tours.availability"];
    if (/pricing|prices|effective-prices/.test(path)) return ["tours.pricing"];
    if (!read && /\/status$/.test(path)) return ["tours.publish"];
    if (!read && /availability|departures|stop-sell|schedule/.test(path)) return ["tours.availability"];
    return [read ? "tours.view" : method === "POST" && /\/products$/.test(path) ? "tours.create" : "tours.edit"];
  }
  if (path.startsWith("/partners")) {
    if (/\/(operators|invitations)(\/|$)/.test(path)) return ["OWNER"];
    if (read && path === "/partners/lookup" && body["debtors"]) return ["finance.view"];
    if (read && path === "/partners/lookup") return ["partners.view", "bookings.create", "bookings.view", "finance.view", "wallet.view", "statements.view", "disputes.view"];
    if (path.includes("export") || body["format"] === "csv" || body["export"] === "csv") return ["partners.export"];
    return [read ? "partners.view" : /\/status(\/|$)|decision|activate|suspend|archive|reject|approve|request-changes/.test(path) ? "partners.approve" : method === "POST" && path === "/partners" ? "partners.create" : "partners.edit"];
  }
  if (path.startsWith("/partner-groups")) return [path.includes("export") ? "partner_groups.export" : read ? "partner_groups.view" : method === "POST" && path === "/partner-groups" ? "partner_groups.create" : "partner_groups.edit"];
  if (path.startsWith("/booking-tags")) return [read ? "bookings.view" : "tags.edit"];
  if (path.endsWith("/monthly-export")) return ["finance.export"];
  if (path.startsWith("/finance")) {
    if (path.endsWith("/sweep-credits")) return ["wallet.payout"];
    if (read && /\/(currencies|payment-methods)$/.test(path)) return ["bookings.view", "collections.view", "finance.view", "financial_settings.view", "statements.view"];
    if (/currencies|live-fx|payment-methods/.test(path)) return [`financial_settings.${read ? "view" : "edit"}`];
    if (path.includes("/payment-requests")) return [read ? "finance.view" : "finance.record"];
    return [read ? "finance.view" : path.includes("reverse") ? "finance.reverse" : path.includes("adjustments") ? "finance.adjust" : "finance.record"];
  }
  if (path.startsWith("/statements")) return [/export|pdf/.test(path) ? "statements.export" : read ? "statements.view" : /\/(issue|void)$/.test(path) ? "statements.issue" : /\/(resolve|reconcile)$/.test(path) ? "statements.resolve" : path === "/statements" ? "statements.prepare" : "statements.respond"];
  if (path.startsWith("/messages")) return [body["statementId"] ? read ? "statements.view" : "statements.respond" : body["disputeId"] ? read ? "disputes.view" : "disputes.edit" : read ? "bookings.view" : "bookings.messages"];
  if (read && /\/disputes\/(assignees|corrections)$/.test(path)) return ["disputes.resolve"];
  if (path.startsWith("/disputes") && !read && path.endsWith("/actions") && body["action"] === "ESCALATE") return [pathname.startsWith("/api/partner/") ? "disputes.edit" : "disputes.resolve"];
  if (path.startsWith("/disputes")) return [read ? "disputes.view" : /\/actions$/.test(path) && ["RESOLVE", "REJECT", "REVIEW", "REQUEST_PARTNER", "ASSIGN", "REOPEN", "LINK_CORRECTION"].includes(String(body["action"])) ? "disputes.resolve" : method === "POST" && path === "/disputes" ? "disputes.create" : "disputes.edit"];
  if (path.startsWith("/reports")) return body["format"] === "csv" ? ["reports.export", "financial_reports.export"] : ["reports.view", "financial_reports.view"];
  if (path.startsWith("/audit")) return [/export/.test(path) || body["format"] === "csv" ? "audit.export" : "audit.view"];
  if (path.startsWith("/mail-delivery")) return [`email.${read ? "view" : "edit"}`];
  if (path.startsWith("/languages")) return [`languages.${read ? /package|template/.test(path) ? "export" : "view" : /publish/.test(path) ? "publish" : "edit"}`];
  if (path.startsWith("/operations")) return [`operations.${read ? "view" : "edit"}`];
  return ["OWNER"];
}

export function walletActionCapabilities(action: string): readonly string[] {
  if (action === "payout-transition") return ["wallet.approve", "wallet.release", "wallet.payout"];
  if (action === "top-up-withdraw") return ["wallet.topup"];
  if (action === "deduction-confirm") return ["wallet.payout", "wallet.approve"];
  return apiPermissions("POST", `/api/platform/wallet/accounts/self/actions/${action}`);
}
