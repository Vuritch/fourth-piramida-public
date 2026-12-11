import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

const url = process.env["TEST_DATABASE_URL"];
test("chat moderation, rollback, tombstone retries, reactions, reconciliation and concurrent readers", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  const { database: db, databaseSchemaSql: s } = await import("../../database.js");
  const { ChatService, chatAccess } = await import("./chat.service.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const files = new Map<string, Buffer>(); let removeFails = false;
  const service = new ChatService({ async put(key, bytes) { files.set(key, bytes); }, async get(key) { return files.get(key)!; }, async remove(key) { if (removeFails) throw new Error("Fictional storage outage"); files.delete(key); } });
  const admin = await db.user.create({ data: { name: "Reliability admin", email: randomUUID()+"@example.invalid", role: "PLATFORM_ADMIN", emailVerified: true } });
  const a = await chatAccess(admin.id);
  async function fixture() {
    const company = await db.partnerCompany.create({ data: { legalName: "Chat reliability "+randomUUID(), status: "ACTIVE" } });
    const owner = await db.user.create({ data: { name: "Partner owner", email: randomUUID()+"@example.invalid", role: "PARTNER_ADMIN", emailVerified: true, partnerCompanyId: company.id } });
    const role = await db.accessRole.create({ data: { name: "Chat sender", workspace: "PARTNER", partnerCompanyId: company.id, permissions: ["chat.view", "chat.send"], bookingScope: "ALL" } });
    const staff = await db.user.create({ data: { name: "Partner staff", email: randomUUID()+"@example.invalid", role: "PARTNER_STAFF", emailVerified: true, partnerCompanyId: company.id, accessRoleId: role.id } });
    const conv = await service.start(a, company.id);
    return { company, owner, staff, role, conv, p: await chatAccess(owner.id), staffAccess: await chatAccess(staff.id, true) };
  }
  try {
    await t.test("staff delete only their own messages and partners cannot delete FP messages", async () => {
      const f = await fixture(), target = await service.send(a, f.conv.id, randomUUID(), "Admin instruction");
      await assert.rejects(service.deleteMessage(f.staffAccess, f.conv.id, target.id), /permission/);
      await assert.rejects(service.deleteMessage(f.p, f.conv.id, target.id), /permission/);
      assert.equal((await service.messages(f.p, f.conv.id, {})).items.find(m=>m.id===target.id)!.canDelete, false);
      const own = await service.send(f.staffAccess, f.conv.id, randomUUID(), "Staff message");
      await service.deleteMessage(f.staffAccess, f.conv.id, own.id);
      assert.equal(await db.notification.count({where:{sourceEntityId:own.id}}),0);
      assert.equal((await service.messages(f.staffAccess, f.conv.id, {})).items.find(m=>m.id===target.id)!.canDelete, false);
      const staffSecond = await service.send(f.staffAccess, f.conv.id, randomUUID(), "Second staff message");
      await service.deleteMessage(f.p, f.conv.id, staffSecond.id);
      await service.deleteMessage(a, f.conv.id, target.id);
      await db.accessRole.update({ where: { id: f.role.id }, data: { permissions: ["chat.view"] } });
      await assert.rejects(service.deleteMessage(await chatAccess(f.staff.id), f.conv.id, own.id), /cannot delete/);
    });
    await t.test("database rollback preserves original file bytes and metadata", async () => {
      const f = await fixture(), message = await service.send(a, f.conv.id, randomUUID(), "", { bytes: Buffer.from("%PDF-1.7\nRollback fixture"), fileName: "rollback.pdf", mimeType: "application/pdf" });
      const attachment = await db.chatAttachment.findUniqueOrThrow({ where: { messageId: message.id } });
      await db.$executeRawUnsafe(`CREATE FUNCTION ${s}.chat_audit_rollback() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN RAISE EXCEPTION 'fictional rollback'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER chat_audit_rollback BEFORE UPDATE ON ${s}.chat_messages FOR EACH ROW EXECUTE FUNCTION ${s}.chat_audit_rollback()`);
      try { await assert.rejects(service.deleteMessage(a, f.conv.id, message.id), /fictional rollback/); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER chat_audit_rollback ON ${s}.chat_messages`); await db.$executeRawUnsafe(`DROP FUNCTION ${s}.chat_audit_rollback()`); }
      assert.ok(files.has(attachment.storageKey));
      assert.equal((await db.chatMessage.findUniqueOrThrow({ where: { id: message.id } })).deletedAt, null);
      assert.ok(await db.chatAttachment.findUnique({ where: { id: attachment.id } }));
      removeFails = true;
      try { await service.deleteMessage(a, f.conv.id, message.id); } finally { removeFails = false; }
      assert.ok(files.has(attachment.storageKey), "Failed post-commit cleanup retains bytes for orphan recovery");
      await assert.rejects(service.attachment(f.p, f.conv.id, attachment.id));
      assert.equal(await db.chatAttachment.count({ where: { id: attachment.id } }), 0);
    });
    await t.test("deleted sends stay redacted and idempotent, including quotes and unread totals", async () => {
      const f = await fixture(), requestId = randomUUID(), sent = await service.send(a, f.conv.id, requestId, "Sensitive instruction");
      const reply = await service.send(f.p, f.conv.id, randomUUID(), "Reply", undefined, sent.id);
      assert.equal((await service.unread(f.p)).totalUnread, 1);
      await service.deleteMessage(a, f.conv.id, sent.id);
      const retry = await service.send(a, f.conv.id, requestId, "Sensitive instruction");
      assert.equal(retry.id, sent.id); assert.equal(retry.body, ""); assert.equal(retry.isDeleted, true);
      assert.equal(await db.chatMessage.count({ where: { conversationId: f.conv.id } }), 2);
      assert.equal((await service.unread(f.p)).totalUnread, 0); assert.equal((await service.inbox(f.p, "", false)).totalUnread, 0);
      const history = await service.messages(f.p, f.conv.id, {});
      assert.equal(history.items.find(m=>m.id===reply.id)!.replyTo!.body, "");
      assert.equal(history.items.find(m=>m.id===reply.id)!.replyTo!.isDeleted, true);
      assert.equal(await db.notification.count({ where: { sourceEntityId: sent.id } }), 0);
    });
    await t.test("simultaneous first reads never fail or move the personal read position backwards", async () => {
      const f = await fixture();for(let i=0;i<12;i++) await service.send(a,f.conv.id,randomUUID(),"Read "+i);
      for(let n=0;n<4;n++) {
        const user = await db.user.create({data:{name:"Multi-tab",email:randomUUID()+"@example.invalid",role:"PARTNER_ADMIN",partnerCompanyId:f.company.id}}), access=await chatAccess(user.id);
        const results=await Promise.allSettled([12,2,9,1,8,12].map(sequence=>service.read(access,f.conv.id,sequence)));
        assert.ok(results.every(result=>result.status==="fulfilled"),JSON.stringify(results));
        assert.equal((await db.chatReadState.findUniqueOrThrow({where:{conversationId_userId:{conversationId:f.conv.id,userId:user.id}}})).sequence,12);
      }
      assert.equal(await db.chatReadState.count({where:{conversationId:f.conv.id,userId:f.owner.id}}),0);
    });
    await t.test("reactions persist per person, synchronize and enforce tenant/send permissions", async () => {
      const f=await fixture(), other=await fixture(), message=await service.send(a,f.conv.id,randomUUID(),"React here");
      await service.react(f.p,f.conv.id,message.id,"👍");await service.react(f.p,f.conv.id,message.id,"👍");await service.react(a,f.conv.id,message.id,"❤️");
      const loaded=(await service.messages(f.staffAccess,f.conv.id,{})).items[0]!;
      assert.equal(loaded.reactions.length,2);assert.equal(loaded.reactions.find(r=>r.userId===f.owner.id)!.emoji,"👍");
      await assert.rejects(service.react(other.p,f.conv.id,message.id,"👍"));
      await assert.rejects(service.react(f.p,f.conv.id,message.id,"invalid"),/valid reaction/);
      await service.react(f.p,f.conv.id,message.id,null);assert.equal(await db.chatReaction.count({where:{messageId:message.id}}),1);
      const changes=await service.changes(f.p,f.conv.id,0);assert.equal(changes.items[0]!.reactions.length,1);
      await service.deleteMessage(a,f.conv.id,message.id);assert.equal(await db.chatReaction.count({where:{messageId:message.id}}),0);
      assert.equal((await service.changes(f.p,f.conv.id,changes.cursor)).items[0]!.isDeleted,true);
      await assert.rejects(service.react(f.p,f.conv.id,message.id,"👍"));
    });
    await t.test("mutation pagination and message search reach beyond the newest history page",async()=>{
      const f=await fixture(), sent: Awaited<ReturnType<typeof service.send>>[]=[];
      for(let i=0;i<60;i++)sent.push(await service.send(a,f.conv.id,randomUUID(),`Historical needle ${i}`));
      for(const message of sent)await service.react(f.p,f.conv.id,message.id,"👍");
      const first=await service.changes(f.p,f.conv.id,0),second=await service.changes(f.p,f.conv.id,first.cursor);
      assert.equal(first.items.length,50);assert.equal(first.hasMore,true);assert.equal(second.items.length,10);assert.equal(second.hasMore,false);
      assert.equal(new Set([...first.items,...second.items].map(m=>m.id)).size,60);
      const latest=await service.messages(f.p,f.conv.id,{});assert.ok(!latest.items.some(m=>m.id===sent[0]!.id));
      const result=await service.search(f.p,f.conv.id,"Historical needle 0");assert.equal(result.items[0]!.id,sent[0]!.id);
      const page=await service.search(f.p,f.conv.id,"needle");assert.equal(page.items.length,25);assert.ok(page.nextCursor);
      const next=await service.search(f.p,f.conv.id,"needle",page.nextCursor!);assert.equal(next.items.length,25);assert.ok(next.items.every(m=>!page.items.some(p=>p.id===m.id)));
    });
    await t.test("HTTP staff moderation denial and invalid attachment reply validation",async()=>{
      const f=await fixture(),password="Fictional-chat-reliability-2026!";
      await db.account.create({data:{accountId:f.staff.id,userId:f.staff.id,providerId:"credential",password:await(await auth.$context).password.hash(password)}});
      const server=createApp({rateLimiter:(_req,_res,next)=>next()}).listen(0,"127.0.0.1");await once(server,"listening");
      try {
        const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`,origin=process.env["WEB_ORIGIN"]??"http://localhost:3000";
        const login=await fetch(base+"/api/auth/sign-in/email",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({email:f.staff.email,password})});assert.equal(login.status,200);
        const cookie=login.headers.getSetCookie().map(v=>v.split(";")[0]).join("; "),message=await service.send(a,f.conv.id,randomUUID(),"Protected admin message"),path=`${base}/api/partner/chat/conversations/${f.conv.id}`;
        assert.equal((await fetch(`${path}/messages/${message.id}`,{method:"DELETE",headers:{origin,cookie}})).status,403);
        assert.equal((await fetch(`${path}/attachments`,{method:"POST",headers:{origin,cookie,"content-type":"application/pdf","x-upload-request-id":randomUUID(),"x-file-name":"invalid.pdf","x-reply-to-id":"invalid"},body:Buffer.from("%PDF-1.7\nFictional")})).status,400);
        await db.accessRole.update({where:{id:f.role.id},data:{permissions:["chat.view"]}});
        assert.equal((await fetch(`${path}/search`,{method:"POST",headers:{cookie,origin,"content-type":"application/json"},body:JSON.stringify({query:"admin"})})).status,200);
      }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
    });
  } finally { await db.$disconnect(); }
});
