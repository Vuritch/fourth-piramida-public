import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createOwnedTestSchema,dropOwnedTestSchema} from './test-schema.mjs';
const require=createRequire(new URL('../packages/database/package.json',import.meta.url));
require('dotenv').config({path:new URL('../.env',import.meta.url),quiet:true});
if(process.env.NODE_ENV==='production')throw Error('Browser fixtures cannot run in production.');
const url=new URL(process.env.TEST_DATABASE_URL??process.env.DATABASE_URL);
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('Browser fixtures require local PostgreSQL.');
url.searchParams.set('schema','fp_test_browser_'+randomUUID().replaceAll('-',''));
const env={...process.env,DATABASE_URL:url.toString(),TEST_DATABASE_URL:url.toString(),TEST_SCHEMA:url.searchParams.get('schema'),NODE_ENV:'test'};
const run=(args)=>{const result=spawnSync(process.execPath,args,{cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;return result.status??1;};
await createOwnedTestSchema(url.toString());
try{
 const prepared=run([fileURLToPath(new URL('local-test.mjs',import.meta.url)),'--prepare-only']);
 if(prepared)process.exitCode=prepared;
 else {const rootRequire=createRequire(new URL('../package.json',import.meta.url));const args=process.argv.slice(2);process.exitCode=run([rootRequire.resolve('@playwright/test/cli'),...(args[0]==='test'?args:['test',...args])]);}
}finally{await dropOwnedTestSchema(url.toString());}
