import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { randomUUID } from "node:crypto";

const url=process.env['TEST_DATABASE_URL'];
const isolated=!!url&&/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get('schema')??'');
test('Audit routes enforce access, validate filters and handle exports',{skip:!isolated},async t=>{
  process.env['DATABASE_URL']=url!;
  process.env['REQUIRE_PLATFORM_MFA']='true';
  const {database:db}=await import('../../database.js');
  const {auditCenterRoutes}=await import('./audit-center.routes.js');
  const app=express(),actorId=randomUUID(),key='Audit route '+randomUUID();
  // Trusted-session fixture exists only in this test app; production authorization runs unchanged.
  app.use((req,res,next)=>{const role=req.headers['x-test-role'];if(role)res.locals['authSession']={user:{id:actorId,name:'Route tester',role,twoFactorEnabled:req.headers['x-test-mfa']!=='false'}};next();});
  app.use('/audit',auditCenterRoutes);
  app.use((error:Error,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(500).json({message:error.message});});
  const server=await new Promise<import('node:http').Server>(resolve=>{const server=app.listen(0,'127.0.0.1',()=>resolve(server));});
  const address=server.address() as import('node:net').AddressInfo;
  const read=(query='',role:string|null='PLATFORM_ADMIN',mfa=true)=>fetch(`http://127.0.0.1:${address.port}/audit/events${query}`,{headers:{...(role?{'x-test-role':role}:{}),'x-test-mfa':String(mfa)}});
  try {
    for(const format of ['json','csv'])await t.test(`${format} denies anonymous, Partner and unenrolled Admin`,async()=>{
      assert.equal((await read('?format='+format,null)).status,401);
      assert.equal((await read('?format='+format,'PARTNER_ADMIN')).status,403);
      const blocked=await read('?format='+format,'PLATFORM_ADMIN',false);assert.equal(blocked.status,403);assert.equal((await blocked.json() as {error:string}).error,'MFA_REQUIRED');
    });
    await t.test('Admin result is private and accepts real entity/outcome/search filters',async()=>{
      for(const entity of ['BOOKING_AMENDMENT','booking_document','GUIDE_ASSIGNMENT','LIVE_FX_RATE','OPTION_GROUP']){const r=await read('?cursorPage=1&entityType='+entity);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.ok(Array.isArray((await r.json() as {data:{items:unknown[]}}).data.items));}
      assert.equal((await read('?actor=%20%20%20&outcome=WITHDRAWN')).status,200);
    });
    await t.test('bad dates, unknown properties, cursor, outcome and injection strings fail safely',async()=>{
      for(const q of ['?from=2026-02-30','?from=2026-10-11&to=2026-01-01','?outcome=INVENTED','?cursorPage=1&cursor=broken','?entityType=BOOKING%27%3BDROP','?unsupported=1'])assert.equal((await read(q)).status,400,q);
    });
    await db.administrativeAuditEvent.create({data:{category:'SETTINGS',entityType:'USER',entityId:actorId,action:'EXPORT_TEST',detail:key}});
    await t.test('CSV response downloads recorded evidence without caching',async()=>{
      const r=await read('?format=csv&actor='+encodeURIComponent(key));assert.equal(r.status,200);assert.match(r.headers.get('content-type')!,/text\/csv/);assert.match(r.headers.get('content-disposition')!,/attachment/);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.match(await r.text(),/before.*after/);
    });
    await t.test('over-limit export returns a controlled error before CSV headers',async()=>{
      await db.administrativeAuditEvent.createMany({data:Array.from({length:10000},()=>({category:'SETTINGS',entityType:'USER',entityId:actorId,action:'EXPORT_TEST',detail:key}))});
      const r=await read('?format=csv&actor='+encodeURIComponent(key));assert.equal(r.status,400);assert.match((await r.json() as {message:string}).message,/10,000/);assert.match(r.headers.get('content-type')!,/json/);
    });
  } finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await db.$disconnect();}
});
