import test from "node:test";
import assert from "node:assert/strict";
import { financePeriod,financeMonth,cairoDate,apiPermissions } from "@fourth-piramida/access";
import {periodInput} from "./finance-period.js";
test("Cairo finance month includes the full last day and handles leap years and year rollover",()=>{
  assert.equal(financeMonth(new Date("2026-11-30T21:59:59.999Z")),"2026-11");
  assert.equal(financeMonth(new Date("2026-11-30T22:00:00Z")),"2026-12");
  for(const month of ["2028-02","2027-02","2026-04","2026-12"]){const p=financePeriod({period:"MONTH",month});assert.equal(cairoDate(p.from!),`${month}-01`);assert.equal(cairoDate(new Date(p.to!.getTime()-1)).slice(0,7),month);}
  assert.equal(financePeriod({period:"PREVIOUS_MONTH"},new Date("2027-01-10")).month,"2026-12");
  const range=financePeriod({period:"CUSTOM",from:"2028-02-29",to:"2028-02-29"});assert.equal(range.to!.getTime()-range.from!.getTime(),86400000);
  assert.throws(()=>financePeriod({period:"CUSTOM",from:"2027-02-29",to:"2027-03-01"}));
  assert.throws(()=>financePeriod({period:"MONTH",month:"2026-13"}));
});
test("malformed financial periods produce a validation response rather than a server failure",()=>{
  for(const input of [{period:[]},{period:"CUSTOM",from:"2026-11-30",to:"2026-11-01"},{period:"MONTH",month:"invalid"}])assert.throws(()=>periodInput(input),{code:"INVALID_FINANCIAL_PERIOD",status:422});
});
test("monthly summaries and exports retain Finance access boundaries",()=>{
  assert.deepEqual(apiPermissions("GET","/api/partner/bookings/monthly-summary"),["finance.view"]);
  assert.deepEqual(apiPermissions("GET","/api/partner/bookings/monthly-export"),["finance.export"]);
  assert.deepEqual(apiPermissions("GET","/api/platform/finance/partners/id/monthly-export"),["finance.export"]);
  assert.deepEqual(apiPermissions("GET","/api/platform/bookings/partner-wallet-warnings"),["bookings.view"]);
});
