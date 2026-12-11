import assert from "node:assert/strict";
import test from "node:test";
import { forwardedApiHeaders } from "./internal-api-proxy.js";
import { uiCatalog } from "../../../packages/localization/src/catalog.js";
import * as localization from "../../../packages/localization/src/index.js";

test("evidence retry identity survives the web proxy without forwarding arbitrary privileged headers",()=>{
  const result=forwardedApiHeaders(new Headers({"x-upload-request-id":"00112233-4455-4677-8899-aabbccddeeff","x-file-name":"proof.pdf","x-visibility":"SHARED","x-admin-override":"true"}));
  assert.equal(result.get("x-upload-request-id"),"00112233-4455-4677-8899-aabbccddeeff");
  assert.equal(result.get("x-admin-override"),null);
});

test("Finance, Statements and Disputes Arabic defaults cover their registered interface copy and preserve placeholders",()=>{
  const defaults:Record<string,string>={...localization.platformDictionary("ar")};
  for(const [name,value] of Object.entries(localization)) if(name.endsWith("Defaults") && typeof value === "function") Object.assign(defaults,(value as (locale:string)=>Record<string,string>)("ar"));
  const names=["finance-workspace","statement-workspace","dispute-workspace","finance-balances-panel","dispute-case-controls","bank-payment-evidence-fields"];
  const entries=uiCatalog.filter(e=>e.locations.some(p=>names.some(name=>p.includes(name))));
  const missing=entries.filter(e=>/[A-Za-z]{3}/.test(e.source)&&!defaults[e.source]);
  assert.deepEqual(missing.map(e=>e.source),[]);
  const placeholders=(s:string)=>[...s.matchAll(/\{[A-Za-z][\w]*\}/g)].map(m=>m[0]).sort();
  for(const e of entries)if(defaults[e.source])assert.deepEqual(placeholders(defaults[e.source]!),placeholders(e.source),e.source);
});
