import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
let directory, getPublicCatalog;
before(async()=>{
  directory=fs.mkdtempSync(path.join(os.tmpdir(),"fp-public-catalog-tests-"));
  const file=path.join(directory,"catalog.mjs");
  await build({entryPoints:[path.join(root,"apps/web/lib/public-catalog.ts")],outfile:file,bundle:true,platform:"node",format:"esm",
    banner:{js:"const fetch = (...args) => globalThis.catalogFetch(...args);"},
    plugins:[{name:"server-stubs",setup(builder){
      builder.onResolve({filter:/^(server-only|@\/lib\/(internal-api-proxy|localization-server))$/},args=>({path:args.path,namespace:"fixture"}));
      builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:args.path==="server-only"?"":args.path.endsWith("internal-api-proxy")
        ? 'export const getInternalApiUrl=()=>"http://api.invalid";':'export const serverLocalization=async()=>({locale:"ar"});',loader:"js"}));
    }}]});
  ({getPublicCatalog}=await import(pathToFileURL(file).href));
});
after(()=>{delete globalThis.catalogFetch;if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith("fp-public-catalog-tests-"))fs.rmSync(directory,{recursive:true});});

const page = (items, total = 205) => ({ items, total, catalogTotal: total, nextPage: 2,
  categories: [{ code: "HISTORY", name: "History", sortOrder: 1, count: total }], cities: [{ name: "Cairo", count: total, image: null }], cheapest: null });
test("Server loader sends one bounded page with complete facets and preserves locale and filters", async () => {
  const calls=[];
  globalThis.catalogFetch=async(url,options)=>{ calls.push({url:new URL(url),signal:options.signal}); return Response.json({data:page(Array.from({length:12},(_,i)=>({id:String(i),code:"TOUR-"+i}))) }); };
  const result=await getPublicCatalog({query:"pyramids",page:"2"});
  assert.equal(result.error,null); assert.equal(result.trips.length,12); assert.equal(result.page.total,205); assert.equal(calls.length,1);
  assert.equal(calls[0].url.pathname,"/api/public/catalog/browse"); assert.equal(calls[0].url.searchParams.get("locale"),"ar");
  assert.equal(calls[0].url.searchParams.get("query"),"pyramids"); assert.equal(calls[0].url.searchParams.get("page"),"2");
});
for(const failure of ["503","malformed","connection failure"]) test("Server loader returns recoverable empty state after "+failure,async()=>{
  globalThis.catalogFetch=async()=>{ if(failure==="503")return new Response("Unavailable",{status:503}); if(failure==="connection failure")throw new Error("Connection failed"); return Response.json({data:{items:[]}}); };
  const result=await getPublicCatalog();assert.ok(result.error);assert.deepEqual(result.trips,[]);assert.equal(result.page.total,0);
});
