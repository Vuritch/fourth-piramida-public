import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {createPrismaClient} from "../packages/database/dist/client.js";
import {resetAuthRateLimits} from "./test-fixtures.mjs";

const url=process.env.TEST_DATABASE_URL;
if(!url||!/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema")??""))throw Error("Isolated database required.");
const db=createPrismaClient(url),requireApi=createRequire(new URL("../apps/api/package.json",import.meta.url));
const password="Catalog-status-fixture-password-2026!",origin={origin:"http://localhost:3007"};
let admin,partner,company,category,languages;
test.beforeAll(async()=>{
  const {hashPassword}=await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
  const source=await db.platformLanguage.findFirstOrThrow({where:{isSource:true}});
  languages=await db.platformLanguage.findMany({where:{isEnabled:true}});
  company=await db.partnerCompany.create({data:{legalName:`Catalog agency ${randomUUID()}`,status:"ACTIVE"}});
  for(const role of ["PLATFORM_ADMIN","PARTNER_ADMIN"]){
    const user=await db.user.create({data:{name:"Catalog status fixture",email:`${randomUUID()}@example.invalid`,role,emailVerified:true,
      preferredLanguageCode:source.code,...(role==="PARTNER_ADMIN"?{partnerCompanyId:company.id}:{})}});
    await db.account.create({data:{accountId:user.id,userId:user.id,providerId:"credential",password:await hashPassword(password)}});
    if(role==="PLATFORM_ADMIN")admin=user;else partner=user;
  }
  category=await db.productCategory.create({data:{code:`STATUS_${randomUUID().replaceAll("-","").toUpperCase()}`,name:"Catalog status fixtures",
    translations:{create:languages.map(language=>({locale:language.code,name:`Category ${language.code}`}))}}});
});
test.beforeEach(async()=>{await resetAuthRateLimits(db);});
test.afterAll(async()=>{await db.$disconnect();});
async function login(page,user=admin){const result=await page.request.post("/api/auth/sign-in/email",{headers:origin,data:{email:user.email,password}});expect(result.ok(),await result.text()).toBe(true);}
async function tour(ready=true){const tag=randomUUID().slice(0,8).toUpperCase();return db.product.create({data:{
  code:`STATUS_${tag}`,name:`Catalog status ${tag}`,categoryId:category.id,serviceLocation:"Cairo",bookingUnit:"PER_GROUP",durationMinutes:120,
  ...(ready?{translations:{create:languages.map(language=>({locale:language.code,name:`Catalog status ${tag}`,shortDescription:`Fixture description ${language.code}`}))},
    media:{create:{role:"COVER",sourceUrl:"https://example.invalid/catalog-status.webp",mimeType:"image/webp",altText:"Fixture cover"}},
    basePrices:{create:{chargeUnit:"UNIT",amount:"100",createdByUserId:admin.id}},
    availabilityPolicy:{create:{serviceMode:"DATE_ONLY",timeZone:"Africa/Cairo",localStartTime:"09:00",capacityMode:"UNLIMITED"}},
    operatingSeasons:{create:{startDate:new Date("2026-01-01"),weekdays:[0,1,2,3,4,5,6]}}}:{}),
}});}
async function menu(page,product){const row=page.locator(`[data-product-id="${product.id}"]`);await row.getByRole("button",{name:"Actions",exact:true}).click();return row;}
async function partnerVisible(page,product){
  const response=await page.request.get(`/api/partner/catalog?paged=1&pageSize=10&search=${product.code}`);
  expect(response.ok(),await response.text()).toBe(true);
  return (await response.json()).data.items.some(row=>row.id===product.id);
}

for(const width of [390,1440])test(`Draft publishes directly, archives with bookings intact, and restores at ${width}px`,async({page,browser})=>{
  await page.setViewportSize({width,height:1000});const product=await tour();await login(page);await page.goto("/products");
  const statusPosts=[];page.on("request",request=>{if(request.method()==="POST"&&new URL(request.url()).pathname===`/api/platform/catalog/products/${product.id}/status`)statusPosts.push(request.postDataJSON().status);});
  await expect(page.locator('[data-tab-id="READY_FOR_REVIEW"]')).toHaveCount(0);
  await menu(page,product);await page.getByRole("menuitem",{name:"Publish tour",exact:true}).click();
  await expect.poll(async()=> (await db.product.findUniqueOrThrow({where:{id:product.id}})).status).toBe("PUBLISHED");
  expect(statusPosts).toEqual(["PUBLISHED"]);
  const date=new Date(Date.now()+14*86400000);
  const booking=await db.booking.create({data:{productId:product.id,partnerCompanyId:company.id,serviceDate:date,adultCount:2,
    leadGuestName:"Existing archive fixture",createdByUserId:partner.id,updatedByUserId:partner.id}});
  const context=await browser.newContext({baseURL:"http://localhost:3007"}),partnerPage=await context.newPage();
  try{
    await login(partnerPage,partner);
    expect(await partnerVisible(partnerPage,product)).toBe(true);
    await expect.poll(async()=> (await page.request.get("/api/platform/catalog/products?paged=1")).json().then(body=>body.data.items.find(row=>row.id===product.id)?.status)).toBe("PUBLISHED");
    await expect(page.locator(`[data-product-id="${product.id}"]`).getByText("Published",{exact:true})).toBeVisible();
    await menu(page,product);await page.getByRole("menuitem",{name:"Archive tour",exact:true}).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Archive tour",exact:true}).click();
    await expect.poll(async()=> (await db.product.findUniqueOrThrow({where:{id:product.id}})).status).toBe("ARCHIVED");
    expect((await db.product.findUniqueOrThrow({where:{id:product.id}})).archivedAt).not.toBeNull();
    expect((await db.booking.findUniqueOrThrow({where:{id:booking.id}})).productId).toBe(product.id);
    expect(await partnerVisible(partnerPage,product)).toBe(false);
    expect((await page.request.get(`http://localhost:4007/api/public/catalog/trips/${product.code}`)).status()).toBe(404);
    await page.locator('[data-tab-id="ARCHIVED"]').click();
    await expect(page.locator(`[data-product-id="${product.id}"]`)).toBeVisible();
    await menu(page,product);await expect(page.getByRole("menuitem",{name:"Archive tour",exact:true})).toHaveCount(0);
    await page.getByRole("menuitem",{name:"Restore to draft",exact:true}).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Restore to draft",exact:true}).click();
    await expect.poll(async()=> (await db.product.findUniqueOrThrow({where:{id:product.id}})).status).toBe("DRAFT");
    expect((await db.product.findUniqueOrThrow({where:{id:product.id}})).archivedAt).toBeNull();
    expect(statusPosts).toEqual(["PUBLISHED","ARCHIVED","DRAFT"]);
    expect(await partnerVisible(partnerPage,product)).toBe(false);
  }finally{await context.close();}
});

test("Incomplete drafts stay Draft after a blocked publish and retired review requests are rejected",async({page})=>{
  const product=await tour(false);await login(page);
  const blocked=await page.request.post(`/api/platform/catalog/products/${product.id}/status`,{headers:origin,data:{status:"PUBLISHED"}});
  expect(blocked.status()).toBe(409);expect((await db.product.findUniqueOrThrow({where:{id:product.id}})).status).toBe("DRAFT");
  const retired=await page.request.post(`/api/platform/catalog/products/${product.id}/status`,{headers:origin,data:{status:"READY_FOR_REVIEW"}});
  expect(retired.status()).toBe(400);
  const products=await page.request.get("/api/platform/catalog/products?paged=1");expect(products.ok()).toBe(true);
  expect((await products.json()).data.stats.review).toBeUndefined();
});
