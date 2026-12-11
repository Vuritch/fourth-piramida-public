import { createHash } from "node:crypto";
import { databaseSchemaSql as schema } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { withSearchBudget, querySearchRows, SearchBusyError } from "./search-budget.js";
import { temporaryDatabaseFailure } from "../../operational-error.js";
import { hasPermission, pagePermission, searchKinds, searchPermissions, workspaceSearchPages, type SearchKind, type SearchResult } from "@fourth-piramida/access";
export type { SearchKind, SearchResult } from "@fourth-piramida/access";

type Cursor = { v: 1; query: string; rank: number; kind: SearchKind; source: string; id: string };
type SearchPaging = { limit: number; cursor: string | null; kind: SearchKind | "ALL" };
type SearchRow = { kind: SearchKind; source: string; id: string; title: string; subtitle: string; href: string; context: string; rank: number };
export class SearchValidationError extends Error {}
const pendingSearches = new Map<string, Promise<readonly SearchResult[] | { items: readonly SearchResult[]; nextCursor: string | null; availableKinds: readonly SearchKind[] }>>();
export function normalizeSearch(value: string) {
  return value.normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - (digit <= "\u0669" ? 0x660 : 0x6f0))).trim().replace(/\s+/g, " ").toLowerCase();
}
function readCursor(token: SearchPaging["cursor"], query: string): Cursor | null {
  if (!token) return null;
  try {
    if (typeof token !== "string" || token.length > 2048) throw new Error();
    const cursor: Cursor = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (cursor.v !== 1 || cursor.query !== query || !Number.isInteger(cursor.rank) || cursor.rank < 0 || cursor.rank > 3 || !searchKinds.includes(cursor.kind) || typeof cursor.source !== "string" || cursor.source.length > 40 || typeof cursor.id !== "string" || cursor.id.length > 100) throw new Error();
    return cursor;
  } catch { throw new SearchValidationError("This search page expired. Start the search again."); }
}
function snippet(context: string, query: string) {
  const text = context.replace(/\s+/g, " ").trim();
  const first = query.split(" ").find(term => text.toLowerCase().includes(term));
  const offset = Math.max(0, first ? text.toLowerCase().indexOf(first) - 45 : 0);
  return ((offset ? "…" : "") + text.slice(offset, offset + 220) + (text.length > offset + 220 ? "…" : "")).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_match,year,month,day) => [day,month,year].join("-"));
}

export class SearchService {
  search(raw: string, scopePartnerCompanyId: string | null): Promise<readonly SearchResult[]>;
  search(raw: string, scopePartnerCompanyId: string | null, paging: SearchPaging): Promise<{ items: readonly SearchResult[]; nextCursor: string | null; availableKinds: readonly SearchKind[] }>;
  async search(raw: string, scopePartnerCompanyId: string | null, paging?: SearchPaging): Promise<readonly SearchResult[] | { items: readonly SearchResult[]; nextCursor: string | null; availableKinds: readonly SearchKind[] }> {
    const q = normalizeSearch(raw);
    const reference = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(q) || /^fp-[a-z0-9]+(?:-[a-z0-9]+)+$/.test(q);
    const access = requestAccess.getStore();
    const key = JSON.stringify([q, scopePartnerCompanyId, paging, access && { ...access, permissions: [...access.permissions].sort() }]);
    const shareable = !access || access.owner || access.bookingScope === "ALL";
    const prior = shareable ? pendingSearches.get(key) : undefined; if (prior) return prior;
    const work = withSearchBudget(() => this.execute(raw, scopePartnerCompanyId, paging), reference).catch(error => {
      if (temporaryDatabaseFailure(error)) throw new SearchBusyError();
      throw error;
    });
    // Only share work in progress. No completed response survives a permission,
    // company, account or booking-assignment change on a subsequent request.
    if (shareable && pendingSearches.size < 128) pendingSearches.set(key, work);
    try { return await work; } finally { if (pendingSearches.get(key) === work) pendingSearches.delete(key); }
  }
  private async execute(raw: string, scopePartnerCompanyId: string | null, paging?: SearchPaging): Promise<readonly SearchResult[] | { items: readonly SearchResult[]; nextCursor: string | null; availableKinds: readonly SearchKind[] }> {
    const q = normalizeSearch(raw);
    if (!q || q.length > 100) throw new SearchValidationError("Search for 1 to 100 characters.");
    const access = requestAccess.getStore();
    const company = access?.partnerCompanyId ?? scopePartnerCompanyId;
    const partner = Boolean(company);
    const assigned = access?.bookingScope === "ASSIGNED" && !access.owner;
    const can = (permission: string) => !access || (permission === "OWNER" ? access.owner : !permission || hasPermission(access, permission));
    const availableKinds = searchKinds.filter(kind => can(searchPermissions[kind]) && !(partner && kind === "PARTNER") && !(assigned && ["PARTNER", "STATEMENT", "LEDGER_ENTRY", "WALLET", "USER"].includes(kind)));
    if (!availableKinds.includes("PAYMENT_REFERENCE") && can("collections.view")) availableKinds.push("PAYMENT_REFERENCE");
    const kind = paging?.kind ?? "ALL";
    const fingerprint = createHash("sha256").update(JSON.stringify([q, kind, company, access?.userId, access?.owner, access?.workspace, assigned, access?.permissions.slice().sort()])).digest("hex");
    const cursor = readCursor(paging?.cursor ?? null, fingerprint);
    if (cursor?.kind === "BOOKING" && (cursor.source !== "booking" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.id)))
      throw new SearchValidationError("This search page expired. Start the search again.");
    const values: unknown[] = [];
    const bind = (value: unknown, type = "text") => { values.push(value); return `$${values.length}::${type}`; };
    const query = bind(q), terms = q.split(" ");
    const wanted = (value: SearchKind) => availableKinds.includes(value) && (kind === "ALL" || kind === value);
    const tenant = (alias: string) => company ? `${alias}.partner_company_id = ${bind(company, "uuid")}` : "TRUE";
    // Raw SQL bypasses Prisma's scope extension: every record provider below must
    // apply tenant/assignment predicates before ranking and pagination.
    const bookingScope = (alias: string) => `${tenant(alias)}${assigned ? ` AND EXISTS (SELECT 1 FROM ${schema}.booking_staff_assignments a WHERE a.booking_id = ${alias}.id AND a.user_id = ${bind(access!.userId, "uuid")})` : ""}`;
    const childScope = (alias: string) => `${tenant(alias)}${assigned ? ` AND EXISTS (SELECT 1 FROM ${schema}.bookings sb WHERE sb.id = ${alias}.booking_id AND ${bookingScope("sb")})` : ""}`;
    const bbase = partner ? "/partner/bookings" : "/bookings", fbase = partner ? "/partner/finance" : "/finance";
    const uuidQuery = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(q);
    if (paging && !cursor && wanted("BOOKING") && (uuidQuery || /^fp-[a-z0-9]+(?:-[a-z0-9]+)+$/.test(q))) {
      const exact = `lower(btrim(b.official_reference))=${query} OR lower(btrim(b.partner_reference))=${query}${uuidQuery ? ` OR b.id=${bind(q,"uuid")}` : ""}`;
      const exactSql = `SELECT 'BOOKING'::text kind,'booking'::text source,b.id::text id,0::int rank,
        coalesce(b.official_reference,'Draft '||left(b.id::text,8)) title,
        concat_ws(' · ',b.lead_guest_name,p.name,replace(b.approval_status::text,'_',' '),to_char(b.service_date,'DD-MM-YYYY')) subtitle,
        '${bbase}?'||CASE WHEN b.approval_status IN ('DRAFT','CHANGES_REQUESTED') THEN 'draftId=' ELSE 'bookingId=' END||b.id::text href,
        concat_ws(' · ',b.partner_reference,pc.legal_name,pc.display_name) context
        FROM ${schema}.bookings b LEFT JOIN ${schema}.products p ON p.id=b.product_id JOIN ${schema}.partner_companies pc ON pc.id=b.partner_company_id
        WHERE (${bookingScope("b")}) AND (${exact}) ORDER BY b.id LIMIT ${bind(paging.limit+1,"int")}`;
      const hits = await querySearchRows<SearchRow[]>(exactSql, values);
      if (hits.length) {
        const page = hits.slice(0,paging.limit), last = page.at(-1)!;
        return { items: page.map(({rank:_rank,context,...row})=>({...row,...(terms.every(term=>`${row.title} ${row.subtitle}`.toLowerCase().includes(term))?{}:{snippet:snippet(context,q)})})), availableKinds,
          // Continue through the ordinary ranked search on demand so an exact
          // match never hides other booking, page or business-record matches.
          nextCursor: Buffer.from(JSON.stringify({v:1,query:fingerprint,rank:0,kind:last.kind,source:last.source,id:last.id} satisfies Cursor)).toString("base64url") };
      }
      // Bindings used only by the fast lookup must not enter the general query.
      values.splice(1);
    }
    const sources: string[] = [];
    // All fragments below are application-owned SQL. Values, patterns and cursors are bound.
    function ledgerContains(term: string, pattern: string) {
      // The ledger subtitle always has an amount and currency joined by this separator.
      if (term === "·") return "TRUE";
      const matches = [
        `l.memo ILIKE ${pattern}`,
        `l.partner_company_id IN (SELECT id FROM ${schema}.partner_companies WHERE legal_name ILIKE ${pattern} OR display_name ILIKE ${pattern})`,
        `(l.booking_id, l.partner_company_id) IN (SELECT id, partner_company_id FROM ${schema}.bookings WHERE official_reference ILIKE ${pattern})`,
        `l.type IN (SELECT value FROM unnest(enum_range(NULL::${schema}.ledger_entry_type)) entry(value) WHERE replace(value::text,'_',' ') ILIKE ${pattern})`,
      ];
      // UUIDs, amounts and currency codes have fixed representations. Skip
      // their casts and text comparisons when a term cannot match them.
      if (/^[a-f0-9-]+$/.test(term)) matches.push(`l.id::text ILIKE ${pattern}`, `l.source_entity_id::text ILIKE ${pattern}`);
      if (/^[0-9.-]+$/.test(term) || "nan".includes(term)) matches.push(`l.signed_amount::text ILIKE ${pattern}`);
      if (term.length <= 3) matches.push(`l.currency_code ILIKE ${pattern}`);
      return `(${matches.join(" OR ")})`;
    }
    function add(type: SearchKind, source: string, from: string, id: string, title: string, subtitle: string, href: string, fields: string[], scope = "TRUE", identifiers: string[] = [id], phone?: string, matchFields?: string[]) {
      if (!wanted(type)) return;
      const searchableFields = matchFields ?? [...new Set([title, subtitle, ...fields])];
      const contains = terms.map(term => {
        const escaped = term.replace(/[\\%_]/g, "\\$&");
        const pattern = bind(`%${escaped}%`);
        if (type === "LEDGER_ENTRY") return ledgerContains(term, pattern);
        const normal = searchableFields.map(field => `${field}::text ILIKE ${pattern}`).join(" OR ");
        const digits = term.replace(/\D/g, "");
        // Booking search documents already contain the canonical phone digits.
        // Match those indexed fields instead of normalizing every booking row.
        const phonePattern = digits.length >= 3 && /^[+\d().-]+$/.test(term) ? bind(`%${digits}%`) : null;
        const phoneMatch = phonePattern && type === "BOOKING" ? ` OR ${searchableFields.map(field => `${field}::text ILIKE ${phonePattern}`).join(" OR ")}`
          : phonePattern && phone ? ` OR regexp_replace(${phone}, '[^0-9]', '', 'g') LIKE ${phonePattern}` : "";
        const related = type === "BOOKING" ? ` OR b.product_id IN (SELECT id FROM ${schema}.products WHERE name ILIKE ${pattern} OR code ILIKE ${pattern})
          OR b.partner_company_id IN (SELECT id FROM ${schema}.partner_companies WHERE legal_name ILIKE ${pattern} OR display_name ILIKE ${pattern})
          OR b.tag_ids && ARRAY(SELECT id FROM ${schema}.booking_tags WHERE label ILIKE ${pattern})` : "";
        return `(${normal}${phoneMatch}${related})`;
      }).join(" AND ");
      const exact = identifiers.map(field => `lower(btrim(coalesce(${field}::text,''))) = ${query}`).join(" OR ");
      const prefix = identifiers.map(field => `starts_with(lower(coalesce(${field}::text,'')), ${query})`).join(" OR ");
      const normalizedReference = type === "BOOKING" ? ` OR lower(b.official_reference) = 'fp-' || ${query} OR lower(b.official_reference) LIKE '%-' || ${query} OR replace(lower(coalesce(b.official_reference,'')),'-','') = replace(${query},'-','')` : "";
      const rank = `CASE WHEN ${exact} THEN 0 WHEN ${prefix}${normalizedReference} THEN 1 WHEN starts_with(lower(coalesce(${title},'')), ${query}) THEN 2 ELSE 3 END::int`;
      if (type === "BOOKING") {
        // Exact hits lead the results; they must not exclude other matches or
        // prevent their discovery on subsequent pages.
        // Rank precise/prefix references separately through their indexes. A
        // broad guest/hotel query can then walk the UUID index and stop at the
        // page boundary instead of calculating and sorting 100,000 ranks.
        const escaped = q.replace(/[\\%_]/g, "\\$&");
        const prefixPattern = bind(`${escaped}%`);
        const referenceCandidate = [`lower(b.official_reference) LIKE ${prefixPattern}`, `lower(b.partner_reference) LIKE ${prefixPattern}`,
          `b.official_reference ILIKE ${bind(`%-${escaped}`)}`, `lower(b.official_reference) = 'fp-' || ${query}`];
        if (/^[a-z0-9-]+$/.test(q)) {
          referenceCandidate.push(`replace(lower(b.official_reference),'-','') LIKE ${prefixPattern}`,
            `replace(lower(b.official_reference),'-','') = ${bind(q.replaceAll("-", ""))}`);
        }
        if (/^[0-9a-f-]+$/.test(q)) referenceCandidate.push(`b.id::text LIKE ${prefixPattern}`);
        if ("draft ".startsWith(q) || q.startsWith("draft ")) referenceCandidate.push(`(b.official_reference IS NULL AND starts_with('draft ' || left(b.id::text,8),${query}))`);
        const pageLimit = bind((paging?.limit ?? 50) + 1, "int");
        const priorityAfter = cursor ? `(rank,'BOOKING'::text,'booking'::text,id::text) > (${bind(cursor.rank,"int")},${bind(cursor.kind)},${bind(cursor.source)},${bind(cursor.id)})` : "TRUE";
        const ordinaryAfter = !cursor || cursor.rank < 3 || cursor.kind < "BOOKING" ? "TRUE"
          : cursor.kind > "BOOKING" ? "FALSE" : `b.id > ${bind(cursor.id,"uuid")}`;
        const candidateFrom = `${schema}.bookings b JOIN ${schema}.booking_search_documents sd ON sd.booking_id=b.id`;
        const candidates = `WITH priority AS MATERIALIZED (
          SELECT b.id,${rank} rank FROM ${candidateFrom} WHERE (${scope}) AND (${referenceCandidate.join(" OR ")}) AND (${contains})
        ), priority_page AS (SELECT id,rank FROM priority WHERE ${priorityAfter} ORDER BY rank,id LIMIT ${pageLimit}),
        ordinary_page AS MATERIALIZED (
          SELECT b.id,3::int rank FROM ${candidateFrom} WHERE (${scope}) AND (${ordinaryAfter}) AND (${contains})
          AND NOT EXISTS (SELECT 1 FROM priority pr WHERE pr.id=b.id) ORDER BY b.id LIMIT ${pageLimit}
        ) SELECT * FROM priority_page UNION ALL SELECT * FROM ordinary_page`;
        sources.push(`SELECT 'BOOKING'::text kind,'booking'::text source,b.id::text id,coalesce(${title},'')::text title,
          coalesce(${subtitle},'')::text subtitle,${href}::text href,concat_ws(' · ',${fields.join(", ")}) context,found.rank
          FROM (${candidates}) found JOIN ${from} ON b.id=found.id`);
      } else sources.push(`SELECT '${type}'::text kind, '${source}'::text source, ${id}::text id, coalesce(${title},'')::text title, coalesce(${subtitle},'')::text subtitle, ${href}::text href, concat_ws(' · ', ${fields.join(", ")}) context,
        ${rank} rank FROM ${from} WHERE (${scope}) AND (${contains})`);
    }
    const partnerNames = ["pc.legal_name", "pc.display_name"];
    const bookingText = partner ? "sd.partner_text" : "sd.platform_text";
    add("BOOKING", "booking", `${schema}.bookings b JOIN ${schema}.booking_search_documents sd ON sd.booking_id=b.id LEFT JOIN ${schema}.products p ON p.id=b.product_id JOIN ${schema}.partner_companies pc ON pc.id=b.partner_company_id`, "b.id",
      "coalesce(b.official_reference, 'Draft ' || left(b.id::text,8))", "concat_ws(' · ', b.lead_guest_name,p.name,replace(b.approval_status::text,'_',' '), to_char(b.service_date,'DD-MM-YYYY'))",
      `'${bbase}?' || CASE WHEN b.approval_status IN ('DRAFT','CHANGES_REQUESTED') THEN 'draftId=' ELSE 'bookingId=' END || b.id::text`,
      [bookingText, "p.name", "p.code", ...partnerNames],
      bookingScope("b"), ["b.id", "b.official_reference", "b.partner_reference", "replace(b.official_reference, '-', '')"], undefined, [bookingText]);
    add("PARTNER", "partner", `${schema}.partner_companies pc`, "pc.id", "coalesce(pc.display_name,pc.legal_name)", "concat_ws(' · ',pc.legal_name,pc.status,pc.city,pc.country)", "'/partners/' || pc.id::text", [...partnerNames,"pc.contact_name","pc.contact_email","pc.contact_phone","pc.country","pc.city","pc.status","pc.id::text", `(SELECT string_agg(pg.name, ' ') FROM ${schema}.partner_groups pg JOIN ${schema}.partner_group_memberships pgm ON pgm.group_id=pg.id WHERE pgm.partner_company_id=pc.id)`], "TRUE", ["pc.id"], "pc.contact_phone");
    const ruleCompany = company ? bind(company,"uuid") : "NULL::uuid";
    const target = `(r.target='PUBLIC' OR r.target='PARTNER' AND r.partner_company_id=${ruleCompany} OR r.target='GROUP' AND EXISTS (SELECT 1 FROM ${schema}.partner_groups g JOIN ${schema}.partner_group_memberships gm ON gm.group_id=g.id WHERE g.id=r.group_id AND NOT g.is_archived AND gm.partner_company_id=${ruleCompany}))`;
    const activeWindow = "(r.start_date IS NULL OR r.start_date <= (now() AT TIME ZONE 'UTC')::date) AND (r.end_date IS NULL OR r.end_date >= (now() AT TIME ZONE 'UTC')::date)";
    const productScope = partner ? `p.status='PUBLISHED' AND cat.is_active AND (p.partner_access_mode='PUBLIC' OR EXISTS (SELECT 1 FROM ${schema}.product_access_rules r WHERE r.product_id=p.id AND r.effect='ALLOW' AND ${target} AND ${activeWindow})) AND NOT EXISTS (SELECT 1 FROM ${schema}.product_access_rules r WHERE r.product_id=p.id AND r.effect='DENY' AND ${target} AND ${activeWindow})` : "TRUE";
    add("PRODUCT", "product", `${schema}.products p JOIN ${schema}.product_categories cat ON cat.id=p.category_id`, "p.id", "p.name", "concat_ws(' · ',p.code,cat.name,p.service_location,p.status)", partner ? "'/partner/products?tour=' || p.code" : "'/products?productId=' || p.id::text", ["p.name","p.code","cat.name","p.service_location","p.status::text", `(SELECT string_agg(concat_ws(' ',tr.name,tr.short_description),' ') FROM ${schema}.product_translations tr WHERE tr.product_id=p.id)`,"p.id::text"], productScope, ["p.id","p.code"]);
    add("STATEMENT", "statement", `${schema}.partner_statements s JOIN ${schema}.partner_companies pc ON pc.id=s.partner_company_id`, "s.id", "'Statement ' || s.currency_code || ' · ' || to_char(s.period_start AT TIME ZONE 'UTC','DD-MM-YYYY') || ' to ' || to_char(s.period_end AT TIME ZONE 'UTC','DD-MM-YYYY')", "concat_ws(' · ',pc.display_name,pc.legal_name,s.status)", `'${partner ? "/partner/statements" : "/statements"}?statementId=' || s.id::text || '&partnerCompanyId=' || s.partner_company_id::text`, ["s.id::text","s.currency_code","s.status::text",...partnerNames,"to_char(s.period_start AT TIME ZONE 'UTC','DD-MM-YYYY')","to_char(s.period_end AT TIME ZONE 'UTC','DD-MM-YYYY')","s.opening_balance::text","s.closing_balance::text"], `${tenant("s")}${partner ? " AND s.status NOT IN ('PREPARED','VOIDED')" : ""}`);
    add("DISPUTE", "dispute", `${schema}.disputes d JOIN ${schema}.partner_companies pc ON pc.id=d.partner_company_id`, "d.id", "d.subject", "concat_ws(' · ',d.status,pc.display_name)", `'${partner ? "/partner/disputes" : "/disputes"}?disputeId=' || d.id::text`, ["d.subject","d.reason","replace(d.status::text,'_',' ')","d.id::text",...partnerNames], childScope("d"));
    if (can("collections.view")) add("PAYMENT_REFERENCE", "collection", `${schema}.booking_customer_collections c JOIN ${schema}.bookings b ON b.id=c.booking_id JOIN ${schema}.partner_companies pc ON pc.id=b.partner_company_id`, "c.id", "coalesce(c.reference, 'Customer collection')", "concat_ws(' · ',b.official_reference,c.collector,c.signed_amount,c.currency_code)", `'${bbase}?collectionBookingId=' || b.id::text`, ["c.reference","c.note","c.currency_code","c.signed_amount::text","b.official_reference",...partnerNames,"c.id::text"], bookingScope("b"), ["c.id","c.reference"]);
    if (can("finance.view") && !assigned) add("PAYMENT_REFERENCE", "transfer", `${schema}.partner_money_transfers t JOIN ${schema}.partner_companies pc ON pc.id=t.partner_company_id LEFT JOIN ${schema}.bookings b ON b.id=t.booking_id AND b.partner_company_id=t.partner_company_id`, "t.id", "coalesce(t.reference, 'Partner transfer')", "concat_ws(' · ',t.kind,t.amount,t.currency_code,pc.display_name)", `'${fbase}?tab=transfers&transferId=' || t.id::text || '&partnerId=' || t.partner_company_id::text`, ["t.reference","t.note","t.currency_code","t.amount::text","t.kind::text","b.official_reference",...partnerNames,"t.id::text"], tenant("t"), ["t.id","t.reference"]);
    add("LEDGER_ENTRY", "ledger", `${schema}.ledger_entries l JOIN ${schema}.partner_companies pc ON pc.id=l.partner_company_id LEFT JOIN ${schema}.bookings b ON b.id=l.booking_id AND b.partner_company_id=l.partner_company_id`, "l.id", "coalesce(b.official_reference, replace(l.type::text,'_',' '))", "concat_ws(' · ',l.signed_amount,l.currency_code,l.memo,pc.display_name)", `'${fbase}?tab=ledger&entryId=' || l.id::text || '&partnerId=' || l.partner_company_id::text`, ["l.id::text","l.source_entity_id::text","l.memo","l.signed_amount::text","l.currency_code","replace(l.type::text,'_',' ')","b.official_reference",...partnerNames], childScope("l"));
    add("WALLET", "wallet", `${schema}.partner_wallets w JOIN ${schema}.partner_companies pc ON pc.id=w.partner_company_id`, "w.partner_company_id", "coalesce(pc.display_name,pc.legal_name) || ' · Wallet'", "w.status", partner ? "'/partner/wallet'" : "'/wallets?view=partner&partnerId=' || w.partner_company_id::text", [...partnerNames,"w.status","w.partner_company_id::text"], tenant("w"));
    const userState = "CASE WHEN u.suspended_at IS NOT NULL THEN 'Suspended' WHEN u.access_expires_at <= now() THEN 'Expired' WHEN NOT u.email_verified OR u.must_change_password THEN 'Pending' ELSE 'Active' END";
    add("USER", "user", `${schema}."user" u LEFT JOIN ${schema}.partner_companies pc ON pc.id=u.partner_company_id LEFT JOIN ${schema}.access_roles ar ON ar.id=u.access_role_id`, "u.id", "u.name", `concat_ws(' · ',u.email,coalesce(ar.name,u.role),pc.display_name,${userState})`, `'${partner ? "/partner/team" : "/team"}?userId=' || u.id::text || CASE WHEN u.partner_company_id IS NOT NULL THEN '&partnerId=' || u.partner_company_id::text ELSE '' END`, ["u.id::text","u.name","u.email","u.role","ar.name",...partnerNames,userState], partner ? `${tenant("u")} AND u.role IN ('PARTNER_ADMIN','PARTNER_STAFF')` : "u.role IN ('PLATFORM_ADMIN','PLATFORM_STAFF','PARTNER_ADMIN','PARTNER_STAFF')", ["u.id","u.email"]);
    for (const page of workspaceSearchPages(partner)) {
      const permission = pagePermission(page.href);
      if (!can(permission ?? "")) continue;
      add("PAGE", "page", `(SELECT ${bind(page.id)} id, ${bind(page.title)} title, ${bind(page.subtitle)} subtitle, ${bind(page.href)} href, ${bind(page.keywords)} keywords) page`, "page.id", "page.title", "page.subtitle", "page.href", ["page.title","page.subtitle","page.keywords"], "TRUE", ["page.id","page.title"]);
    }
    if (!sources.length) return paging ? { items: [], nextCursor: null, availableKinds } : [];
    const after = cursor ? `WHERE (rank,kind,source,id) > (${bind(cursor.rank,"int")},${bind(cursor.kind)},${bind(cursor.source)},${bind(cursor.id)})` : "";
    const limit = paging?.limit ?? 50;
    const rawSql = `WITH matches AS (${sources.join(" UNION ALL ")}) SELECT * FROM matches ${after} ORDER BY rank,kind,source,id LIMIT ${bind(limit + 1,"int")}`;
    // Disabled sources may have constructed predicates. Bind only placeholders used by this query.
    const parameterIds: number[] = [];
    const sql = rawSql.replace(/\$(\d+)\b/g, (_token, number: string) => { const id = Number(number); if (!parameterIds.includes(id)) parameterIds.push(id); return "$" + (parameterIds.indexOf(id) + 1); });
    const rows = await querySearchRows<SearchRow[]>(sql, parameterIds.map(id => values[id - 1]));
    const bookingIds = rows.filter(row => row.kind === "BOOKING").map(row => row.id);
    if (bookingIds.length) {
      const tags = await querySearchRows<{ id: string; labels: string | null }[]>(`SELECT b.id, (SELECT string_agg(t.label,' · ') FROM ${schema}.booking_tags t WHERE t.id=ANY(b.tag_ids)) labels FROM ${schema}.bookings b WHERE b.id=ANY($1::uuid[])`, [bookingIds]);
      const labels = new Map(tags.map(row => [row.id, row.labels]));
      for (const row of rows) if (row.kind === "BOOKING" && labels.get(row.id)) row.context += " · " + labels.get(row.id);
    }
    const items = rows.slice(0, limit).map(({ rank: _rank, context, ...row }) => ({ ...row, href: row.kind === "PRODUCT" && partner ? "/partner/products?tour=" + encodeURIComponent(row.href.slice("/partner/products?tour=".length)) : row.href, ...(row.kind !== "PAGE" && !terms.every(term => `${row.title} ${row.subtitle}`.toLowerCase().includes(term)) ? { snippet: snippet(context,q) } : {}) }));
    if (!paging) return items;
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ v:1, query:fingerprint, rank:last.rank, kind:last.kind, source:last.source, id:last.id } satisfies Cursor)).toString("base64url") : null, availableKinds };
  }
}
