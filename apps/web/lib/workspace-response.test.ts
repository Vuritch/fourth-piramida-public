import test from "node:test";
import assert from "node:assert/strict";
import { validateReport, validateNotificationFeed, validateNotificationPreferences } from "./workspace-response";

const report = { bookingStates: [{approvalStatus:"CONFIRMED",completionStatus:"NOT_READY",exceptionStatus:"CANCELLED",readinessStatus:"NOT_READY",cancellationStatus:"FULL",count:1,passengers:2}], topProducts:[],originalB2bByCurrency:[],actualCollections:[],ledgerActivity:[],closingBalances:[],pendingFinancialReviews:0,generatedAt:"2026-10-26T00:00:00Z" };
const notice = {id:"n1",category:"BOOKING",priority:"HIGH",title:"Booking update",body:"Review booking",deepLink:"/bookings?bookingId=b1",readAt:null,archivedAt:null,createdAt:"2026-10-26T00:00:00Z"};
test("workspace response guards retain valid empty/populated results and reject malformed nested data before rendering",()=>{
  assert.equal(validateReport(report),report);
  for(const value of [null,{}, {...report,bookingStates:{}},{...report,bookingStates:[{...report.bookingStates[0],count:-1}]},{...report,topProducts:[{name:{secret:true}}]},{...report,closingBalances:[{currencyCode:"USD",signedBalance:{}}]}]) assert.throws(()=>validateReport(value),/Retry the report/);
  const feed={rows:[notice],unreadCount:1,nextCursor:null};assert.equal(validateNotificationFeed(feed),feed);validateNotificationFeed({rows:[],unreadCount:0});
  for(const value of [null,{}, {rows:{},unreadCount:0},{rows:[{...notice,deepLink:{url:"bad"}}],unreadCount:1},{rows:[{...notice,createdAt:"not a date"}],unreadCount:1},{...feed,unreadCount:NaN}]) assert.throws(()=>validateNotificationFeed(value),/Retry notifications/);
  validateNotificationPreferences([{category:"BOOKING",enabled:true}]);assert.throws(()=>validateNotificationPreferences([{category:"BOOKING",enabled:"yes"}]),/Retry preferences/);
});
