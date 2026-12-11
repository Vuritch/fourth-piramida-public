import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
const root=resolve(import.meta.dirname,"..");
if(!/^fp_test_finance_browser_[a-z0-9_]+$/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema")??""))throw new Error("Use scripts/test-finance.mjs --browser with its owned schema.");
const api=new URL(process.env.BETTER_AUTH_URL??"http://localhost:4107");
const web=new URL(process.env.WEB_ORIGIN??"http://localhost:3107");
for(const url of [api,web]) {
  if(url.protocol!=="http:"||!["localhost","127.0.0.1"].includes(url.hostname)||!url.port)throw new Error("Finance browser tests require explicit loopback HTTP test ports.");
}
export default defineConfig({testDir:import.meta.dirname,testMatch:process.env.FINANCIAL_HARDENING_BROWSER === "1" ? "financial-hardening.spec.mjs" : process.env.MONTHLY_FINANCE_BROWSER === "1" ? "monthly-finance.spec.mjs" : "finance-workspaces.spec.mjs",workers:1,fullyParallel:false,timeout:90000,
  outputDir:process.env.FINANCE_TEST_EVIDENCE+"/browser-results",reporter:[["list"]],
  use:{baseURL:web.origin,browserName:"chromium",actionTimeout:15000,trace:"on",screenshot:"only-on-failure"},
  webServer:[{command:"node apps/api/dist/server.js",cwd:root,url:new URL("/ready",api).href,env:{...process.env,PORT:api.port,HOST:"127.0.0.1",API_RUN_JOBS:"false"},reuseExistingServer:false,timeout:60000},
    {command:`node apps/web/node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 --port ${web.port}`,cwd:root,url:new URL("/login",web).href,env:{...process.env,NODE_ENV:"production"},reuseExistingServer:false,timeout:60000}]});
