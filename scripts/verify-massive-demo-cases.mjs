import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomUUID,createHmac } from "node:crypto";
import { chromium } from "@playwright/test";
import { createPrismaClient } from "../packages/database/dist/client.js";
const root=fileURLToPath(new URL("../",import.meta.url)),dir=path.join(root,".local/massive-demo"),settings={};
createRequire(new URL("../packages/database/package.json",import.meta.url))("dotenv").config({path:path.join(root,".env"),processEnv:settings,quiet:true});
const plan=JSON.parse(fs.readFileSync(path.join(dir,"preparation.json"),"utf8"));
if(!plan.active||new URL(settings.DATABASE_URL).searchParams.get("schema")!==plan.targetSchema)throw Error("The verified demonstration must be active.");
const db=createPrismaClient(settings.DATABASE_URL),browser=await chromium.launch({headless:true}),result={reads:[],manifests:[],serverErrors:[]};let session;
try{
 const admin=await db.user.findUniqueOrThrow({where:{email:"test@gmail.com"}}),token=randomUUID()+randomUUID();
 session=await db.session.create({data:{userId:admin.id,token,expiresAt:new Date(Date.now()+3600000)}});
 const context=await browser.newContext({viewport:{width:1536,height:1000}}),value=token+"."+createHmac("sha256",settings.BETTER_AUTH_SECRET).update(token).digest("base64");
 await context.addCookies([{name:"better-auth.session_token",value,domain:"localhost",path:"/",httpOnly:true,sameSite:"Lax"}]);
 const rows=JSON.parse(fs.readFileSync(path.join(dir,"case-index.json"),"utf8")).cases;
 for(const row of rows.filter(r=>r.case!=="DRAFT")){
  const response=await context.request.get(`http://localhost:3000/api/platform/bookings/submitted/${row.id}`),data=await response.json();
  if(response.status()!==200||data.data?.id!==row.id)throw Error(`Case detail failed: ${row.case} (${response.status()})`);
  result.reads.push({case:row.case,reference:row.officialReference,status:response.status()});
 }
 const page=await context.newPage();page.on("response",r=>{if(r.status()>=500)result.serverErrors.push({status:r.status(),path:new URL(r.url()).pathname});});
 for(const kind of ["APPLIED_PRICE_AMENDMENT","PENDING_PRICE_AMENDMENT","PARTIAL_CANCELLATION","CANCELLED","LEGACY_NO_SHOW","RESTORATION_PENDING","COLLECTION_CONFIRMATION_PENDING","COLLECTION_CONFIRMATION_APPROVED"]){
  const row=rows.find(r=>r.case===kind);if(!row)continue;
  await page.goto(`http://localhost:3000/bookings?bookingId=${row.id}`,{waitUntil:"domcontentloaded"});
  const dialog=page.getByRole("dialog").first();await dialog.waitFor({state:"visible",timeout:30000});
  await page.waitForTimeout(1000);const text=await dialog.innerText();
  if(!text.includes(row.officialReference)||text.length<200)throw Error(`Case manifest did not load: ${kind}`);
  await page.screenshot({path:path.join(root,`test-results/massive-demo/case-${kind.toLowerCase()}.png`),fullPage:true});
  result.manifests.push({case:kind,reference:row.officialReference,textLength:text.length});
  console.log(JSON.stringify({event:"manifest_checked",case:kind,reference:row.officialReference}));
 }
 result.passed=result.serverErrors.length===0;if(!result.passed)throw Error("Case manifests returned server errors.");
 await context.close();
}finally{await browser.close();if(session)await db.session.deleteMany({where:{id:session.id}});await db.$disconnect();fs.writeFileSync(path.join(dir,"case-browser-results.json"),JSON.stringify(result,null,2));}
console.log(JSON.stringify({passed:result.passed,caseReads:result.reads.length,manifests:result.manifests.length}));
