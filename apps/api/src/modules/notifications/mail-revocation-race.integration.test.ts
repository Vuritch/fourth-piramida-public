import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';

import {database as db} from '../../database.js';
import {sealData} from '../../sealed-data.js';
import {deliverQueuedMail} from '../../mail.js';
const testUrl=process.env['TEST_DATABASE_URL']; const schema=testUrl?new URL(testUrl).searchParams.get('schema'):null;

test('Audit mail lease: a delayed revoked-access worker must not overwrite a newer successful delivery',{skip:!schema||!/^fp_test_[a-z0-9_]+$/.test(schema)},async t=>{
 t.after(async()=>await db.$disconnect());
 const company=await db.partnerCompany.create({data:{legalName:'Audit mail race '+randomUUID(),status:'ACTIVE'}});
 const role=await db.accessRole.create({data:{name:'Audit mail viewer',workspace:'PARTNER',partnerCompanyId:company.id,permissions:['overview.view','bookings.view'],bookingScope:'ALL'}});
 const user=await db.user.create({data:{name:'Mail race recipient',email:`audit-race-${randomUUID()}@example.invalid`,role:'PARTNER_STAFF',partnerCompanyId:company.id,accessRoleId:role.id,emailVerified:true,suspendedAt:new Date()}});
 const mail=await db.outboundMail.create({data:{envelope:sealData(JSON.stringify({to:user.email,subject:'Booking update',body:'Synthetic mail race notice',classification:'OPERATIONAL',accessUserId:user.id,accessPermission:'bookings.view'}),'mail-outbox'),expiresAt:new Date(Date.now()+3600000),nextAttemptAt:new Date('2000-01-01')}});
 let entered!:()=>void,release!:()=>void;
 const gated=new Promise<void>(resolve=>entered=resolve),held=new Promise<void>(resolve=>release=resolve);
 const original=db.user.findUnique.bind(db.user);let first=true;
 const wrapper=async(args:any)=>{const result=await original(args);if(args.where?.id===user.id&&first){first=false;entered();await held;}return result;};
 Object.defineProperty(db.user,'findUnique',{value:wrapper,configurable:true,writable:true});
 assert.equal(db.user.findUnique,wrapper,'Prisma test hook must intercept the access lookup');
 t.after(()=>{release();Object.defineProperty(db.user,'findUnique',{value:original,configurable:true,writable:true});});
 let sent=0;
 const old=deliverQueuedMail(async()=>{sent++;},1);
 await Promise.race([gated,new Promise((_,reject)=>setTimeout(()=>reject(Error('Access gate was not reached')),5000))]);
 await db.outboundMail.update({where:{id:mail.id},data:{leaseUntil:new Date(Date.now()-1000)}});
 await db.user.update({where:{id:user.id},data:{suspendedAt:null}});
 const newer=await deliverQueuedMail(async()=>{sent++;},1);
 const delivered=await db.outboundMail.findUniqueOrThrow({where:{id:mail.id}});assert.equal(delivered.status,'SENT');assert.equal(sent,1);
 release();const older=await old;
 const final=await db.outboundMail.findUniqueOrThrow({where:{id:mail.id}});


 assert.equal(final.status,'SENT');assert.equal(final.lastError,null);assert.equal(older.sent,0);assert.equal(older.expired,0);assert.equal(newer.sent,1);assert.equal(sent,1);
});
