import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {createPrismaClient} from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";
const database=createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire=createRequire(new URL("../apps/api/package.json",import.meta.url));
const {hashPassword}=await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
test("new admin screens save groups, tags, guide allocation, access and direct partner edits through the web API",async({page,browser})=>{
  test.setTimeout(120000);
  await resetAuthRateLimits(database);
  const suffix=randomUUID().replaceAll("-","").slice(0,12).toUpperCase(),password="redesign-browser-password-2026",hash=await hashPassword(password);
  const company=await database.partnerCompany.create({data:{legalName:`Redesign partner ${suffix}`,status:"ACTIVE"}});
  const users=[];
  for(const role of ["PLATFORM_ADMIN","PARTNER_ADMIN"]){const user=await database.user.create({data:{name:"Redesign browser user",email:`${role}-${suffix}@example.invalid`.toLowerCase(),role,emailVerified:true,partnerCompanyId:role==="PARTNER_ADMIN"?company.id:null}});users.push(user);await database.account.create({data:{userId:user.id,accountId:user.id,providerId:"credential",password:hash}});}
  const category=await database.productCategory.create({data:{code:`REDESIGN_${suffix}`,name:`Redesign category ${suffix}`}});
  const product=await database.product.create({data:{code:`REDESIGN_${suffix}`,name:`Redesign tour ${suffix}`,categoryId:category.id,serviceLocation:"Cairo",bookingUnit:"PER_PERSON",durationMinutes:120,status:"PUBLISHED",guideLanguageMode:"REQUIRED",guestLanguageCodes:["en","pl"],
    availabilityPolicy:{create:{serviceMode:"DATE_ONLY",capacityMode:"UNLIMITED",timeZone:"Africa/Cairo",localStartTime:"09:00"}},operatingSeasons:{create:{startDate:new Date(Date.now()-86400000),endDate:new Date(Date.now()+365*86400000),weekdays:[0,1,2,3,4,5,6]}},basePrices:{create:{chargeUnit:"ADULT",amount:"100.00",createdByUserId:users[0].id}}}});
  const partnerContext=await browser.newContext();
  async function login(target,user){await target.goto("/login");await target.getByLabel("Email address",{exact:false}).fill(user.email);await target.getByLabel("Password",{exact:true}).fill(password);await target.getByRole("button",{name:"Sign in to Workspace",exact:true}).click();await expect(target).not.toHaveURL(/\/login$/);}
  let group,tag;
  try{
    await login(page,users[0]);await page.goto("/partner-groups");
    await page.getByRole("button",{name:"New group",exact:true}).click();
    await page.getByLabel("Group name",{exact:true}).fill(`Redesign group ${suffix}`);await page.getByLabel("Change reason",{exact:true}).fill("Create a searchable partner group");await page.getByRole("button",{name:"Save group",exact:true}).click();
    await expect(page.getByRole("heading",{name:/Group members/})).toBeVisible();
    group=await database.partnerGroup.findFirstOrThrow({where:{name:`Redesign group ${suffix}`}});
    await page.getByRole("button",{name:"Add partners",exact:true}).click();
    await page.getByLabel("Search partners",{exact:true}).fill(company.legalName);
    await page.getByRole("checkbox",{name:`Select ${company.legalName}`,exact:true}).check();
    await page.getByLabel("Change reason",{exact:true}).fill("Assign the test partner to this group");await page.getByRole("button",{name:"Add selected",exact:true}).click();await expect(page.getByRole("region",{name:"Selected group",exact:true}).getByText(company.legalName,{exact:true})).toBeVisible();
    await page.goto("/booking-tags");await page.getByLabel("Tag label",{exact:true}).fill(`Priority ${suffix}`);await page.getByLabel("Change reason (optional)",{exact:true}).fill("Create a reusable booking tag");await page.getByRole("button",{name:"Save tag",exact:true}).click();await page.getByRole("textbox",{name:"Search tags",exact:true}).fill(`Priority ${suffix}`);await expect(page.getByText(`Priority ${suffix} · Active`,{exact:true})).toBeVisible();
    tag=await database.bookingTag.findFirstOrThrow({where:{label:`Priority ${suffix}`}});
    // Approved language-only Guide scheduling replaces individual human rosters.
    const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
    await page.goto(`/products?productId=${product.id}&section=guides`);
    await page.getByRole("tab",{name:"Operations",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Guide availability by language",exact:true})).toBeVisible();
    await page.getByRole("button",{name:/^Polish.*pl/i}).click();
    await page.getByRole("button",{name:"Specific date",exact:true}).click();
    await page.getByLabel("Select single date for guide assignment:",{exact:true}).fill(date);
    await page.getByRole("button",{name:"Apply Guide Schedule",exact:true}).click();
    await expect.poll(async()=>database.guideAssignment.count({where:{productId:product.id,serviceDate:new Date(date),departureLocalTime:"09:00",languageCode:"pl"}})).toBe(1);
    await expect(page.getByText("Active guide schedules",{exact:true})).toBeVisible();
    await expect(page.getByLabel("Guide name",{exact:true})).toHaveCount(0);
    const access=await page.request.put(`/api/platform/catalog/products/${product.id}/access`,{data:{mode:"RESTRICTED",rules:[{effect:"ALLOW",target:"GROUP",groupId:group.id,partnerCompanyId:null,startDate:date,endDate:date}],reason:"Allow this group for the selected service date"}});expect(access.ok(),await access.text()).toBe(true);
    await page.goto(`/products?productId=${product.id}`);await page.getByRole("tab", { name: "Operations", exact: true }).click();await page.getByRole("tab",{name:"Partner access",exact:true}).click();await page.getByRole("textbox",{name:"Search groups or partners",exact:true}).fill(`Redesign group ${suffix}`);await expect(page.getByText(`Redesign group ${suffix}`,{exact:true})).toBeVisible();
    await page.setViewportSize({width:393,height:852});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    const partnerPage=await partnerContext.newPage();await login(partnerPage,users[1]);
    expect((await partnerPage.request.get("/api/platform/booking-tags")).status()).toBe(403);
    const catalog=await partnerPage.request.get(`/api/partner/catalog?serviceDate=${date}`);expect(catalog.ok(),await catalog.text()).toBe(true);expect(JSON.stringify(await catalog.json())).not.toContain("Admin-only dispatch details");
    const allowed=await partnerPage.request.get(`/api/partner/bookings/products/${product.id}/window?date=${date}`);expect(allowed.ok(),await allowed.text()).toBe(true);
    const denied=await partnerPage.request.get(`/api/partner/bookings/products/${product.id}/window?date=${new Date(Date.now()+8*86400000).toISOString().slice(0,10)}`);expect(denied.status()).toBe(409);
    await partnerPage.goto("/partner/bookings");await partnerPage.getByRole("button",{name:/New Reservation|New Booking/}).first().click();await expect(partnerPage).toHaveURL(/\/partner\/products$/);await partnerPage.getByRole("textbox",{name:"Search tours",exact:true}).fill(product.name);await partnerPage.locator('[data-slot="card"]').filter({has:partnerPage.getByRole("heading",{name:product.name,exact:true})}).getByRole("button",{name:"Book Experience",exact:true}).click();await partnerPage.getByLabel("Tour date *",{exact:true}).fill(date);await partnerPage.getByRole("button", { name: "Continue to guest details", exact: true }).click();await partnerPage.getByText("Names, notes & reference (optional)", { exact: true }).click();await expect(partnerPage.getByText(`Priority ${suffix}`,{exact:true})).toBeVisible();await expect(partnerPage.getByLabel("WhatsApp number",{exact:true})).toBeVisible();
    await partnerPage.setViewportSize({width:393,height:852});expect(await partnerPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    const booking=await database.booking.create({data:{productId:product.id,partnerCompanyId:company.id,serviceDate:new Date(date),adultCount:1,approvalStatus:"SUBMITTED",businessRulesVersion:2,
      officialReference:`FP-BROWSER-${suffix}`,leadGuestName:"Leader only",leadGuestPhone:"+201234567890",guestLanguageCode:"pl",customerCurrencyCode:"USD",expectedFpCollectionAmount:"0.00",settlementCurrencyCode:"USD",createdByUserId:users[1].id,updatedByUserId:users[1].id,
      capacityReservation:{create:{productId:product.id,serviceDate:new Date(date),capacityMode:"UNLIMITED",units:1,status:"HELD"}}}});
    const confirmation=await page.request.post(`/api/platform/bookings/submitted/${booking.id}/confirm`,{data:{}});expect(confirmation.ok(),await confirmation.text()).toBe(true);
    const frozen=JSON.stringify(await database.bookingCommercialSnapshot.findUnique({where:{bookingId:booking.id}}));
    await page.goto(`/products?productId=${product.id}&section=guides`);
    await page.locator('summary').filter({hasText:'Spot-check or toggle specific date (optional)'}).click();
    await page.getByLabel('Service date for language availability',{exact:true}).fill(date);
    await page.getByRole('button',{name:/Polish.*Guide active/}).click();
    await expect(page.getByText('Language availability retained for existing bookings.',{exact:true})).toBeVisible();
    expect(await database.guideAssignment.count({where:{productId:product.id,serviceDate:new Date(date),departureLocalTime:'09:00',languageCode:'pl'}})).toBe(1);
    expect((await database.capacityReservation.findUniqueOrThrow({where:{bookingId:booking.id}})).status).toBe('CONFIRMED');
    await partnerPage.goto(`/partner/bookings?bookingId=${booking.id}`);await partnerPage.getByRole("button",{name:"Add hotel name",exact:true}).click();await partnerPage.getByLabel("Hotel name",{exact:true}).fill("Manual hotel");await partnerPage.getByLabel("Room number",{exact:true}).fill("406");
    await expect(partnerPage.getByRole("button",{name:"Save Pickup Details",exact:true})).toBeEnabled();await partnerPage.getByRole("button",{name:"Save Pickup Details",exact:true}).click();await expect(partnerPage.getByText("Booking changes saved and admin notified.",{exact:true})).toBeVisible();
    expect((await database.booking.findUniqueOrThrow({where:{id:booking.id}})).roomNumber).toBe("406");
    await expect(partnerPage.getByRole("dialog").getByText("Ready for the tour time slot",{exact:true}).first()).toBeVisible();
    await expect(partnerPage.getByRole("button",{name:"Add hotel name",exact:true})).toHaveCount(0);
    await expect(partnerPage.getByRole("button",{name:"Add room number",exact:true})).toHaveCount(0);
    expect(await database.bookingAmendment.count({where:{bookingId:booking.id,status:"PENDING"}})).toBe(0);
    await page.goto(`/bookings?bookingId=${booking.id}`);await expect(page.getByRole("button",{name:"Add room number",exact:true})).toHaveCount(0);
    expect(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({where:{bookingId:booking.id}}))).toBe(frozen);
    await partnerPage.reload();await expect(partnerPage.getByRole("dialog").getByText("Ready for the tour time slot",{exact:true}).first()).toBeVisible();await expect(partnerPage.getByRole("button",{name:"Add room number",exact:true})).toHaveCount(0);
    const summary=await partnerPage.request.get(`/api/partner/bookings/submitted/${booking.id}/collection-summary`);expect((await summary.json()).data.actualCollections).toEqual([]);
  }finally{
    await database.product.update({where:{id:product.id},data:{status:"UNPUBLISHED"}});if(group)await database.partnerGroup.update({where:{id:group.id},data:{isArchived:true}});if(tag)await database.bookingTag.update({where:{id:tag.id},data:{isActive:false}});await partnerContext.close();await database.$disconnect();
  }
});
