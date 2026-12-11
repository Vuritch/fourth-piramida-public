import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const url=process.env["TEST_DATABASE_URL"];
test("monthly summary reuses settled history and CSV streams a complete stable snapshot in bounded batches", {skip:!url||!/^fp_test_/.test(new URL(url).searchParams.get("schema")??"")},async()=>{
  const {database:db}=await import("../../database.js"),{monthlyFinanceSummary}=await import("./monthly-finance.service.js"),{writeFinanceCsv}=await import("./finance-export.js");
  const {Client}=createRequire(new URL("../../../../../packages/database/package.json",import.meta.url))("pg"),originalQuery=Client.prototype.query;
  try{
    const actor=await db.user.create({data:{name:"Monthly volume admin",email:randomUUID()+"@example.invalid",role:"PLATFORM_ADMIN"}}),company=await db.partnerCompany.create({data:{legalName:"Monthly volume company",status:"ACTIVE"}});
    await db.settlementCurrency.upsert({where:{code:"USD"},create:{code:"USD",displayName:"USD",isEnabled:true},update:{}});
    const rows=Array.from({length:8000},(_,i)=>({partnerCompanyId:company.id,currencyCode:"USD",signedAmount:i<4000?"1.00":"-1.00",type:"MANUAL_ADJUSTMENT" as const,origin:"PLATFORM_ADMIN" as const,createdByUserId:actor.id,sourceEntityType:"MONTHLY_VOLUME",sourceEntityId:randomUUID(),idempotencyKey:randomUUID(),memo:`Historical ${i}`,createdAt:new Date(Date.UTC(2026,0,1)+i*1000),postedAt:new Date("2026-01-01")}));
    for(let i=0;i<rows.length;i+=1000)await db.ledgerEntry.createMany({data:rows.slice(i,i+1000)});
    const outstanding=await db.ledgerEntry.create({data:{partnerCompanyId:company.id,currencyCode:"USD",signedAmount:"75.00",type:"MANUAL_ADJUSTMENT",origin:"PLATFORM_ADMIN",createdByUserId:actor.id,sourceEntityType:"MONTHLY_VOLUME",sourceEntityId:randomUUID(),idempotencyKey:randomUUID(),memo:"Current outstanding",postedAt:new Date("2026-11-05")}});
    assert.equal((await monthlyFinanceSummary(company.id,{},new Date("2026-11-10"))).current.amountUsd,"75.00");
    const returned:number[]=[];
    Object.defineProperty(Client.prototype,"query",{configurable:true,writable:true,value:function(this:unknown,...args:unknown[]){const callback=args.at(-1);if(typeof callback==="function")args[args.length-1]=function(error:unknown,value:{rowCount?:number}){if(value)returned.push(value.rowCount??0);return (callback as Function)(error,value);};const result=originalQuery.apply(this,args);if(typeof callback!=="function"&&result&&typeof result.then==="function")return result.then((value:{rowCount?:number})=>{returned.push(value.rowCount??0);return value;});return result;}});
    const summary=await monthlyFinanceSummary(company.id,{},new Date("2026-11-10"));
    assert.equal(summary.current.amountUsd,"75.00");assert.ok(returned.length>0);assert.ok(returned.every(n=>n<=1),`Warm summary replayed historical rows: ${returned.join(",")}`);
    const warmMaximum=Math.max(...returned);let count=0,chunks=0,maxRows=0,inserted=false;
    await writeFinanceCsv(company.id,{period:"ALL"},async chunk=>{
      chunks++;const lines=chunk.trimEnd().split("\r\n");if(chunks===1){assert.match(chunk,/Date/);return;}
      maxRows=Math.max(maxRows,lines.length);count+=lines.length;
      if(!inserted){inserted=true;await db.ledgerEntry.create({data:{partnerCompanyId:company.id,currencyCode:"USD",signedAmount:"25.00",type:"MANUAL_ADJUSTMENT",origin:"PLATFORM_ADMIN",createdByUserId:actor.id,sourceEntityType:"MONTHLY_VOLUME",sourceEntityId:randomUUID(),idempotencyKey:randomUUID(),memo:"Arrived during export",postedAt:new Date("2026-11-06")}});}
      assert.ok(!chunk.includes("Arrived during export"),"Export must preserve its opening snapshot");
    });
    assert.equal(count,8001);assert.ok(chunks>2);assert.ok(maxRows<=500);
    assert.equal((await monthlyFinanceSummary(company.id,{},new Date("2026-11-10"))).current.amountUsd,"100.00");
    const cancelled=new AbortController();let emitted=0;await assert.rejects(writeFinanceCsv(company.id,{period:"ALL"},async()=>{emitted++;cancelled.abort();},cancelled.signal));assert.equal(emitted,1);
    assert.equal((await db.ledgerEntry.findUniqueOrThrow({where:{id:outstanding.id}})).signedAmount.toFixed(2),"75.00");
    console.log(JSON.stringify({historyRows:8001,warmSummaryMaxReturnedRows:warmMaximum,exportRows:count,maxRowsPerChunk:maxRows}));
  }finally{Object.defineProperty(Client.prototype,"query",{configurable:true,writable:true,value:originalQuery});await db.$disconnect();}
});
