import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const web = path.join(root, "apps", "web");
const write = process.argv.includes("--write");
const check = process.argv.includes("--check");
const attrs = new Set(["title", "description", "eyebrow", "placeholder", "aria-label", "alt",
  "portalName", "label", "helperText", "emptyMessage", "summary", "caption", "subtitle", "hint", "tooltip", "badgeLabel", "footerNote", "previewBadge", "previewTitle", "previewRoute", "previewService"]);
const catalog = new Map();
const webImports = new Map();
let touched = 0;

function normalize(source) { return source.replace(/\s+/g, " ").trim(); }
function decodeEntities(source) {
  return source.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    if (entity.startsWith("#x")) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return named[entity.toLowerCase()] ?? match;
  });
}
function messageId(source) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(normalize(source))) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `ui.${hash.toString(16).padStart(16, "0")}`;
}
function add(source, file) {
  source = normalize(source);
  if (!/[\p{L}]/u.test(source) || source.length > 10000) return;
  const id = messageId(source);
  const old = catalog.get(id);
  if (old && old.source !== source) throw new Error(`Hash collision: ${id}`);
  if (old) old.locations.add(file);
  else catalog.set(id, { id, source, locations: new Set([file]) });
}
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    if (["node_modules", ".next", "dist", "generated"].includes(item.name) || item.name.startsWith(".next-")) return [];
    const full = path.join(dir, item.name);
    return item.isDirectory() ? files(full) : /\.tsx?$/.test(item.name) && !item.name.endsWith(".d.ts") && !/\.test\.tsx?$/.test(item.name) ? [full] : [];
  });
}
function apiFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) return ["generated", "dist"].includes(item.name) ? [] : apiFiles(full);
    return item.name.endsWith(".ts") && !item.name.endsWith(".test.ts") ? [full] : [];
  });
}
function tagName(node) {
  if (node.type === "JSXElement") return node.openingElement.name.name;
  return "";
}
function componentFunction(node) {
  for (let current = parents.get(node); current; current = parents.get(current)) {
    if (current.type === "FunctionDeclaration" && current.id && /^[A-Z]/.test(current.id.name) && current.body) return current;
    const parent = parents.get(current);
    if (["ArrowFunctionExpression", "FunctionExpression"].includes(current.type) && current.body.type === "BlockStatement" &&
      parent?.type === "VariableDeclarator" && parent.id.type === "Identifier" && /^[A-Z]/.test(parent.id.name)) return current;
  }
  return null;
}

function isRenderedString(node) {
  let child = node;
  for (let parent = parents.get(child); parent; parent = parents.get(parent)) {
    if (parent.type === "JSXExpressionContainer") return parents.get(parent)?.type !== "JSXAttribute";
    if (parent.type === "ConditionalExpression" && (parent.consequent === child || parent.alternate === child) ||
      parent.type === "LogicalExpression" && parent.right === child ||
      parent.type === "ParenthesizedExpression" || parent.type === "TSAsExpression") {
      child = parent;
      continue;
    }
    return false;
  }
  return false;
}
function displayAttribute(node) {
  let child = node;
  for (let parent = parents.get(child); parent; parent = parents.get(parent)) {
    if (parent.type === "JSXExpressionContainer") {
      const attribute = parents.get(parent);
      return attribute?.type === "JSXAttribute" && attrs.has(attribute.name?.name);
    }
    if ((parent.type === "ConditionalExpression" && [parent.consequent, parent.alternate].includes(child)) ||
      (parent.type === "LogicalExpression" && parent.right === child) || ["TSAsExpression", "ParenthesizedExpression"].includes(parent.type)) { child = parent; continue; }
    return false;
  }
  return false;
}

function templateSource(node) {
  return node.quasis.map((part, index) => (part.value.cooked ?? part.value.raw) +
    (index < node.expressions.length ? `{value${index}}` : "")).join("");
}
function addDisplayBranch(node, file) {
  if (node?.type === "StringLiteral") add(node.value, file);
  else if (node?.type === "TemplateLiteral") add(templateSource(node), file);
  else if (node?.type === "ConditionalExpression") {
    addDisplayBranch(node.consequent, file); addDisplayBranch(node.alternate, file);
  } else if (node?.type === "LogicalExpression") addDisplayBranch(node.right, file);
}

const parents = new WeakMap();

// Authentication responses come from the installed library, outside our application sources.
const authRequire = createRequire(path.join(web, "package.json"));
const authErrors = await import(pathToFileURL(authRequire.resolve("better-auth")).href);
for (const error of Object.values(authErrors.BASE_ERROR_CODES ?? {})) {
  const message = typeof error === "string" ? error : error.message;
  if (typeof message === "string") add(message, "dependency:better-auth");
}
const twoFactorErrors = await import(pathToFileURL(authRequire.resolve("better-auth/plugins/two-factor")).href);
for (const error of Object.values(twoFactorErrors.TWO_FACTOR_ERROR_CODES ?? {})) {
  const message = typeof error === "string" ? error : error.message;
  if (typeof message === "string") add(message, "dependency:better-auth/two-factor");
}

const accessCopy = await import(pathToFileURL(path.join(root, "packages/access/dist/index.js")).href);
for (const permission of accessCopy.permissionCatalog) {
  add(permission.group, "shared:access-permissions");
  add(permission.label, "shared:access-permissions");
}
for (const label of ["Booking User", "Finance User", "Tours User", "Read-only User", "Pending", "Accepted", "Revoked", "Expired", "Setup pending", "Active", "Suspended", "Affected users", "Pending invitations", "Selected permissions", "Permissions added", "Permissions removed", "Required permissions included automatically", "Team accounts", "Custom roles", "Workspace"]) add(label, "shared:access-labels");

const photoCreditsPath = "apps/api/assets/tour-photo-credits.json";
for (const credit of JSON.parse(fs.readFileSync(path.join(root, photoCreditsPath), "utf8"))) {
  add(credit.caption, "apps/web/app/(public)/photo-credits/page.tsx");
}

const statementKpiDescriptors = [
  "{count} booking charge(s)",
  "{count} cancellation charge(s)",
  "{count} cash collection(s) from guests",
  "{count} direct bank payment(s) received",
  "{count} transfer(s) between Wallet and Statement",
  "{count} manual accounting adjustment(s)",
  "{count} reversed entry(ies)",
  "Reconciliation adjustment ({reason})",
  "Tour Bookings",
  "Cancellations",
  "Guest Collections",
  "Bank Payments",
  "Wallet Transfers",
  "Adjustments",
  "Reversals",
  "Reconciliation Adjustment",
  "Starting Balance",
  "Balance Due",
  "Due from Partner",
  "Credit",
  "Zero Balance",
  "Outstanding balance at the start of this period.",
  "Outstanding balance partner owed at the start of this period.",
  "Credit balance in your favor at the start of this period.",
  "Credit balance owed to partner at the start of this period.",
  "Account had a zero balance at the start of this period.",
  "Period Activity",
  "Charges Added",
  "Payments / Credits",
  "No Change",
  "Total new charges added {amount} this period.",
  "Payments and collections reduced the balance by {amount}.",
  "No net change across this period's activity.",
  "Ending Balance",
  "Amount Due",
  "Account Credit",
  "Partner Credit",
  "Fully Settled",
  "Total balance due for settlement for this period.",
  "Total balance owed by partner for settlement for this period.",
  "Credit balance in your favor for this period.",
  "Credit balance owed to partner for this period.",
  "All charges, payments, and movements balanced to zero.",
  "*Reconciled closing balance reflecting verified audit correction.",
  "Please arrange bank transfer for the ending balance by your payment deadline.",
  "Partner has an outstanding ending balance for this period.",
  "Credit balance can be transferred to Wallet once cleared.",
  "Commercial credit owed to partner for this period.",
  "Zero balance remaining for this statement period."
];
for (const s of statementKpiDescriptors) add(s, "shared:statement-kpi");

const financeKpiDescriptors = [
  "Reviews Pending",
  "Balance: 0.00",
  "Balance is zero, but {count} tour review(s) are still in progress.",
  "All completed tours and payments are fully settled.",
  "REVIEWS PENDING",
  "ZERO",
  "No open balance.",
  "Account Standing",
  "Clean",
  "No open tour charges or overdue balance.",
  "Partially Overdue",
  "Total balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.",
  "Money You Owe",
  "PARTIALLY OVERDUE",
  "{overdue} is overdue past deadline. The remaining {withinTerms} is within agreed payment terms.",
  "*Payments are recorded after bank verification by platform staff.",
  "Overdue Amount",
  "OVERDUE",
  "Past agreed payment deadline. Please settle immediately.",
  "Within Agreed Terms",
  "WITHIN TERMS",
  "Payment scheduled according to agreed payment terms.",
  "Payment Overdue",
  "Payment Due Today",
  "Not Overdue",
  "Payment is overdue by {days} days past the agreed deadline.",
  "Payment is past the agreed deadline.",
  "Payment is due today. Please arrange a bank transfer.",
  "Balance is within agreed payment terms (not overdue).",
  "DUE TODAY",
  "NOT OVERDUE",
  "Overdue by {days} days past payment deadline.",
  "Entire balance is past agreed payment deadline.",
  "Payment is due today ({dueNow}).",
  "Within agreed payment terms. Not overdue.",
  "Partner balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.",
  "Partner Owes Us",
  "*Settled when verified bank payment is recorded.",
  "Past agreed payment deadline.",
  "Scheduled within agreed payment terms.",
  "Partner Overdue",
  "Due Today",
  "Partner is overdue by {days} days past agreed deadline.",
  "Partner is past the agreed deadline.",
  "Payment is due today from partner.",
  "Partner balance is within agreed payment terms (not overdue).",
  "Overdue by {days} days past deadline.",
  "Payment due today ({dueNow}).",
  "Credit in Your Favor",
  "Credit balance calculated from verified bookings and settlements.",
  "CREDIT",
  "Credit balance on your account. Can be applied to future tours or paid out once cleared.*",
  "*Subject to account verification, clearance periods, and bank transfer limits.",
  "Available Credit",
  "CLEARED",
  "Cleared credit you can move to Wallet for bookings or bank payout.",
  "Pending Clearance",
  "HELD",
  "Credit temporarily held during routine tour review or open dispute.",
  "We Owe Partner",
  "Commercial credit owed to partner on the platform.",
  "Credit balance on partner's account.",
  "*Eligible credit can be paid out or transferred to partner wallet.",
  "Eligible for Payout or Transfer",
  "Cleared credit eligible for bank payout or Wallet transfer.",
  "Total Unpaid Commercial Balances",
  "Net unpaid receivables across all partner agencies",
  "Agencies with Open Balances",
  "{count} agencies currently have open tour balances.",
  "Total Credits Owed to Partners",
  "Credit balances owed to partners across the platform.",
  "Wallets Below Zero",
  "Monitor partner agencies with negative Wallet balances linked to operated tours and dispatch balance reminders.",
  "Total Wallet Deficit:",
  "Total negative cash balance owed across partner wallets.",
  "Agencies in Deficit",
  "Earliest Tour Operated:",
  "Earliest tour date linked to an unrecovered wallet deficit.",
  "Deficit Owed",
  "No Negative Wallet Balances",
  "All partner agency wallets are currently in good standing with zero or positive funds."
];
for (const s of financeKpiDescriptors) add(s, "shared:finance-kpi");

const walletKpiDescriptors = [
  "Partner's Spendable Money",
  "Money You Can Spend",
  "Available for new tour bookings and payout requests.",
  "Available for your tour bookings and withdrawals.",
  "Partner Wallet Below Zero",
  "Wallet Below Zero",
  "ACTION REQUIRED",
  "Top up to clear this deficit and restore active wallet balance.",
  "Money on Hold",
  "LOCKED",
  "Reserved for upcoming tours and pending payouts.",
  "Tour Profits",
  "Credited",
  "Already applied to your balance.",
  "SPENDING PAUSED",
  "Wallet spending and payouts are temporarily paused by platform safety control.",
  "Total Wallet Balance",
  "Total wallet balance (Available + On Hold).",
  "All wallet cash is locked for holds.",
  "Locked for confirmed upcoming tours.",
  "Funds Needed for Holds",
  "TOP-UP NEEDED",
  "Your wallet has {total} USD, but {reserved} USD is on hold for tours. Add {needed} USD to fully secure your holds.",
  "Total Wallet Cash: {total} USD (less than active holds)",
  "Partner wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*",
  "Your wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*",
  "*Subject to account safety status, hold requirements, and booking rules.",
  "Total Wallet Balance: {total} USD (no active holds)"
];
for (const s of walletKpiDescriptors) add(s, "shared:wallet-kpi");

const auditDisplayFallbacks = [
  "Financial movement recorded",
  "Security activity recorded",
  "Communications activity recorded",
  "Localization activity recorded",
  "Tour configuration updated",
  "Statement activity recorded",
  "Dispute activity recorded",
  "Partner activity recorded",
  "Platform activity recorded"
];
for (const s of auditDisplayFallbacks) add(s, "shared:audit-display");

for (const absolute of [...files(web), ...apiFiles(path.join(root, "apps", "api", "src"))]) {
  const relative = path.relative(root, absolute).replaceAll("\\", "/");
  const original = fs.readFileSync(absolute, "utf8");
  const sourceFile = parse(original, { sourceType: "module", plugins: ["typescript", "jsx"] });
  const imports = relative.startsWith("apps/web/") ? new Set() : null;
  if (imports) {
    webImports.set(relative, imports);
    for (const statement of sourceFile.program.body) {
      if (statement.source && statement.importKind !== "type" && statement.exportKind !== "type") imports.add(statement.source.value);
    }
  }
  const isClient = /^\s*["']use client["'];/.test(original);
  const edits = [];
  const hookBodies = new Set();
  let needsT = false;
  let needsHook = false;
  function replace(start, end, value) { edits.push({ start, end, value }); }
  function requireHook(owner) {
    if (!original.slice(owner.body.start, owner.body.end).includes("const translateUi = useT()")) {
      hookBodies.add(owner.body.start + 1);
      needsHook = true;
    }
  }

  function visit(node, skipText = false) {
    const tag = tagName(node);
    const skip = skipText || ["T", "script", "style", "pre", "code", "svg"].includes(tag);
    if (node.type === "JSXText" && !skip) {
      const raw = node.value;
      const source = normalize(decodeEntities(raw));
      if (/[\p{L}]/u.test(source)) {
        if (write) {
          const before = !raw.includes("\n") && /^\s/.test(raw) ? '{" "}' : "";
          const after = !raw.includes("\n") && /\s$/.test(raw) ? '{" "}' : "";
          replace(node.start, node.end, `${before}<T source={${JSON.stringify(source)}} />${after}`);
          needsT = true;
        }
        add(source, relative);
      }
    }
    if (node.type === "StringLiteral" && !skip && isRenderedString(node) && /[\p{L}]/u.test(node.value)) {
      add(node.value, relative);
      if (write) {
        replace(node.start, node.end, `<T source={${JSON.stringify(node.value)}} />`);
        needsT = true;
      }
    }
    if (node.type === "TemplateLiteral" && !skip && isRenderedString(node)) {
      const source = templateSource(node);
      if (/[\p{L}]/u.test(source)) {
        add(source, relative);
        if (write) {
          const values = node.expressions.map((expression, index) =>
            `value${index}: (${original.slice(expression.start, expression.end)})`).join(", ");
          replace(node.start, node.end, `<T source={${JSON.stringify(normalize(source))}}${values ? ` values={{ ${values} }}` : ""} />`);
          needsT = true;
        }
      }
    }
    if (["StringLiteral", "TemplateLiteral"].includes(node.type) && !skip && displayAttribute(node)) {
      const source = node.type === "StringLiteral" ? node.value : templateSource(node);
      add(source, relative);
      const owner = componentFunction(node);
      if (write && isClient && owner && /[\p{L}]/u.test(source)) {
        const values = node.type === "TemplateLiteral" ? node.expressions.map((expression, index) =>
          `value${index}: String(${original.slice(expression.start, expression.end)})`).join(", ") : "";
        replace(node.start, node.end, `translateUi(${JSON.stringify(normalize(source))}${values ? `, { ${values} }` : ""})`);
        requireHook(owner);
      }
    }
    if (node.type === "JSXExpressionContainer" && node.expression?.type === "Identifier" &&
      /(?:error|notice|message|success|warning)$/i.test(node.expression.name) &&
      parents.get(node)?.type === "JSXElement" && isClient) {
      const owner = componentFunction(node);
      if (owner && write) {
        replace(node.expression.start, node.expression.end, `translateUi(String(${node.expression.name} ?? ""))`);
        requireHook(owner);
      }
    }
    if (node.type === "JSXAttribute" && attrs.has(node.name.name) && node.value?.type === "StringLiteral") {
      const source = normalize(node.value.value);
      if (/[\p{L}]/u.test(source)) {
        const owner = componentFunction(node);
        if (isClient && owner) {
          if (write) {
            replace(node.value.start, node.value.end,
              `{translateUi(${JSON.stringify(source)})}`);
            requireHook(owner);
          }
          add(source, relative);
        } else {
          add(source, relative);
        }
      }
    }
    if (node.type === "JSXAttribute" && node.name.name === "source" && parents.get(node)?.name?.name === "T") {
      if (node.value?.type === "StringLiteral") add(node.value.value, relative);
      if (node.value?.type === "JSXExpressionContainer") addDisplayBranch(node.value.expression, relative);
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier" &&
      ["t", "translateUi"].includes(node.callee.name)) {
      addDisplayBranch(node.arguments[0], relative);
      if (node.arguments[0]?.type === "MemberExpression" && node.arguments[0].object?.type === "ObjectExpression") {
        for (const property of node.arguments[0].object.properties) if (property.value?.type === "StringLiteral") add(property.value.value, relative);
      }
    }
    // Wallet helpers keep error codes separate from displayed messages. Include
    // their copy in downloadable catalogs, including operational notifications.
    if (relative.includes("/wallet/") && ["CallExpression", "NewExpression"].includes(node.type)) {
      if (["fail", "WalletError"].includes(node.callee?.name)) addDisplayBranch(node.arguments[1], relative);
      if (node.callee?.name === "notify") for (const value of node.arguments.slice(3, 5)) addDisplayBranch(value, relative);
      if (node.callee?.name === "reserve") addDisplayBranch(node.arguments[6], relative);
      if (node.callee?.name === "recoverFunds") addDisplayBranch(node.arguments[5], relative);
      if (node.callee?.name === "event") addDisplayBranch(node.arguments[6], relative);
    }
    if (node.type === "NewExpression" && node.callee?.name === "AccessError") addDisplayBranch(node.arguments[1], relative);
    if (node.type === "CallExpression" && node.callee.type === "Identifier" &&
      node.callee.name === "localizedMetadata") {
      for (const argument of node.arguments.slice(0, 2)) {
        if (argument?.type === "StringLiteral") add(argument.value, relative);
      }
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier" &&
      node.callee.name === "translateServer" && node.arguments[0]?.type === "StringLiteral") {
      add(node.arguments[0].value, relative);
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "requestErrorMessage") {
      addDisplayBranch(node.arguments[1], relative);
    }
    if ((node.type === "CallExpression" || node.type === "NewExpression") && node.callee?.type === "Identifier" &&
      (/^set.*(?:Error|Notice|Message|Success|Warning)$/.test(node.callee.name) ||
        node.callee.name.endsWith("Error") && node.callee.name !== "WalletError") &&
      node.arguments[0]?.type === "StringLiteral") add(node.arguments[0].value, relative);
    if ((node.type === "CallExpression" || node.type === "NewExpression") && node.callee?.type === "Identifier" &&
      (/^set.*(?:Error|Notice|Message|Success|Warning)$/.test(node.callee.name) || node.callee.name.endsWith("Error")) &&
      node.arguments[0]?.type === "TemplateLiteral") add(templateSource(node.arguments[0]), relative);
    if (node.type === "CallExpression" && node.callee.type === "Super") {
      if (node.arguments[0]?.type === "StringLiteral") add(node.arguments[0].value, relative);
      if (node.arguments[0]?.type === "TemplateLiteral") add(templateSource(node.arguments[0]), relative);
    }
    if (["StringLiteral", "TemplateLiteral"].includes(node.type)) {
      for (let child = node, parent = parents.get(child); parent; child = parent, parent = parents.get(parent)) {
        if (["CallExpression", "NewExpression"].includes(parent.type)) {
          if (parent.arguments[0] === child && /^set.*(?:Error|Notice|Message|Success|Warning)$/.test(parent.callee?.name ?? "")) {
            add(node.type === "StringLiteral" ? node.value : templateSource(node), relative);
          }
          break;
        }
      }
    }
    if (node.type === "CallExpression" && node.callee?.type === "Identifier" &&
      ["sendLocalizedTransactionalEmail", "prepareLocalizedTransactionalEmail"].includes(node.callee.name)) {
      for (const argument of node.arguments.slice(2, 4)) {
        addDisplayBranch(argument, relative);
      }
    }
    if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "notifyBookingEvent") {
      addDisplayBranch(node.arguments[3], relative);
      const body = node.arguments[5];
      if (body?.type === "ObjectExpression") for (const property of body.properties) if (property.type === "ObjectProperty" && property.key?.name === "source") addDisplayBranch(property.value, relative);
    }
    if (node.type === "ObjectProperty" && node.value?.type === "StringLiteral") {
      if (relative.includes("/wallet/") && node.key?.name === "reason") add(node.value.value, relative);
      if (/^[A-Z][A-Z_]*$/.test(node.key?.name ?? "") && /[a-z]/.test(node.value.value)) add(node.value.value, relative);
      const isWalletFieldName = relative.endsWith("wallet-action-form.tsx") && node.key?.name === "name" && parents.get(node)?.properties?.some(property => property.key?.name === "label");
      const isAlertBadgeStyle = relative.endsWith("form-alert.tsx") && node.key?.name === "badge";
      if (!isWalletFieldName && !isAlertBadgeStyle && !["asc", "desc"].includes(node.value.value) && ["label", "pluralLabel", "shortTitle", "description", "title", "subtitle", "helperText", "emptyMessage", "message", "userTitle", "userDescription", "name", "badgeLabel", "footerNote", "previewTitle", "previewBadge", "previewRoute", "previewService", "summary", "categoryLabel", "desc", "badge"].includes(node.key?.name)) {
        add(node.value.value, relative);
      }
      for (let parent = parents.get(node); parent; parent = parents.get(parent)) {
        if (parent.type === "VariableDeclarator" &&
          (["navigationSections", "partnerNavigationSections", "wizardSteps"].includes(parent.id?.name) &&
            ["title", "label", "description"].includes(node.key?.name) ||
            ["pickupLabels", "capacityLabels", "labels", "auditFieldLabels", "auditTitles", "auditOutcomes", "auditCategories", "auditRecordTypes"].includes(parent.id?.name) || relative.includes("wallet") && ["titles", "statusLabels", "actionLabels"].includes(parent.id?.name))) {
          add(node.value.value, relative);
          break;
        }
      }
    }
    if (node.type === "CallExpression" && node.callee?.name === "emailCopy" && node.arguments[0]?.type === "StringLiteral") add(node.arguments[0].value, relative);
    if (node.type === "CallExpression" && node.callee?.object?.name === "Object" && node.callee?.property?.name === "assign" && ["auditFieldLabels", "auditTitles"].includes(node.arguments?.[0]?.name)) for (const prop of node.arguments[1]?.properties ?? []) if (prop.value?.type === "StringLiteral") add(prop.value.value, relative);
    if (node.type === "AssignmentPattern" && node.right?.type === "StringLiteral" && attrs.has(node.left?.name)) add(node.right.value, relative);
    if (node.type === "ObjectProperty" && node.value?.type === "TemplateLiteral" &&
      ["message", "label", "title", "description", "userTitle", "userDescription"].includes(node.key?.name)) add(templateSource(node.value), relative);
    if (node.type === "StringLiteral" && parents.get(node)?.type === "ArrayExpression") {
      // Display choices stored as string arrays rather than objects with a label property.
      const source = node.value;
      if (/^[A-Z0-9][\p{L}\p{N} &()/'.,+–—-]*$/u.test(source) && /[a-z]/.test(source)) add(source, relative);
    }
    if (["StringLiteral", "TemplateLiteral"].includes(node.type) && parents.get(node)?.type === "ReturnStatement") {
      for (let owner = parents.get(node); owner; owner = parents.get(owner)) {
        if (owner.type === "FunctionDeclaration") {
          if (/formatStatus|formatLabel|formatEnum|formatDuration|formatPickupMode|describe|humanize|labelFor|statusLabel|roleLabel|pickupLabel|capacityLabel/.test(owner.id?.name ?? "")) add(node.type === "StringLiteral" ? node.value : templateSource(node), relative);
          break;
        }
      }
    }
    if (imports && node.type === "CallExpression" && node.callee.type === "Import" && node.arguments[0]?.type === "StringLiteral") imports.add(node.arguments[0].value);
    for (const [key, value] of Object.entries(node)) {
      if (["loc", "leadingComments", "trailingComments", "innerComments", "extra", "tokens", "comments"].includes(key)) continue;
      if (Array.isArray(value)) for (const child of value) {
        if (child && typeof child === "object" && typeof child.type === "string") { parents.set(child, node); visit(child, skip); }
      }
      else if (value && typeof value === "object" && typeof value.type === "string") { parents.set(value, node); visit(value, skip); }
    }
  }
  visit(sourceFile);

  if (write && edits.length) {
    for (const pos of hookBodies) replace(pos, pos, "\n  const translateUi = useT();");
    const providerImports = [...original.matchAll(/import\s*\{([^}]+)\}\s*from\s*["'](?:@\/components\/|\.\.?\/)localization-provider["']/g)];
    const imported = new Set(providerImports
      .flatMap((match) => match[1].split(",").map((name) => name.trim())));
    if (relative === "apps/web/components/localization-provider.tsx") {
      imported.add("T"); imported.add("useT");
    }
    const imports = [needsT && "T", needsHook && "useT"].filter((name) => name && !imported.has(name)).join(", ");
    if (imports) {
      if (providerImports[0]) {
        const offset = providerImports[0].index + providerImports[0][0].indexOf("{") + 1;
        replace(offset, offset, ` ${imports},`);
      } else {
        const offset = isClient ? original.indexOf(";", original.search(/["']use client["']/)) + 1 : 0;
        replace(offset, offset, `\nimport { ${imports} } from "@/components/localization-provider";\n`);
      }
    }
    edits.sort((a, b) => b.start - a.start || b.end - a.end);
    let next = original;
    for (const edit of edits) next = next.slice(0, edit.start) + edit.value + next.slice(edit.end);
    if (next !== original) { fs.writeFileSync(absolute, next); touched++; }
  }
}

// Retain copy used by historical guide-assignment notifications and transactional email badges/copy.
for (const msg of [
  "Tour guide assignment updated",
  "BOOKING NOTICE",
  "PICKUP DISPATCH",
  "Booking {reference} has been confirmed and is ready for tour service.",
]) add(msg, "apps/api/src/modules/bookings/booking-notifications.ts");
// These shared recovery messages are composed dynamically before rendering.
add("{message} Support reference: {id}", "apps/web/lib/api-fetch.ts");
add("Your change was saved, but the latest details could not be loaded. Reload the latest details before making another change.", "apps/web/lib/saved-refresh.ts");
// Dynamic statement KPI & breakdown strings resolved at runtime from packages/access
for (const k of [
  "Tour Bookings", "{count} booking charge(s)", "Cancellations", "{count} cancellation charge(s)",
  "Guest Collections", "{count} cash collection(s) from guests", "Bank Payments", "{count} direct bank payment(s) received",
  "Wallet Transfers", "{count} transfer(s) between Wallet and Statement", "{count} reversed entry(ies)",
  "Reconciliation Adjustment", "Reconciliation adjustment ({reason})", "Due from Partner", "Balance Due",
  "Outstanding balance at the start of this period.", "Outstanding balance partner owed at the start of this period.",
  "Credit balance in your favor at the start of this period.", "Credit balance owed to partner at the start of this period.",
  "Account had a zero balance at the start of this period.", "Charges Added", "Payments / Credits",
  "Total new charges added {amount} this period.", "Payments and collections reduced the balance by {amount}.",
  "No net change across this period's activity.", "Amount Due", "Account Credit", "Partner Credit", "Fully Settled",
  "Total balance due for settlement for this period.", "Total balance owed by partner for settlement for this period.",
  "Credit balance in your favor for this period.", "Credit balance owed to partner for this period.",
  "All charges, payments, and movements balanced to zero.", "*Reconciled closing balance reflecting verified audit correction.",
  "Please arrange bank transfer for the ending balance by your payment deadline.",
  "Partner has an outstanding ending balance for this period.", "Credit balance can be transferred to Wallet once cleared.",
  "Commercial credit owed to partner for this period.", "Zero balance remaining for this statement period."
]) {
  add(k, "packages/access/src/statement-kpi.ts");
}
const entries = [...catalog.values()].sort((a, b) => a.source.localeCompare(b.source)).map((entry) => ({
  id: entry.id, source: entry.source, locations: [...entry.locations].sort(),
}));
const generated = `import type { UiCatalogEntry } from "./index.js";\n\n// Generated by scripts/localization-sync.mjs. Do not edit individual entries by hand.\nexport const uiCatalog: readonly UiCatalogEntry[] = ${JSON.stringify(entries, null, 2)};\n`;
const target = path.join(root, "packages", "localization", "src", "catalog.ts");
if (check) {
  if (fs.readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== generated) {
    console.error("Localization catalog is stale. Run pnpm i18n:sync.");
    process.exitCode = 1;
  }
} else fs.writeFileSync(target, generated);

// Route templates and local imports determine which translations the initial render can use.
const messageFiles = new Set(entries.flatMap(entry => entry.locations));
const routeSources = {};
for (const file of [...webImports.keys()].filter(name => /^apps\/web\/app\/(?:.*\/)?page\.tsx$/.test(name)).sort()) {
  const segments = file.slice("apps/web/app/".length).split("/").slice(0, -1);
  const route = "/" + segments.filter(segment => !segment.startsWith("(")).join("/");
  const visited = new Set();
  function visitDependency(name) {
    if (visited.has(name) || !webImports.has(name)) return;
    visited.add(name);
    for (const specifier of webImports.get(name)) {
      const base = specifier.startsWith("@/") ? `apps/web/${specifier.slice(2)}` : specifier.startsWith(".") ? path.posix.join(path.posix.dirname(name), specifier) : null;
      if (!base) continue;
      const stem = base.replace(/\.(?:js|jsx|ts|tsx)$/, "");
      for (const dependency of [base, `${stem}.tsx`, `${stem}.ts`, `${stem}/index.tsx`, `${stem}/index.ts`]) {
        if (webImports.has(dependency)) { visitDependency(dependency); break; }
      }
    }
  }
  visitDependency(file);
  for (let i = 0; i <= segments.length; i++) {
    const directory = ["apps/web/app", ...segments.slice(0, i)].join("/");
    for (const special of ["layout", "loading", "error", "template", "not-found"]) visitDependency(`${directory}/${special}.tsx`);
  }
  if (Object.hasOwn(routeSources, route)) throw new Error(`Duplicate localization route ${route}`);
  routeSources[route] = [...visited].filter(name => messageFiles.has(name)).sort();
}
const routeTarget = path.join(web, "lib", "localization-route-sources.ts");
const routeContents = `// Generated by scripts/localization-sync.mjs.\nexport const localizationRouteSources: Readonly<Record<string, readonly string[]>> = {\n${Object.entries(routeSources).map(([route, locations]) => `  ${JSON.stringify(route)}: ${JSON.stringify(locations)},`).join("\n")}\n};\n`;
if (check) {
  if (!fs.existsSync(routeTarget) || fs.readFileSync(routeTarget, "utf8").replaceAll("\r\n", "\n") !== routeContents) {
    console.error("Localization route sources are stale. Run pnpm i18n:sync.");
    process.exitCode = 1;
  }
} else fs.writeFileSync(routeTarget, routeContents);
console.log(`${entries.length} interface messages, ${touched} files updated.`);
