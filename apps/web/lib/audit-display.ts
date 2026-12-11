export type AuditValue = string | number | boolean | null | AuditValue[] | { [key:string]:AuditValue };
export type AuditEvent = { id:string; eventKey:string; source:string; occurredAt:string; category:string; entityType:string; entityId:string;
  action:string; outcome:string; actorId:string|null; actorName:string|null; actorEmail:string|null; actorRole:string|null; actorKind:string;
  actorIdentityRecorded:boolean; partnerCompanyId:string|null; partnerName:string|null; bookingId:string|null; bookingReference:string|null;
  productId:string|null; productName:string|null; before:Record<string,AuditValue>|null; after:Record<string,AuditValue>|null;
  reason:string|null; context:Record<string,AuditValue>|null; requestId:string|null; detailsAvailable:boolean; valueLabels:Record<string,string> };
export type AuditResult = {items:AuditEvent[];total:number;stats:Record<string,number>;page:number;pageSize:number;nextCursor:string|null;asOf:string;hasSeedEvents?:boolean};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function validValue(v:unknown,depth=0):boolean {return depth<=10&&(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||Array.isArray(v)&&v.every(x=>validValue(x,depth+1))||object(v)&&Object.values(v).every(x=>validValue(x,depth+1)));}
export function validateAuditResult(v:unknown):v is AuditResult {
  if(!object(v)||!Array.isArray(v['items'])||v['items'].length>500)return false;
  const validItems=v['items'].every((e:unknown)=>object(e)&&['id','eventKey','source','category','entityType','entityId','action','outcome','actorKind'].every(k=>typeof e[k]==='string')&&
    typeof e['occurredAt']==='string'&&Number.isFinite(Date.parse(e['occurredAt']))&&['actorId','actorName','actorEmail','actorRole','partnerCompanyId','partnerName','bookingId','bookingReference','productId','productName','reason','requestId'].every(k=>e[k]===null||typeof e[k]==='string')&&
    ['before','after','context'].every(k=>e[k]===null||object(e[k])&&validValue(e[k]))&&object(e['valueLabels'])&&Object.values(e['valueLabels']).every(x=>typeof x==='string')&&typeof e['detailsAvailable']==='boolean'&&typeof e['actorIdentityRecorded']==='boolean');
  return validItems&&Number.isSafeInteger(v['total'])&&Number(v['total'])>=0&&Number.isInteger(v['page'])&&Number(v['page'])>=1&&Number.isInteger(v['pageSize'])&&Number(v['pageSize'])>=1&&object(v['stats'])&&Object.values(v['stats']).every(n=>Number.isSafeInteger(n)&&Number(n)>=0)&&
    (v['nextCursor']===null||typeof v['nextCursor']==='string')&&typeof v['asOf']==='string'&&Number.isFinite(Date.parse(v['asOf']))&&
    (v['hasSeedEvents']===undefined||typeof v['hasSeedEvents']==='boolean');
}
export const auditTitles:Record<string,string>={
 BOOKING_CREATED:'Booking created',BOOKING_SUBMITTED:'Booking submitted',BOOKING_CONFIRMED:'Booking confirmed',BOOKING_REJECTED:'Booking rejected',BOOKING_WITHDRAWN:'Booking withdrawn',BOOKING_RESUBMITTED:'Booking resubmitted',BOOKING_UNDER_REVIEW:'Booking review started',BOOKING_CHANGES_REQUESTED:'Booking changes requested',
 BOOKING_CORRECTED:'Booking details updated',BOOKING_REQUEST_UPDATED:'Partner updated booking before confirmation',AMENDMENT_REVISED:'Partner updated amendment request',AMENDMENT_WITHDRAWN:'Requested changes withdrawn',AMENDMENT_REQUESTED:'Amendment requested',AMENDMENT_REVIEW_STARTED:'Amendment review started',AMENDMENT_APPLIED:'Amendment approved and applied',AMENDMENT_REJECTED:'Amendment rejected',AMENDMENT_INVALIDATED:'Amendment closed',
 PICKUP_ASSIGNED:'Pickup details updated',OPERATIONALLY_COMPLETED:'Tour completed',BOOKING_READINESS_UPDATED:'Readiness changed',BOOKING_MISSING_REQUIREMENTS_WARNED:'Missing requirements warning',BOOKING_REQUIREMENT_WAIVED:'Requirement waived',
 CANCELLATION_REQUESTED:'Cancellation requested',CANCELLATION_APPROVED:'Cancellation approved',CANCELLATION_REJECTED:'Cancellation rejected',CANCELLATION_APPLIED:'Cancellation applied',CANCELLATION_WAIVED:'Cancellation waived',CANCELLATION_OVERRIDDEN:'Cancellation overridden',CANCELLATION_WITHDRAWN:'Cancellation withdrawn',
 NO_SHOW_REQUESTED:'No-show requested',NO_SHOW_APPROVED:'No-show approved',NO_SHOW_REJECTED:'No-show rejected',NO_SHOW_APPLIED:'No-show applied',NO_SHOW_WAIVED:'No-show waived',NO_SHOW_OVERRIDDEN:'No-show overridden',
 DAILY_FX_FETCHED:'Daily exchange rate recorded',FX_RATE_OVERRIDDEN:'Exchange rate overridden',FX_RATE_CREATED:'Commercial exchange rate created',COLLECTION_PAYMENT:'Customer payment recorded',COLLECTION_REVERSAL:'Customer payment reversed',COLLECTION_FX_APPROVED:'Collection conversion approved',
 COMMERCIAL_ACCEPTED:'Commercial terms accepted',COMMERCIAL_REVISED:'Commercial terms revised',TRANSFER_PAYMENT:'Partner payment recorded',TRANSFER_PAYOUT:'Partner payout recorded',PAYMENT_TERMS_CHANGED:'Payment terms changed',
 RESOLVE:'Dispute resolved',REJECT:'Dispute rejected',CLOSE:'Dispute closed',ESCALATE:'Dispute escalated',DISPUTE_OPENED:'Dispute opened',
 DOCUMENT_UPLOADED:'Document uploaded',DOCUMENT_APPROVED:'Document accepted',DOCUMENT_REJECTED:'Document rejected',DOCUMENT_REMOVED:'Document removed',DOCUMENT_REMOVAL_REQUESTED:'Document removal requested',
 PARTNER_PROFILE_CHANGED:'Partner profile updated',PRODUCT_PROFILE_CHANGED:'Tour details updated',AVAILABILITY_UPDATED:"Tour Time Slot availability updated",AVAILABILITY_SUSPENDED:'Tour availability suspended',AVAILABILITY_RESTORED:'Tour availability restored',STOP_SELL:'Sales stopped',STOP_SELL_RELEASED:'Sales reopened',
 GUIDE_SCHEDULE_APPLIED:'Guide language schedule added',GUIDE_SCHEDULE_CLEARED:'Guide language schedule removed',GUIDE_ASSIGNED:'Guide language availability updated',GUIDE_ASSIGNMENT_REMOVED:'Guide language availability removed',
 LANGUAGE_CREATED:'Language added',LANGUAGE_UPDATED:'Language settings updated',LANGUAGE_PREFERENCE_CHANGED:'Language preference changed',UI_TRANSLATION_CHANGED:'Interface translation updated',PRODUCT_TRANSLATION_CHANGED:'Tour translation updated',CATEGORY_TRANSLATION_CHANGED:'Category translation updated',TRANSLATIONS_IMPORTED:'Translations imported',
 EXTRA_SERVICE_CREATED:'Extra service added',EXTRA_SERVICE_UPDATED:'Extra service updated',EXTRA_SERVICE_CONSUMED:'Extra service marked consumed',BOOKING_TAG_CREATED:'Booking tag added',BOOKING_TAG_UPDATED:'Booking tag updated',
 CAPACITY_HELD:'Capacity held',CAPACITY_CONFIRMED:'Capacity confirmed',CAPACITY_RELEASED:'Capacity released',BASE_PRICE_CREATED:'Tour price added',PARTNER_PRICE_CREATED:'Partner tour price added',COMPONENT_PRICE_CREATED:'Component price added',PARTNER_COMPONENT_PRICE_CREATED:'Partner component price added',OPTION_PRICE_CREATED:'Extra service price added',PARTNER_OPTION_PRICE_CREATED:'Partner extra service price added',PROMOTION_REDEEMED:'Promotion applied',
 PRODUCT_PUBLISHED:'Tour published',PRODUCT_UNPUBLISHED:'Tour unpublished',PRODUCT_ARCHIVED:'Tour archived',PARTNER_ACTIVE:'Partner activated',PARTNER_SUSPENDED:'Partner suspended',PARTNER_ARCHIVED:'Partner archived',PASSENGER_POLICY_CHANGED:'Traveler requirements updated',EXCEPTION_RULES_REVISED:'Cancellation and no-show rules updated',
};
export function auditTitle(e:Pick<AuditEvent,'action'|'category'|'entityType'>){return auditTitles[e.action]??(e.entityType==='LEDGER_ENTRY'?'Financial movement recorded':e.category==='SECURITY'?'Security activity recorded':e.category==='COMMUNICATIONS'?'Communications activity recorded':e.category==='LOCALIZATION'?'Localization activity recorded':e.category==='CATALOG'?'Tour configuration updated':e.category==='STATEMENT'?'Statement activity recorded':e.category==='DISPUTE'?'Dispute activity recorded':e.category==='PARTNER'?'Partner activity recorded':'Platform activity recorded');}
Object.assign(auditTitles,{CANCELLATION_REQUEST_WITHDRAWN:'Cancellation request withdrawn',CANCELLATION_DECIDED:'Cancellation decision recorded',PRODUCT_ACCESS_UPDATED:'Partner tour access updated',AGE_BANDS_UPDATED:'Traveler age bands updated',DOCUMENT_REQUIREMENTS_UPDATED:'Document requirements updated',TOUR_IMAGE_ADDED:'Tour image added',TOUR_IMAGE_UPDATED:'Tour image updated',TOUR_IMAGE_REMOVED:'Tour image removed',CATEGORY_CREATED:'Category added',CATEGORY_UPDATED:'Category updated',PRODUCT_CREATED:'Tour created',PRODUCT_COPIED:'Tour copied',PARTNER_CREATED:'Partner created',PRICE_COMPONENT_CREATED:'Price component added',PRICE_COMPONENT_UPDATED:'Price component updated',OPTION_GROUP_CREATED:'Option group added',OPTION_GROUP_UPDATED:'Option group updated',OPTION_CHOICE_CREATED:'Option added',OPTION_CHOICE_UPDATED:'Option updated',PROMOTION_CREATED:'Promotion added',PROMOTION_UPDATED:'Promotion updated',NOTIFICATION_PREFERENCE_CHANGED:'Notification preference changed',MESSAGE_SENT:'Business message sent'});
Object.assign(auditTitles,{NO_SHOW_REQUEST_WITHDRAWN:'No-show request withdrawn',PARTNER_PRICE_CLEARED:'Partner tour price removed',PARTNER_COMPONENT_PRICE_CLEARED:'Partner component price removed',PARTNER_OPTION_PRICE_CLEARED:'Partner extra-service price removed'});
Object.assign(auditTitles,{PAYMENT_METHOD_UPDATED:'Payment method updated',CURRENCY_SETTINGS_UPDATED:'Settlement currency settings updated',MFA_ENABLED:'Two-factor authentication enabled',MFA_DISABLED:'Two-factor authentication disabled',GROUP_CREATED:'Partner group created',GROUP_UPDATED:'Partner group updated',GROUP_MEMBERS_CHANGED:'Partner group membership updated',OPERATOR_REMOVED:'Partner operator access removed'});
Object.assign(auditTitles,{BOOKING_DRAFT_UPDATED:'Booking draft updated',BOOKING_DRAFT_DELETED:'Booking draft deleted'});
Object.assign(auditTitles,{GUIDE_SCHEDULE_REMOVED:'Guide language schedule removed',GUIDE_ASSIGNMENT_DELETED:'Guide language availability removed',GUEST_LANGUAGES_UPDATED:'Tour languages updated',BOOKING_GUIDE_UPDATED:'Booking language coverage updated'});
Object.assign(auditTitles,{EMAIL_SENT:'Email sent',EMAIL_RETRIED:'Email delivery retried',EMAIL_FORWARDED:'Email forwarded',QUEUE_FLUSHED:'Email queue flushed',BULK_RETRY_FAILED:'Failed emails retried',QUEUE_EXPIRED_CLEARED:'Expired emails cleared'});

export const auditFieldLabels:Record<string,string>={approvalStatus:'Approval status',status:'Status',readinessStatus:'Readiness',completionStatus:'Tour status',adultCount:'Adults',childCount:'Children',infantCount:'Infants',serviceDate:'Service date',departureLocalTime:'Tour Time Slot',serviceStartsAt:'Tour starts',serviceEndsAt:'Tour ends',serviceTimeZone:'Tour timezone',productId:'Tour',roomNumber:'Room number',pickupHotelName:'Hotel name',guestLanguageCode:'Guide language',languageCode:'Language',leadGuestName:'Lead traveler',leadGuestPhone:'WhatsApp number',partnerReference:'Partner reference',customerCollectionMode:'Customer collected by',expectedFpCollectionAmount:'Expected FP Collection',customerCurrencyCode:'Collection currency',settlementAmount:'Partner price',settlementCurrencyCode:'Settlement currency',amount:'Amount',currencyCode:'Currency',reviewStatus:'Document status',pickupLocalTime:'Pickup time',pickupPartnerNote:'Partner pickup note',pickupInternalNote:'Internal pickup note',selectedOptionChoiceIds:'Selected extra services',selectedOptionQuantities:'Extra-service quantities',consumedOptionChoiceIds:'Consumed extra services',tagIds:'Booking tags',customTags:'Custom tags',notes:'Booking notes',affectedAdultCount:'Affected adults',affectedChildCount:'Affected children',affectedInfantCount:'Affected infants',name:'Name',displayName:'Display name',legalName:'Legal name',country:'Country',city:'City',website:'Website',businessType:'Business type',contactName:'Contact name',contactEmail:'Contact email',contactPhone:'Contact phone',preferredSettlementCurrency:'Settlement currency',durationMinutes:'Duration (minutes)',bookingCutoffMinutes:'Booking cutoff (minutes)',serviceLocation:'Location',bookingUnit:'Booking unit',guestLanguageCodes:'Guide languages',partnerAccessMode:'Partner access',guideLanguageMode:'Guide language mode',policy:'Availability policy',seasons:'Operating seasons',dateOverrides:'Date overrides',departureRules:"Tour Time Slot rules",departureExceptions:"Tour Time Slot exceptions",weekdays:'Days of the week',localTime:'Tour Time Slot',startDate:'Start date',endDate:'End date',isActive:'Active',isStopped:'Sales stopped',isSuspended:'Suspended',capacityMode:'Capacity mode',defaultCapacity:'Default capacity',capacityLimit:'Capacity limit',timeZone:'Timezone',mode:'Mode',offsetDays:'Offset days',label:'Label',description:'Description',extraPricingUnit:'Pricing unit',eligibleAdults:'Eligible adults',eligibleChildren:'Eligible children',eligibleInfants:'Eligible infants',partnerSelectable:'Available to partners',minQuantity:'Minimum quantity',maxQuantity:'Maximum quantity',sortOrder:'Display order',translation:'Translation',messageKey:'Message key',isEnabled:'Enabled',isDefault:'Default language',nativeName:'Native name',direction:'Text direction',requireBusinessContent:'Require translated tour content',locale:'Language',shortDescription:'Short description',highlights:'Highlights',included:'Included',notIncluded:'Not included',pickupInformation:'Pickup information',cancellationCopy:'Cancellation information',baseUsdAmount:'Tour total (USD)',addonUsdAmount:'Extra-service total (USD)',discountUsdAmount:'Discount (USD)',finalUsdAmount:'Total (USD)',effectiveFrom:'Effective from',preferredLanguageCode:'Interface language',reviewVersion:'Review version',bookingVersion:'Booking version',requirementKey:'Requirement',imported:'Translations updated'};
const canonical=(v:unknown):string|undefined=>JSON.stringify(v,(_key,x:unknown)=>object(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
export function auditChanges(e:Pick<AuditEvent,'before'|'after'>){return [...new Set([...Object.keys(e.before??{}),...Object.keys(e.after??{})])].filter(k=>!['bookingVersion','reviewVersion','extraConfigVersion','appliedAmendmentId','amendmentId','id','createdByUserId','updatedByUserId','uploadedByUserId'].includes(k)&&canonical(e.before?.[k])!==canonical(e.after?.[k])).map(key=>({key,before:e.before?.[key],after:e.after?.[key],hasBefore:!!e.before&&key in e.before}));}
export const auditOutcomes:Record<string,string>={REQUESTED:'Requested',APPLIED:'Applied',APPROVED:'Approved',COMPLETED:'Completed',REJECTED:'Rejected',WITHDRAWN:'Withdrawn',CLOSED:'Closed',REVIEWING:'In review',RECORDED:'Recorded',SYSTEM:'System activity'};
export const auditCategories:Record<string,string>={BOOKING:'Bookings',PICKUP:'Pickup',CAPACITY:'Capacity',FINANCE:'Finance',PRICING:'Pricing',STATEMENT:'Statements',DISPUTE:'Disputes',CATALOG:'Tours and catalog',SETTINGS:'Settings',SECURITY:'Security',PARTNER:'Partners',LOCALIZATION:'Localization',MESSAGES:'Messages',COMMUNICATIONS:'Communications & Mail',SEED:'Demo data'};
export const auditRecordTypes:Record<string,string>={BOOKING:'Bookings',BOOKING_AMENDMENT:'Amendments',BOOKING_EXCEPTION:'Cancellation / No-show',booking_document:'Documents',BOOKING_TAG:'Booking tags',LEDGER_ENTRY:'Financial movements',CUSTOMER_COLLECTION:'Customer payments',COLLECTION_CONVERSION:'Collection conversions',PARTNER_TRANSFER:'Partner payments',COMMERCIAL_SNAPSHOT:'Accepted commercial terms',COMMERCIAL_REVISION:'Commercial terms',PRODUCT:'Tours',CATEGORY:'Categories',PRICE_COMPONENT:'Price components',OPTION_GROUP:'Option groups',OPTION_CHOICE:'Options',EXTRA_SERVICE:'Extra services',PROMOTION:'Promotions',GUIDE_ASSIGNMENT:'Guide language availability',LANGUAGE:'Languages',UI_TRANSLATION:'Interface translations',PARTNER_COMPANY:'Partners',PARTNER_GROUP:'Partner groups',USER:'Users',STATEMENT:'Statements',DISPUTE:'Disputes',LIVE_FX_RATE:'Exchange rates',COMMERCIAL_FX_RATE:'Commercial exchange rates',PAYMENT_METHOD:'Payment methods',CURRENCY:'Currencies',BUSINESS_MESSAGE:'Business messages',OUTBOUND_MAIL:'Emails'};
export function auditDateRange(days:number,now=new Date()){const to=now.toISOString().slice(0,10);const from=new Date(Date.parse(to+'T00:00:00Z')-(days-1)*86400000).toISOString().slice(0,10);return {from,to};}

Object.assign(auditFieldLabels,{finalAmount:'Decided fee',proposedAmount:'Policy fee',rules:'Rules',departureTimes:"Tour Time Slots",unlimited:'No end date',specificDates:'Dates',reason:'Reason',live:'Published tour',ageBands:'Traveler age bands',documentRequirements:'Document requirements',code:'Code',cover:'Cover image',galleryImage:'Gallery image',image:'Image',sourceUrl:'Image URL',altText:'Image description',body:'Message',visibility:'Visibility',isRequired:'Required',allowMultiple:'Allow multiple documents',adultRequirement:'Adult requirement',childRequirement:'Child requirement',infantRequirement:'Infant requirement',minAgeYears:'Minimum age',maxAgeYears:'Maximum age',minGuests:'Minimum guests',maxGuests:'Maximum guests',isIncluded:'Included',selectionMode:'Selection mode',discountKind:'Discount type',discountValue:'Discount value',validFrom:'Valid from',validTo:'Valid until',serviceFrom:'First service date',serviceTo:'Last service date',allowStacking:'Allow combined discounts',appliesToAddons:'Applies to extra services',usageLimit:'Usage limit',partnerUsageLimit:'Partner usage limit',minPassengerCount:'Minimum travelers',earlyBookingMinDays:'Minimum advance days',minB2BAmount:'Minimum partner price',messageKeys:'Translation keys',productIds:'Tours',categoryIds:'Categories',passengerNameMode:'Traveler name requirement',nationalityMode:'Nationality requirement',birthDateMode:'Birth date requirement',identityNumberMode:'Identity number requirement',identityExpiryMode:'Identity expiry requirement'});
Object.assign(auditFieldLabels,{partnerOverride:'Partner price override',chargeUnit:'Traveler category',unit:'Pricing unit',source:'Origin',note:'Note',missingRequirements:'Missing requirements',defaultLanguages:'Previous default languages',sourceProductId:'Original tour'});
Object.assign(auditFieldLabels,{unitsPerUsd:'Units per USD',referenceRate:'Reference exchange rate',referenceSource:'Rate source',unitsPerSource:'Approved conversion rate',sourceSignedAmount:'Collected amount',sourceCurrencyCode:'Collection currency',settlementSignedAmount:'Converted amount',forCustomerCollection:'Customer collection',forPartnerPayment:'Partner payments',forPartnerPayout:'Partner payouts',requiresReference:'Reference required',requiresReceipt:'Receipt required',method:'Payment method',reference:'Reference'});
Object.assign(auditFieldLabels,{bookingReference:'Booking reference',leadGuestEmail:'Traveler email',customerSellingAmount:'Customer price',declaredPartnerCollectionAmount:'Declared partner collection',requestedCapacityUnits:'Capacity units',promotionCode:'Promotion code',adultFeeUsd:'Adult fee (USD)',childFeeUsd:'Child fee (USD)',infantFeeUsd:'Infant fee (USD)',affectedEntitlement:'Affected booking value',appliedCount:"Tour Time Slots updated",automaticallyFree:'Free under policy',automatic:'Automatic',beforeCounts:'Previous traveler counts',calculation:'Recorded calculation',changes:'Changed fields',counts:'Traveler counts',datesCount:'Dates affected',deadline:'Due by',departure:"Tour Time Slot",fee:'Fee',finalConfirmed:'Final confirmed amount',fromStatus:'Previous status',kind:'Type',minimumHoursBeforeService:"Hours before the tour time slot",missing:'Missing details',missingEndTime:'Missing service end',partial:'Partial cancellation',policySource:'Policy source',previous:'Previous values',proposedCharge:'Policy charge',provider:'Rate provider',rateTimestamp:'Rate timestamp',requirement:'Requirement',retainedConsumedAmount:'Consumed services retained',selectedRule:'Applied policy rule',selectedTravelerOrdinals:'Affected traveler positions',suggested:'Suggested value',title:'Title',waiver:'Requirement waiver',warning:'Warning',chargeKind:'Charge type',chargeValue:'Charge value',completedAt:'Completed at',commercialTerms:'Frozen commercial details'});

Object.assign(auditFieldLabels,{previousCommercialTerms:'Previous frozen commercial details'});
Object.assign(auditFieldLabels,{languages:'Languages',rulesChanged:'Schedules changed',assignment:'Language availability'});

Object.assign(auditTitles, {
  STAFF_CREATED: 'Staff account created',
  STAFF_UPDATED: 'Staff account updated',
  STAFF_INVITATION_ACCEPTED: 'Staff invitation accepted',
  STAFF_PASSWORD_CHANGED: 'Staff password changed',
  STAFF_PASSWORD_RESET_REQUESTED: 'Staff password reset requested',
  STAFF_ASSIGNMENTS_UPDATED: 'Booking staff assignment updated',
  PARTNER_OPERATOR_PASSWORD_RESET_GENERATED: 'Partner password reset link generated',
  PARTNER_INVITATION_CREATED: 'Partner invitation created',
  ROLE_DELETED: 'Access role deleted',
  ACCESS_ROLE_CREATED: 'Access role created',
  ACCESS_ROLE_UPDATED: 'Access role updated',
  ACCESS_ROLE_ARCHIVED: 'Access role archived',
  TOP_UP_APPROVED: 'Partner wallet top-up approved',
  FINANCE_OFFSET: 'Financial offset recorded',
  FINANCE_TRANSFER: 'Financial transfer recorded',
  PAYOUT_PAID: 'Partner payout issued',
  PAYOUT_RETURN: 'Partner payout returned',
  PAYOUT_SHORTFALL: 'Partner payout shortfall',
  DEPARTURE_BOOKINGS_MOVED: "Bookings moved to another tour time slot",
  DEPARTURE_CANCELLED: "Tour Time Slot cancelled",
  DEPARTURE_CANCELLED_BOOKING_CANCELLED: "Booking cancelled due to tour time slot cancellation",
  DEPARTURE_CANCELLED_BOOKING_WITHDRAWN: "Booking withdrawn due to tour time slot cancellation",
  PASSENGER_IDENTITIES_REVEALED: 'Traveler identities viewed',
  BOOKING_RECONCILED: 'Booking reconciled',
  BOOKING_TRAVELER_DOCUMENTS_REMAPPED: 'Traveler documents remapped',
  STATEMENT_ACCEPTED: 'Partner statement accepted',
  STATEMENT_DISPUTED: 'Partner statement disputed',
  STATEMENT_ISSUED: 'Partner statement issued',
  STATEMENT_CLOSED: 'Partner statement closed',
  STATEMENT_BALANCE_RECONCILED: 'Statement balance reconciled',
  STATEMENT_PREPARED: 'Partner statement prepared',
  STATEMENT_RESOLVED: 'Partner statement resolved',
  GROUP_COPIED: 'Partner group duplicated',
  GROUP_MEMBERS_EXPORTED: 'Partner group members exported',
  DEMO_DEFAULTS_UPDATED: 'Demo environment defaults updated',
  LATEST_PROJECT_SEED_COMPLETED: 'System data seed completed',
  CANCELLATION_COLLECTION_REVISED: 'Cancellation collection revised',
  AUTOMATIC_CANCELLATION_FINANCE_DEFERRED: 'Cancellation finance deferred',
  CANCELLATION_DOCUMENT_ORDINALS_UPDATED: 'Cancellation documents updated',
  PLATFORM_DATE_STOP_SELL_ACTIVATED: 'Date stop-sell activated',
  PLATFORM_DATE_STOP_SELL_CLEARED: 'Date stop-sell cleared',
  PRODUCT_BASE_PRICE_CHANGED: 'Tour base price changed',
  OPTION_CHOICE_DELETED: 'Option choice deleted',
  OPTION_GROUP_DELETED: 'Option group deleted',
  GUIDE_UNAVAILABLE: 'Guide marked unavailable',
  GUIDE_UNAVAILABILITY_REMOVED: 'Guide unavailability removed',
  NOTICE_QUEUED: 'Operational notice queued',
  DISPUTE_STATUS_CHANGED: 'Dispute status updated',
  BOOKING_CAPTURE: 'Booking payment captured',
});

Object.assign(auditRecordTypes, {
  ACCESS_ROLE: 'Access roles',
  STAFF_INVITATION: 'Staff invitations',
  PARTNER_INVITATION: 'Partner invitations',
  PARTNER_OPERATOR: 'Partner operators',
  WALLET: 'Partner wallet',
  DEPARTURE: "Tour Time Slots",
});
