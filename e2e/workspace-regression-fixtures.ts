import {randomUUID} from 'node:crypto';
import {normalizePermissions} from '../packages/access/dist/index.js';
import {createPrismaClient} from '../packages/database/dist/client.js';
export async function createWorkspaceRegressionFixture(db:ReturnType<typeof createPrismaClient>,hashPassword:(password:string)=>Promise<string>){
 if(!/^fp_test_/.test(new URL(process.env['TEST_DATABASE_URL']!).searchParams.get('schema')??''))throw Error('Isolated test schema required');
 const tag=randomUUID().replaceAll('-','').toUpperCase(),password='Workspace-audit-fictional-password-2026!';
 const hash=await hashPassword(password);
 const company=await db.partnerCompany.create({data:{legalName:`Workspace audit A ${tag}`,status:'ACTIVE'}}),other=await db.partnerCompany.create({data:{legalName:`Workspace audit B ${tag}`,status:'ACTIVE'}});
 async function actor(name:string,role:'PLATFORM_ADMIN'|'PARTNER_ADMIN'|'PLATFORM_STAFF'|'PARTNER_STAFF',partnerCompanyId:string|null,permissions:string[]=[],bookingScope:'ALL'|'ASSIGNED'='ALL'){
  const staff=role.endsWith('STAFF'),workspace=role.startsWith('PLATFORM')?'PLATFORM':'PARTNER';
  const accessRole=staff?await db.accessRole.create({data:{name:`${name} ${tag}`,workspace,partnerCompanyId,permissions:normalizePermissions(permissions,workspace,bookingScope),bookingScope}}):null;
  const row=await db.user.create({data:{name:`Workspace ${name}`,email:`workspace-${name}-${tag}@example.invalid`.toLowerCase(),role,partnerCompanyId,emailVerified:true,preferredLanguageCode:'en',accessRoleId:accessRole?.id??null}});
  await db.account.create({data:{userId:row.id,accountId:row.id,providerId:'credential',password:hash}});return row;
 }
 const admin=await actor('admin','PLATFORM_ADMIN',null),partner=await actor('partner','PARTNER_ADMIN',company.id),outsider=await actor('outsider','PARTNER_ADMIN',other.id);
 const perms=['overview.view','bookings.view','bookings.documents','reports.view'];
 const platformStaff=await actor('platform-assigned','PLATFORM_STAFF',null,perms,'ASSIGNED'),partnerStaff=await actor('partner-assigned','PARTNER_STAFF',company.id,perms,'ASSIGNED');
 const reportStaff=await actor('report-reader','PARTNER_STAFF',company.id,['overview.view','bookings.view','reports.view']);
 const partnerTours=await actor('partner-tours','PARTNER_STAFF',company.id,['overview.view','tours.view']),platformTours=await actor('platform-tours','PLATFORM_STAFF',null,['overview.view','tours.view']);
 const approver=await actor('approver','PLATFORM_STAFF',null,['overview.view','bookings.approve']);
 const category=await db.productCategory.create({data:{code:`WORK_${tag}`,name:'Workspace audit'}});
 const product=await db.product.create({data:{code:`WORK_${tag}`,name:'Workspace audited tour',categoryId:category.id,status:'PUBLISHED',serviceLocation:'Cairo',durationMinutes:120,bookingUnit:'PER_PERSON',guideLanguageMode:'NONE',
  basePrices:{create:[{chargeUnit:'ADULT',amount:'100',createdByUserId:admin.id},{chargeUnit:'CHILD',amount:'50',createdByUserId:admin.id}]},ageBands:{create:{code:'CHILD',minAgeYears:2,maxAgeYears:11}},
  availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'UTC',localStartTime:'09:00',capacityMode:'UNLIMITED'}},operatingSeasons:{create:{startDate:new Date('2020-01-01'),endDate:new Date('2099-01-01'),weekdays:[0,1,2,3,4,5,6]}}}});
 const rule=await db.productDocumentRequirement.create({data:{productId:product.id,code:'PASSPORT',title:'Passport',scope:'PASSENGER',adultRequirement:'REQUIRED',childRequirement:'OPTIONAL',infantRequirement:'NOT_REQUIRED',allowedMimeTypes:['application/pdf','image/png'],maxSizeBytes:10000,isRequired:true}});
 const date='2035-06-10',start=new Date(`${date}T09:00:00Z`),end=new Date(`${date}T11:00:00Z`);
 async function booking(name:string,partnerCompanyId=company.id,approvalStatus:'DRAFT'|'SUBMITTED'|'CHANGES_REQUESTED'|'REJECTED'|'WITHDRAWN'|'CONFIRMED'='CONFIRMED',exceptionStatus:'NONE'|'CANCELLED'='NONE'){
  const confirmed=approvalStatus==='CONFIRMED';
  return db.booking.create({data:{partnerCompanyId,productId:product.id,approvalStatus,exceptionStatus,officialReference:`FP-WORK-${name}-${randomUUID().slice(0,8)}`,businessRulesVersion:2,
   serviceDate:new Date(date),serviceStartsAt:start,serviceEndsAt:end,adultCount:2,childCount:1,infantCount:0,leadGuestName:'Audit Guest One',leadGuestPhone:'+48123456789',pickupHotelName:'Audit Hotel',roomNumber:'101',guestLanguageCode:'en',
   passengers:[{ordinal:0,name:'Adult One'},{ordinal:1,name:'Adult Two'},{ordinal:2,name:'Child One',ageYears:8}],settlementCurrencyCode:'USD',customerCurrencyCode:'USD',createdByUserId:partner.id,updatedByUserId:admin.id,
   capacityReservation:{create:{productId:product.id,serviceDate:new Date(date),capacityMode:'UNLIMITED',units:3,status:exceptionStatus==='CANCELLED'?'RELEASED':confirmed?'CONFIRMED':'HELD'}},
   ...(confirmed?{commercialSnapshot:{create:{baseUsdAmount:'250',addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:'250',settlementAmount:'250',settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:admin.id,
    details:{travelerCounts:{adultCount:2,childCount:1,infantCount:0},requirements:{hotelName:true,roomNumber:true,documents:[{id:rule.id,code:rule.code,title:rule.title,scope:'PASSENGER',isRequired:true,adultRequirement:'REQUIRED',childRequirement:'OPTIONAL',infantRequirement:'NOT_REQUIRED',allowedMimeTypes:['application/pdf','image/png'],maxSizeBytes:10000}]},
     exceptionPolicy:{serviceStartsAt:start.toISOString(),rules:[{kind:'CANCELLATION',minimumHoursBeforeService:0,chargeKind:'PERCENTAGE',chargeValue:'25.00'}]},customerInformation:{title:'Frozen workspace tour',location:'Cairo',sourceLocale:'en',translations:[{locale:'en',name:'Frozen workspace tour',pickupInformation:'Meet in the hotel lobby.'}],extras:[]},serviceTiming:{timeZone:'UTC',durationMinutes:120,startAt:start.toISOString(),endAt:end.toISOString()},lines:[{kind:'BASE',code:'ADULT',label:'Adult',quantity:2,amountUsd:'100.00',totalUsd:'200.00'},{kind:'BASE',code:'CHILD',label:'Child',quantity:1,amountUsd:'50.00',totalUsd:'50.00'}]}}}}:{})}});
 }
 const owned=await booking('assigned'),unassigned=await booking('unassigned'),foreign=await booking('foreign',other.id);
 await db.bookingStaffAssignment.createMany({data:[platformStaff,partnerStaff].map(user=>({bookingId:owned.id,userId:user.id,assignedByUserId:admin.id}))});
 for(const status of ['DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','WITHDRAWN'] as const) await booking(status,company.id,status); await booking('cancelled',company.id,'CONFIRMED','CANCELLED');
 return {password,date,company,other,admin,partner,outsider,platformStaff,partnerStaff,reportStaff,partnerTours,platformTours,approver,product,rule,owned,unassigned,foreign};
}
