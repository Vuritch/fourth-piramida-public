import { database, databaseSchemaSql } from "../../database.js";
import { bookingVisibility } from "../../access-context.js";

/** Resolve precise references through expression indexes before broad text ranking. */
export async function exactBookingIds(where: object, search: string): Promise<string[] | null> {
  const query = search.trim().toLowerCase();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(query);
  // A general name/word search must retain every broad match, even when that
  // word happens to equal an agency's arbitrary partner reference.
  if (!uuid && !/^fp-[a-z0-9]+(?:-[a-z0-9]+)+$/.test(query)) return null;
  const rows = await database.$queryRawUnsafe<{ id: string }[]>(`
    SELECT id FROM ${databaseSchemaSql}.bookings
    WHERE lower(btrim(official_reference)) = $1 OR lower(btrim(partner_reference)) = $1
      ${uuid ? "OR id = $1::uuid" : ""} LIMIT 101`, query);
  // Nonunique references can represent a broad search. Keep its normal pagination.
  if (!rows.length || rows.length > 100) return null;
  const allowed = await database.booking.findMany({ where: { AND: [where, { id: { in: rows.map(row => row.id) } }, bookingVisibility()] }, select: { id: true } });
  return allowed.length ? allowed.map(row => row.id) : null;
}

// A deliberately limited compiler for the internal booking-list predicates. Reuse
// the same predicates as count/authorization; reject unsupported additions rather
// than silently dropping a scope restriction from the ranked query.
const fields: Record<string, [string, string]> = {
  id: ["id", "uuid"], partnerCompanyId: ["partner_company_id", "uuid"],
  officialReference: ["official_reference", "text"], partnerReference: ["partner_reference", "text"],
  leadGuestName: ["lead_guest_name", "text"], approvalStatus: ["approval_status", "text"],
  completionStatus: ["completion_status", "text"], exceptionStatus: ["exception_status", "text"],
  serviceDate: ["service_date", "date"], createdAt: ["created_at", "timestamptz"],
  name: ["name", "text"], legalName: ["legal_name", "text"], displayName: ["display_name", "text"],
  status: ["status", "text"], kind: ["kind", "text"],
  userId: ["user_id", "uuid"],
};
const relations: Record<string, [string, string]> = {
  product: ["products", "product_id"], partnerCompany: ["partner_companies", "partner_company_id"],
  exceptionCases: ["booking_exception_cases", "booking_id"], amendments: ["booking_amendments", "booking_id"],
  staffAssignments: ["booking_staff_assignments", "booking_id"],
  restorationRequests: ["booking_restoration_requests", "booking_id"],
};

export async function rankedBookingIds(where: object, search: string, take: number, cursor?: string | null, offset = 0): Promise<string[]> {
  const values: unknown[] = [];
  const bind = (value: unknown, type = "text") => { values.push(value); return `$${values.length}::${type}`; };
  let aliasNumber = 0;
  function predicate(input: object, alias: string): string {
    const parts = Object.entries(input).map(([key, value]): string => {
      if (key === "AND" || key === "OR") {
        const children = Array.isArray(value) ? value : [value];
        return children.length ? `(${children.map(item => predicate(item, alias)).join(` ${key} `)})` : key === "AND" ? "TRUE" : "FALSE";
      }
      const relation = relations[key];
      if (relation) {
        const child = `r${++aliasNumber}`;
        const many = key !== "product" && key !== "partnerCompany";
        const relationFilter = value as { some?: object; none?: object };
        const negative = many && relationFilter.none !== undefined;
        const condition = many ? relationFilter.some ?? relationFilter.none : value;
        if (!condition || typeof condition !== "object") throw new Error("Unsupported booking search relation.");
        const join = many ? `${child}.${relation[1]} = ${alias}.id` : `${child}.id = ${alias}.${relation[1]}`;
        return `${negative ? "NOT " : ""}EXISTS (SELECT 1 FROM ${databaseSchemaSql}.${relation[0]} ${child} WHERE ${join} AND ${predicate(condition, child)})`;
      }
      const field = fields[key];
      if (!field) throw new Error(`Unsupported booking search predicate: ${key}`);
      const [column, type] = field;
      const lhs = `${alias}.${column}${type === "text" ? "::text" : ""}`;
      if (value === null) return `${lhs} IS NULL`;
      if (value instanceof Date || typeof value !== "object") return `${lhs} = ${bind(value, type)}`;
      const operators = value as Record<string, unknown>;
      return Object.entries(operators).filter(([operator]) => operator !== "mode").map(([operator, operand]) => {
        if (operator === "contains") return `${lhs} ${operators["mode"] === "insensitive" ? "ILIKE" : "LIKE"} ${bind(`%${operand}%`)}`;
        if (operator === "in" || operator === "notIn") {
          if (!Array.isArray(operand)) throw new Error("Unsupported booking search list.");
          return operand.length ? `${lhs} ${operator === "in" ? "IN" : "NOT IN"} (${operand.map(item => bind(item, type)).join(",")})` : operator === "in" ? "FALSE" : "TRUE";
        }
        const sqlOperator = { not: "<>", gte: ">=", gt: ">", lte: "<=", lt: "<", equals: "=" }[operator];
        if (!sqlOperator) throw new Error(`Unsupported booking search operator: ${operator}`);
        return `${lhs} ${sqlOperator} ${bind(operand, type)}`;
      }).join(" AND ");
    });
    return parts.length ? `(${parts.join(" AND ")})` : "TRUE";
  }
  // Raw ranking must apply the same visibility as Prisma before limiting IDs.
  const scoped = predicate({ AND: [where, bookingVisibility()] }, "b");
  const query = bind(search.trim().toLowerCase());
  const cursorSql = cursor ? `WHERE (rank, no_reference, ref_key, id) >
    (SELECT rank, no_reference, ref_key, id FROM ranked WHERE id = ${bind(cursor, "uuid")})` : "";
  const rows = await database.$queryRawUnsafe<{ id: string }[]>(`
    WITH candidates AS (
      SELECT b.id, lower(btrim(coalesce(b.official_reference, ''))) ref,
        lower(btrim(coalesce(b.partner_reference, ''))) partner_ref,
        lower(btrim(coalesce(b.lead_guest_name, ''))) guest
      FROM ${databaseSchemaSql}.bookings b WHERE ${scoped}
    ), ranked AS (
      SELECT id, CASE
        WHEN ref = ${query} OR id::text = ${query} OR partner_ref = ${query} THEN 0
        WHEN ref = 'fp-' || ${query} OR (left(${query},3) = 'fp-' AND ref = substr(${query},4)) THEN 1
        WHEN right(ref, length(${query})+1) = '-' || ${query} THEN 2
        WHEN starts_with(ref, ${query}) OR starts_with(partner_ref, ${query}) THEN 10 + least(length(ref)-length(${query}),20)
        WHEN starts_with(substring(ref from '[^-]*$'), ${query}) THEN 15 + least(length(substring(ref from '[^-]*$'))-length(${query}),10)
        WHEN guest = ${query} THEN 35
        WHEN starts_with(guest, ${query}) THEN 40 ELSE 50 END rank,
        ref = '' no_reference,
        regexp_replace(ref, '[0-9]+$', '') ||
          lpad(length(coalesce(substring(ref from '[0-9]+$'),''))::text,3,'0') ||
          coalesce(substring(ref from '[0-9]+$'),'') ref_key
      FROM candidates
    ) SELECT id FROM ranked ${cursorSql}
      ORDER BY rank, no_reference, ref_key, id LIMIT ${bind(take, "int")} OFFSET ${bind(offset, "int")}
  `, ...values);
  return rows.map(row => row.id);
}
