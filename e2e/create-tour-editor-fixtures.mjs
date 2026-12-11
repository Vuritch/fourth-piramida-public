import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
const req = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(req.resolve('better-auth/crypto')).href);
export async function seedCreateTourRegression(db) {
if (!/^fp_test_[a-z0-9_]+$/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get('schema') ?? '')) throw Error('Isolated test schema required');
const suffix = randomUUID().slice(0,8);
const password = 'Create-tour-audit-isolated-2026!';
const languages = await db.platformLanguage.findMany({ where: { isEnabled: true } });
const category = await db.productCategory.upsert({where:{code:('TOUR_REGRESSION_'+suffix).toUpperCase()},create:{code:('TOUR_REGRESSION_'+suffix).toUpperCase(),name:'Tour Audit',translations:{create:languages.map(l=>({locale:l.code,name:'Tour Audit'}))}},update:{}});
const company = await db.partnerCompany.create({data:{legalName:'Tour Audit Partner',status:'ACTIVE'}});
const company2 = await db.partnerCompany.create({data:{legalName:'Tour Audit Other Partner',status:'ACTIVE'}});
const users=[];
for(const [role,email,partnerCompanyId] of [['PLATFORM_ADMIN',`tour-regression-admin-${suffix}@example.invalid`,null],['PARTNER_ADMIN',`tour-regression-partner-${suffix}@example.invalid`,company.id],['PARTNER_ADMIN',`tour-regression-other-${suffix}@example.invalid`,company2.id]]) {
 const user=await db.user.upsert({where:{email},create:{email,name:email.split('@')[0],role,emailVerified:true,preferredLanguageCode:'en',partnerCompanyId},update:{}});
 if(!await db.account.findFirst({where:{userId:user.id,providerId:'credential'}})) await db.account.create({data:{accountId:user.id,userId:user.id,providerId:'credential',password:await hashPassword(password)}});
 users.push(user);
}
const ready=await db.product.create({data:{code:'AUDIT_READY_'+Date.now(),name:'Audit Ready Tour',categoryId:category.id,serviceLocation:'Cairo, Egypt',bookingUnit:'PER_PERSON',durationMinutes:180,bookingCutoffMinutes:120,guestLanguageCodes:['en','ar'],
 translations:{create:languages.map(l=>({locale:l.code,name:'Audit Ready Tour',shortDescription:'A complete isolated tour for the creation audit.',highlights:['Pyramids visit'],included:['Hotel transfer'],notIncluded:['Lunch'],pickupInformation:"Hotel lobby 15 minutes before the tour time slot.",cancellationCopy:'See cancellation rules.'}))},
 ageBands:{create:[{code:'INFANT',minAgeYears:0,maxAgeYears:2},{code:'CHILD',minAgeYears:3,maxAgeYears:11},{code:'ADULT',minAgeYears:12,maxAgeYears:null}]},
 media:{create:{role:'COVER',sourceUrl:'http://localhost:3007/audit-cover.svg',mimeType:'image/svg+xml',altText:'Audit tour cover'}},
 basePrices:{create:[['ADULT','100'],['CHILD','50'],['INFANT','0']].map(([chargeUnit,amount])=>({chargeUnit,amount,createdByUserId:users[0].id}))},
 availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'Africa/Cairo',localStartTime:'09:00',capacityMode:'UNLIMITED'}},
 operatingSeasons:{create:{startDate:new Date('2026-01-01'),endDate:new Date('2030-01-01'),weekdays:[0,1,2,3,4,5,6]}}
}});

return {admin:users[0],partner:users[1],other:users[2],company,company2,category,ready,languages};
}
