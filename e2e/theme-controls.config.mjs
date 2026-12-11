import {resolve} from "node:path";
import {defineConfig} from "@playwright/test";
if(!/^fp_test_theme_browser_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema")??""))throw Error("Use scripts/test-theme.mjs with its owned schema.");
const root=resolve(import.meta.dirname,"..");
export default defineConfig({testDir:import.meta.dirname,testMatch:"theme-controls.spec.mjs",workers:1,fullyParallel:false,timeout:180000,
  grep:process.env.THEME_TEST_GREP?new RegExp(process.env.THEME_TEST_GREP):undefined,
  outputDir:process.env.THEME_TEST_EVIDENCE+"/browser-results",reporter:[["list"]],
  use:{baseURL:"http://localhost:3137",browserName:"chromium",viewport:{width:1440,height:1000},reducedMotion:"reduce",actionTimeout:15000,trace:"retain-on-failure",screenshot:"only-on-failure"},
  webServer:[
    {command:"node apps/api/dist/server.js",cwd:root,url:"http://localhost:4137/ready",env:{...process.env,PORT:"4137",HOST:"127.0.0.1",API_RUN_JOBS:"false"},reuseExistingServer:false,timeout:60000},
    {command:"node apps/web/node_modules/next/dist/bin/next start apps/web --port 3137",cwd:root,url:"http://localhost:3137/login",env:{...process.env,NODE_ENV:"production"},reuseExistingServer:false,timeout:60000},
  ]});
