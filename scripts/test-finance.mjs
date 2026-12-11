import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock, freshTestSchema } from "./test-schema.mjs";
const root=resolve(import.meta.dirname,".."),settings={};
createRequire(root+"/packages/database/package.json")("dotenv").config({path:root+"/.env",processEnv:settings,quiet:true});
if(process.env.NODE_ENV==="production")throw new Error("Local Finance tests must not run in production.");
const browser=process.argv.includes("--browser"),skipBuild=process.argv.includes("--skip-build");
const evidence=process.env.FINANCE_TEST_EVIDENCE??resolve(root,"test-results",`finance-check-${Date.now()}`);mkdirSync(evidence,{recursive:true});
const url=new URL(process.env.TEST_DATABASE_URL ?? settings.DATABASE_URL ?? process.env.DATABASE_URL);
url.searchParams.set("schema",freshTestSchema(browser?"fp_test_finance_browser":"fp_test_finance_regression"));
if(!["127.0.0.1","localhost","[::1]"].includes(url.hostname))throw new Error("Finance verification requires local PostgreSQL.");
const env={...process.env,FINANCIAL_HARDENING_BROWSER:process.argv.includes("--hardening")?"1":"0",MONTHLY_FINANCE_BROWSER:process.argv.includes("--monthly")?"1":"0",DATABASE_URL:url.href,TEST_DATABASE_URL:url.href,NODE_ENV:"test",API_RUN_JOBS:"false",FX_PROVIDER:"DISABLED",
  BETTER_AUTH_SECRET:"fictional-finance-workspace-test-secret-32chars",BETTER_AUTH_URL:"http://localhost:4107",WEB_ORIGIN:"http://localhost:3107",API_INTERNAL_URL:"http://localhost:4107",REQUIRE_PLATFORM_MFA:"false",
  SMTP_HOST:"127.0.0.1",SMTP_PORT:"1",SMTP_FROM:"test@example.invalid",SMTP_USER:"",SMTP_PASSWORD:"",SMTP_SECURE:"false",SMTP_REQUIRE_TLS:"false",GOOGLE_CLIENT_ID:"",GOOGLE_CLIENT_SECRET:"",
  DATA_ENCRYPTION_KEY:Buffer.alloc(32,7).toString("base64"),DOCUMENT_LOCAL_DIR:evidence+"/private-documents",DOCUMENT_S3_BUCKET:"",DOCUMENT_S3_REGION:"",NEXT_DIST_DIR:".next-finance-fixed",FINANCE_TEST_EVIDENCE:evidence};
async function run(name,command,args,cwd=root){const log=evidence+"/"+name+".log";writeFileSync(log,"");const code=await new Promise((done,reject)=>{const c=spawn(command,args,{cwd,env,windowsHide:true,shell:command==="pnpm.cmd"});for(const s of[c.stdout,c.stderr])s.on("data",b=>appendFileSync(log,b));c.once("error",reject);c.once("close",done);});console.log(`${name}: ${code===0?"passed":"failed"} (${log})`);if(code!==0)throw Error(name+" failed");}
const pnpm=process.platform==="win32"?"pnpm.cmd":"pnpm";
if(!await createOwnedTestSchema(url.href))throw Error("Refusing an existing schema");
try{
 await withTestMigrationLock(url.href,()=>run("migrations",pnpm,["exec","prisma","migrate","deploy","--config","prisma7.config.ts"],root+"/packages/database"));
 if(!skipBuild){await run("api-build",pnpm,["--filter","@fourth-piramida/api","build"]);if(browser)await run("web-build",pnpm,["--filter","@fourth-piramida/web","build"]);}
 if(browser)await run("browser",pnpm,["exec","playwright","test","--config","e2e/finance-workspaces.config.mjs"]);
 else await run("regressions",process.execPath,["scripts/test-api.mjs","--integration",...['partner-ledger','partner-statement','partner-statement-reconciliation','dispute','history-paging','partner-payment-terms','customer-collection','statement-notifications','workspace-hardening','monthly-finance','financial-flow-hardening','monthly-close-volume'].map(s=>`src/modules/finance/${s}.integration.test.ts`),'src/modules/bookings/booking-financial-retry.integration.test.ts']);
}finally{await dropOwnedTestSchema(url.href);writeFileSync(evidence+"/cleanup.json",JSON.stringify({schema:url.searchParams.get("schema"),dropped:true}));}
