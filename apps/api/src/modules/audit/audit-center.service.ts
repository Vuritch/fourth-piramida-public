import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { database, databaseSchemaSql } from "../../database.js";
import { env } from "../../env.js";
import * as z from "zod";
import { auditCenterQuery } from "./audit-center.query.js";
import { auditObject, auditValues, parseAuditDetail } from "./audit-values.js";
import { isSecurityEmail, redactSecurityContent } from "../../mail.js";
export type AuditFilter = Readonly<{ from: string; to: string; category: string | null; actor: string | null;
  partnerCompanyId: string | null; bookingId: string | null; entityType: string | null; action: string | null;
  outcome?: string | null; productId?: string | null; page: number }>;
export class AuditFilterError extends Error { constructor(message: string) { super(message); this.name = "AuditFilterError"; } }
type AuditRow = { id: string; occurred_at: Date; actor_id: string | null; actor_name: string | null; actor_email: string | null;
  actor_role: string | null; resolved_partner_id: string | null; partner_name: string | null; resolved_booking_id: string | null;
  booking_reference: string | null; product_id: string | null; product_name: string | null; category: string; entity_type: string;
  entity_id: string; action: string; detail: string | null; source: string; before: unknown; after: unknown; request_id: string | null; outcome: string };
const cursorSchema = z.object({ version: z.literal(2), asOf: z.iso.datetime(), fingerprint: z.string().length(64),
  at: z.iso.datetime(), id: z.uuid(), source: z.string().max(80), action: z.string().max(100) }).strict();
type Boundary = z.infer<typeof cursorSchema>;
function fingerprint(filter: AuditFilter) { return createHash("sha256").update(JSON.stringify([filter.from,filter.to,filter.category,
  filter.actor?.trim() || null,filter.partnerCompanyId,filter.bookingId,filter.entityType?.toLowerCase() ?? null,filter.action?.trim() || null,filter.outcome ?? null,filter.productId ?? null])).digest("hex"); }
function encode(value: Boundary) { const payload=Buffer.from(JSON.stringify(value)).toString("base64url");
  return payload+"."+createHmac("sha256",env.BETTER_AUTH_SECRET).update(payload).digest("base64url"); }
function decode(cursor: string, filter: AuditFilter) {
  try { const [payload,signature,...rest]=cursor.split("."); if(!payload||!signature||rest.length) throw Error();
    const actual=Buffer.from(signature,"base64url"),expected=createHmac("sha256",env.BETTER_AUTH_SECRET).update(payload).digest();
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected)) throw Error();
    const value=cursorSchema.parse(JSON.parse(Buffer.from(payload,"base64url").toString("utf8")));
    if(value.fingerprint!==fingerprint(filter)||Date.parse(value.asOf)>Date.now()+5000||Date.parse(value.at)>Date.parse(value.asOf)) throw Error(); return value;
  } catch { throw new AuditFilterError("The audit cursor is invalid or belongs to different filters. Refresh the history."); }
}
function date(value: string) { const parsed=new Date(`${value}T00:00:00.000Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==value) throw new AuditFilterError("Choose valid calendar dates."); return parsed; }
const pageQuery = `${auditCenterQuery} SELECT * FROM filtered
 WHERE ($12::timestamptz IS NULL OR (occurred_at,id,source,action)<($12::timestamptz,$13::uuid,$14::text,$15::text))
 ORDER BY occurred_at DESC,id DESC,source DESC,action DESC LIMIT $16::integer OFFSET $17::integer`;
const statsQuery = `${auditCenterQuery} SELECT category,count(*) AS total FROM filtered GROUP BY category`;
type Tx = Pick<typeof database, "$executeRawUnsafe" | "$queryRawUnsafe" | "administrativeAuditEvent" | "product" | "productOptionChoice" | "bookingTag">;
async function project(tx: Tx, rows: AuditRow[]) {
  const requests=rows.filter(row=>row.source==='amendment_request');
  const mirrors=requests.length?await tx.administrativeAuditEvent.findMany({ where:{entityType:'BOOKING_AMENDMENT',action:'AMENDMENT_REQUESTED',entityId:{in:requests.map(row=>row.id)}},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{entityId:true,detail:true} }):[];
  const requestDetails=new Map<string,Record<string,unknown>>(); for(const mirror of mirrors) if(!requestDetails.has(mirror.entityId)) requestDetails.set(mirror.entityId,parseAuditDetail(mirror.detail));
  const items=rows.map(row=>{
    const payload=row.source==='amendment_request'?requestDetails.get(row.id)??{}:parseAuditDetail(row.detail);
    const actor=auditObject(payload['actor']);
    const context=auditObject(payload['context']);
    const statusValue=(value: unknown)=>typeof value==='string'?{[row.entity_type.toLowerCase()==='booking_document'?'reviewStatus':'readinessStatus']:value}:value;
    const before=auditValues(row.before??statusValue(payload['before']));
    const after=auditValues(row.after??statusValue(payload['after']));
    const beforeTerms=before?.['commercialTerms'],afterTerms=after?.['commercialTerms'];
    if(before)delete before['commercialTerms'];if(after)delete after['commercialTerms'];
    const recordedContext=auditObject(payload['context']??Object.fromEntries(Object.entries(payload).filter(([key])=>!['before','after','actor','reason'].includes(key))));
    if(beforeTerms&&JSON.stringify(beforeTerms)!==JSON.stringify(afterTerms))recordedContext['previousCommercialTerms']=beforeTerms;
    if(afterTerms)recordedContext['commercialTerms']=afterTerms;
    const isSecurityMessage = row.category === 'COMMUNICATIONS' && (
      payload['classification'] === 'SECURITY' ||
      payload['redacted'] === true ||
      isSecurityEmail({
        subject: String(payload['subject'] ?? ''),
        body: String(payload['body'] ?? ''),
        html: typeof payload['html'] === 'string' ? payload['html'] : undefined,
      })
    );
    if (isSecurityMessage) {
      if ('body' in recordedContext) recordedContext['body'] = '[REDACTED - SECURITY MESSAGE]';
      if ('html' in recordedContext) delete recordedContext['html'];
      recordedContext['redacted'] = true;
      for (const [k, v] of Object.entries(recordedContext)) {
        if (typeof v === 'string' && k !== 'body') {
          recordedContext[k] = redactSecurityContent(v);
        }
      }
    }
    const isJson=Object.keys(payload).length>0 || row.detail?.trim().startsWith('{');
    let reason=typeof payload['reason']==='string'?payload['reason']:row.source==='administrative_audit_events'&&isJson?null:row.detail;
    if (isSecurityMessage) {
      if (reason && (isSecurityEmail({ body: reason }) || /token=|accept-invitation|accept-invite|reset-password|verify-email/i.test(reason))) {
        reason = '[REDACTED - SECURITY MESSAGE]';
      } else if (reason) {
        reason = redactSecurityContent(reason);
      }
    }
    return { id:row.id,eventKey:`${row.source}:${row.id}:${row.action}`,occurredAt:row.occurred_at.toISOString(),source:row.source,
      category:row.category,entityType:row.entity_type,entityId:row.entity_id,action:row.action,outcome:row.outcome,
      actorId:row.actor_id,actorName:typeof actor['name']==='string'?actor['name']:row.actor_name,
      actorEmail:row.actor_email,actorRole:typeof actor['role']==='string'?actor['role']:row.actor_role,
      actorKind:row.actor_id?'USER':payload['source']==='AUTOMATIC'||row.outcome==='SYSTEM'?'SYSTEM':'UNKNOWN',
      actorIdentityRecorded:typeof actor['name']==='string',partnerCompanyId:row.resolved_partner_id,partnerName:row.partner_name,
      bookingId:row.resolved_booking_id,bookingReference:row.booking_reference??(typeof context['bookingReference']==='string'?context['bookingReference']:null),productId:row.product_id,productName:row.product_name,
      before,after,reason,detail:reason,context:auditValues(recordedContext),
      requestId:row.request_id,detailsAvailable:Boolean(before||after),valueLabels:{} as Record<string,string> };
  });
  const ids=new Set<string>();
  const collect=(value:unknown)=>{ if(typeof value==='string'&&z.uuid().safeParse(value).success) ids.add(value);
    else if(Array.isArray(value)) value.forEach(collect); else if(value&&typeof value==='object') for(const [key,item] of Object.entries(value)) {if(z.uuid().safeParse(key).success)ids.add(key);collect(item);} };
  for(const item of items){collect(item.before);collect(item.after);}
  const allIds=[...ids],labels:Record<string,string>={};
  if(allIds.length){for(const r of await tx.product.findMany({where:{id:{in:allIds}},select:{id:true,name:true}})) labels[r.id]=r.name;
    for(const r of await tx.productOptionChoice.findMany({where:{id:{in:allIds}},select:{id:true,label:true}}))labels[r.id]=r.label;
    for(const r of await tx.bookingTag.findMany({where:{id:{in:allIds}},select:{id:true,label:true}}))labels[r.id]=r.label;}
  return items.map(item=>({...item,valueLabels:labels}));
}
export class AuditCenterService {
  private async page(tx:Tx,filter:AuditFilter,pageSize:number,boundary:Boundary|null,asOf:string,includeTotal=true,offset=0) {
    const from=date(filter.from),to=date(filter.to),span=Math.round((to.getTime()-from.getTime())/86400000);
    if(span<0||span>366)throw new AuditFilterError("Choose a range of at most 367 days.");
    if(!Number.isInteger(pageSize)||pageSize<1||pageSize>500)throw new AuditFilterError("Choose a valid audit page size.");
    const params=[from,new Date(to.getTime()+86400000),filter.category,filter.actor?.trim()||null,filter.partnerCompanyId,filter.bookingId,filter.entityType,filter.action?.trim()||null,asOf,filter.outcome??null,filter.productId??null];
    const rows=await tx.$queryRawUnsafe<AuditRow[]>(pageQuery,...params,boundary?.at??null,boundary?.id??null,boundary?.source??null,boundary?.action??null,pageSize+1,offset);
    const counts=includeTotal?await tx.$queryRawUnsafe<{category:string;total:bigint}[]>(statsQuery,...params):[];
    const totals=Object.fromEntries(counts.map(row=>[row.category,Number(row.total)])),total=Object.values(totals).reduce((sum,n)=>sum+n,0);
    const page=rows.slice(0,pageSize),last=page.at(-1);
    return {items:await project(tx,page),total,stats:totals,page:filter.page,pageSize,asOf,
      nextCursor:rows.length>pageSize&&last?encode({version:2,asOf,fingerprint:fingerprint(filter),at:last.occurred_at.toISOString(),id:last.id,source:last.source,action:last.action}):null};
  }
  async list(filter:AuditFilter,pageSize=50,cursor?:string|null,includeTotal=true) {
    const boundary=cursor?decode(cursor,filter):null,asOf=boundary?.asOf??new Date().toISOString();
    return database.$transaction(async tx=>{await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${databaseSchemaSql}`);
      return this.page(tx,filter,pageSize,boundary,asOf,includeTotal,cursor===undefined?(filter.page-1)*pageSize:0);
    },{isolationLevel:'RepeatableRead',timeout:30000});
  }
  async csvStream(filter:AuditFilter) {
    // AU-01: One repeatable-read snapshot with batched chunk generation to bound memory overhead
    const chunks = await database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${databaseSchemaSql}`);
      const f = { ...filter, page: 1 }, asOf = new Date().toISOString();
      let page = await this.page(tx, f, 500, null, asOf);
      if (page.total > 10000) throw new AuditFilterError("Narrow the date or entity filters to export at most 10,000 events.");
      const chunks: string[] = [`\uFEFF${['occurred_at','category','action','event_id','source','outcome','actor_name','actor_email','actor_role','partner_name','partner_company_id','booking_reference','booking_id','tour','entity_type','entity_id','reason','before','after','context','request_id','as_of'].map(csvCell).join(',')}\r\n`];
      for (;;) {
        let batchStr = "";
        for (const item of page.items) {
          batchStr += [item.occurredAt,item.category,item.action,item.id,item.source,item.outcome,item.actorName,item.actorEmail,item.actorRole,item.partnerName,item.partnerCompanyId,item.bookingReference,item.bookingId,item.productName,item.entityType,item.entityId,item.reason,item.before,item.after,item.context,item.requestId,asOf].map(csvCell).join(',') + '\r\n';
        }
        if (batchStr) chunks.push(batchStr);
        if (!page.nextCursor) break;
        page = await this.page(tx, f, 500, decode(page.nextCursor, f), asOf, false);
      }
      return chunks;
    }, { isolationLevel: 'RepeatableRead', timeout: 120000 });
    return (async function* () { yield* chunks; })();
  }
  async csv(filter:AuditFilter){let output='';for await(const line of await this.csvStream(filter))output+=line;return output;}
}
export function csvCell(value:unknown){let text=value instanceof Date?value.toISOString():value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);
  if(/^\s*[=+\-@]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';}
