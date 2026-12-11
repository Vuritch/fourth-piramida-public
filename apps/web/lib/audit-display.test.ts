import assert from "node:assert/strict";
import test from "node:test";
import { auditChanges,auditDateRange,auditTitle,validateAuditResult,auditFieldLabels,auditTitles,auditRecordTypes } from "./audit-display";
import {uiCatalog} from '../../../packages/localization/src/catalog';
test('every audit title and field label is available in the downloadable translation catalog',()=>{
  const sources=new Set(uiCatalog.map(row=>row.source));for(const source of [...Object.values(auditTitles),...Object.values(auditFieldLabels),...Object.values(auditRecordTypes)])assert.ok(sources.has(source),source);
});
test("inclusive audit presets use exactly the labelled UTC calendar dates",()=>{
  for(const days of [7,30,90]){const r=auditDateRange(days,new Date('2026-10-11T08:00:00Z'));assert.equal((Date.parse(r.to)-Date.parse(r.from))/86400000+1,days);}
});
test("audit changes omit unchanged values and internal versions while keeping actual removed values",()=>{
  assert.deepEqual(auditChanges({before:{adultCount:2,roomNumber:'123',bookingVersion:1},after:{adultCount:4,roomNumber:'123',bookingVersion:2}}).map(c=>c.key),['adultCount']);
  assert.deepEqual(auditChanges({before:{roomNumber:'123'},after:{roomNumber:null}}),[{key:'roomNumber',before:'123',after:null,hasBefore:true}]);
});
test("audit titles describe recorded outcomes without dispatch, ledger or rejected-change claims",()=>{
  for(const [action,title]of [['PICKUP_ASSIGNED','Pickup details updated'],['FX_RATE_OVERRIDDEN','Exchange rate overridden'],['AMENDMENT_REJECTED','Amendment rejected'],['RESOLVE','Dispute resolved'],['PARTNER_PROFILE_CHANGED','Partner profile updated'],['AVAILABILITY_UPDATED',"Tour Time Slot availability updated"]])assert.equal(auditTitle({action:action!,category:'FINANCE',entityType:'BOOKING'}),title);
  assert.equal(auditTitle({action:'FUTURE_ACTION',category:'SECURITY',entityType:'USER'}),'Security activity recorded');
});
test("malformed audit success responses are rejected before rendering",()=>{
  assert.equal(validateAuditResult({items:[],total:0,stats:{},page:1,pageSize:50,nextCursor:null,asOf:'2026-10-11T08:00:00Z'}),true);
  for(const invalid of [{items:[],total:-1},{items:[{occurredAt:'invalid'}]},null,{items:[],total:0,stats:{BOOKING:'many'},page:1,pageSize:50,nextCursor:null,asOf:'bad'}])assert.equal(validateAuditResult(invalid),false);
});
