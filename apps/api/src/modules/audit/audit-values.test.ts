import assert from "node:assert/strict";
import test from "node:test";
import { auditValues, parseAuditDetail } from "./audit-values.js";
import { csvCell } from "./audit-center.service.js";
test("audit projection redacts nested credentials, document identity and storage while preserving business policy",()=>{
  const result=auditValues({adultCount:2,password:'private',secret:'private',passport:'private',storageKey:'private',identityNumberMode:'REQUIRED',nested:{token:'private',hotel:'Test'},passengers:[{ordinal:0,name:'Guest',ageYears:30,identityNumber:'private'}]});
  assert.equal(result?.['adultCount'],2);assert.equal(result?.['identityNumberMode'],'REQUIRED');assert.equal(result?.['traveler:0:name'],'Guest');
  assert.doesNotMatch(JSON.stringify(result),/private|password|storageKey/);assert.deepEqual(parseAuditDetail('Old recorded reason'),{});
});
test("CSV cells protect formulas, quotations and structured recorded changes",()=>{
  for(const prefix of ['=','+','-','@'])assert.equal(csvCell(' '+prefix+'value'),'"\' '+prefix+'value"');
  assert.equal(csvCell('a"b'),'"a""b"');assert.equal(csvCell(null),'""');assert.equal(csvCell({adultCount:2}),'"{""adultCount"":2}"');
});
test('audit serialization preserves recorded decimal precision',()=>{
  assert.equal(auditValues({rate:{toFixed:()=>"1.23",toString:()=>"1.23456789"}})?.['rate'],'1.23456789');
});
