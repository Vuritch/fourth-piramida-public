import assert from "node:assert/strict";
import test from "node:test";
import {restorationCase,allocateRestoration,type RestoreAllocation} from "./booking-restoration-allocation.js";
const amount=(value:string)=>({toFixed:()=>value});
const baseLines=[{kind:"BASE",code:"ADULT",quantity:2,amountUsd:"100.00",totalUsd:"200.00"},{kind:"BASE",code:"CHILD",quantity:1,amountUsd:"50.00",totalUsd:"50.00"}];
function record(entitlement="250.00",fee="50.00",infants=0){return {id:"case-1",status:"APPLIED",affectedAdultCount:2,affectedChildCount:1,affectedInfantCount:infants,affectedEntitlementAmount:amount(entitlement),finalAmount:amount(fee),proposedAmount:amount(fee),currencyCode:"USD",policySnapshot:{beforeCounts:{adultCount:2,childCount:1,infantCount:infants},restoration:{details:{travelerCounts:{adultCount:2,childCount:1,infantCount:infants},lines:baseLines},selectedOptionChoiceIds:[],selectedOptionQuantities:{},consumedOptionChoiceIds:[]},extraServiceCancellations:{},retainedConsumedAmount:"0.00"}};}
test("restoration uses age price weights, including a zero-price infant",()=>{
 const row=record("250.00","50.00",1),value=restorationCase(row,[],{}),infant=value.travelers.find(g=>g.age==="infantCount")!;
 const selected=allocateRestoration(value,{caseId:row.id,travelerKeys:[infant.key]});assert.equal(selected.allocation.entitlement,"0.00");assert.equal(selected.allocation.reversedFee,"0.00");
 const adult=allocateRestoration(value,{caseId:row.id,travelerKeys:[value.travelers.find(g=>g.age==="adultCount")!.key]});assert.equal(adult.allocation.entitlement,"100.00");assert.equal(adult.allocation.reversedFee,"20.00");
});
test("repeated restoration carries rounding residuals so discounted accepted totals reconcile exactly",()=>{
 const row=record("99.99","33.33"),allocations:RestoreAllocation[]=[];let charge=3333,restored=0,reversed=0;
 for(let i=0;i<3;i++){
  const value=restorationCase({...row,finalAmount:amount((charge/100).toFixed(2))},[{after:{allocations}}],{});
  const selected=allocateRestoration(value,{caseId:row.id,travelerKeys:[value.travelers[0]!.key]});allocations.push(selected.allocation);
  const fee=Math.round(Number(selected.allocation.reversedFee)*100);charge-=fee;reversed+=fee;restored+=Math.round(Number(selected.allocation.entitlement)*100);
 }
 assert.equal(restored,9999);assert.equal(reversed,3333);assert.equal(charge,0);
});
test("consumed passenger extras remain charged until the complete service entitlement is restored",()=>{
 const row=record("275.00","55.00");
 const policy=row.policySnapshot as any;policy.retainedConsumedAmount="25.00";policy.restoration.consumedOptionChoiceIds=["lunch"];policy.restoration.selectedOptionChoiceIds=["lunch"];
 policy.restoration.details.lines=[...baseLines,{kind:"ADDON",code:"EXTRA:lunch:ADULT",choiceId:"lunch",pricingUnit:"PER_PASSENGER",chargeUnit:"ADULT",eligibility:{adults:true,children:true,infants:false},quantity:2,amountUsd:"10.00",totalUsd:"20.00"},{kind:"ADDON",code:"EXTRA:lunch:CHILD",choiceId:"lunch",pricingUnit:"PER_PASSENGER",chargeUnit:"CHILD",eligibility:{adults:true,children:true,infants:false},quantity:1,amountUsd:"5.00",totalUsd:"5.00"}];
 const value=restorationCase(row,[],{}),selected=allocateRestoration(value,{caseId:row.id,travelerKeys:[value.travelers[0]!.key]});assert.equal(selected.allocation.entitlement,"100.00");assert.equal(selected.allocation.reversedFee,"12.00");
 assert.equal(Object.keys(selected.allocation.extraQuantities).length,0);assert.ok(Number(value.remainingFee)/100-Number(selected.allocation.reversedFee)>=25);
});
test("ambiguous unconsumed extras require explicit age quantities and enforce both bounds",()=>{
 const row=record();(row.policySnapshot as any).extraServiceCancellations={lunch:{adultCount:1,childCount:0,infantCount:0}};
 const value=restorationCase(row,[],{}),key=value.travelers.find(g=>g.age==="adultCount")!.key;
 assert.equal(allocateRestoration(value,{caseId:row.id,travelerKeys:[key]}).needsSelection,true);
 assert.throws(()=>allocateRestoration(value,{caseId:row.id,travelerKeys:[key],extraQuantities:{lunch:{adultCount:2,childCount:0,infantCount:0}}}),/quantities/);
 assert.equal(allocateRestoration(value,{caseId:row.id,travelerKeys:[key],extraQuantities:{lunch:{adultCount:1,childCount:0,infantCount:0}}}).needsSelection,false);
});
