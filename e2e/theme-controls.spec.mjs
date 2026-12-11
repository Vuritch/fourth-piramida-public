import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {appendFileSync} from "node:fs";
import {createPrismaClient} from "../packages/database/dist/client.js";
import AxeBuilder from "@axe-core/playwright";

const db=createPrismaClient(process.env.TEST_DATABASE_URL),requireApi=createRequire(new URL("../apps/api/package.json",import.meta.url));
const {hashPassword}=await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const evidence=process.env.THEME_TEST_EVIDENCE,password="Fictional-theme-browser-password-2026!",origin={origin:"http://localhost:3137"};
let admin,partner,company,group;
const observe=(name,value)=>appendFileSync(evidence+"/observations.jsonl",JSON.stringify({name,value})+"\n");
test.beforeAll(async()=>{
  for(const [code,name,direction]of[["en","English","LTR"],["ar","Arabic","RTL"]])await db.platformLanguage.upsert({where:{code},update:{isEnabled:true},create:{code,name,nativeName:name,direction,isEnabled:true}});
  const hash=await hashPassword(password),tag=randomUUID().replaceAll("-","").toUpperCase();
  company=await db.partnerCompany.create({data:{legalName:"Theme review agency "+tag,status:"ACTIVE"}});
  for(const role of["PLATFORM_ADMIN","PARTNER_ADMIN"]){const u=await db.user.create({data:{name:"Theme review user",email:randomUUID()+"@example.invalid",role,emailVerified:true,preferredLanguageCode:"en",...(role==="PARTNER_ADMIN"?{partnerCompanyId:company.id}:{})}});await db.account.create({data:{userId:u.id,accountId:u.id,providerId:"credential",password:hash}});if(role==="PLATFORM_ADMIN")admin=u;else partner=u;}
  const category=await db.productCategory.create({data:{code:"THEME_"+tag,name:"Theme review tours"}});
  group=await db.partnerGroup.create({data:{name:"Theme review group "+tag}});
  await db.product.create({data:{code:"THEME_"+tag,name:"Theme review tour",categoryId:category.id,serviceLocation:"Cairo",bookingUnit:"PER_PERSON",durationMinutes:120}});
});
test.afterAll(()=>db.$disconnect());
async function login(page,user,theme){await page.addInitScript(theme=>localStorage.setItem("fourth-piramida-theme",theme),theme);const r=await page.request.post("http://localhost:4137/api/auth/sign-in/email",{headers:origin,data:{email:user.email,password}});expect(r.ok()).toBeTruthy();}
async function settled(page,theme,scope=page.getByRole("main")){
  await expect(page.locator("html")).toHaveClass(theme==="dark"?/dark/:/^((?!dark).)*$/);
  await expect(scope.locator("button,a,input").first()).toBeVisible();
  // A trigger can be server-rendered before its client-measured background exists.
  await page.waitForFunction(()=>[...document.querySelectorAll('main [data-slot="animated-tabs"]')].every(e=>e.querySelector('.fp-tab-glider')));
  await expect(page.locator('main [class*="animate-skeleton-shimmer"]')).toHaveCount(0);
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{}))));
}
async function checkPalette(page,theme,route,scope=page.getByRole("main")){
  const result=await scope.evaluate(main=>{
    const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
    const selected=[...main.querySelectorAll('.fp-selected-control,.fp-tab-trigger[data-active="true"],.fp-tab-trigger[data-state="active"]')].filter(visible).map(e=>{const s=getComputedStyle(e),glider=e.closest('[data-slot="animated-tabs"]')?.querySelector('.fp-tab-glider');return{text:e.textContent.trim().slice(0,80),foreground:s.color,background:getComputedStyle(glider??e).backgroundColor,marker:getComputedStyle(glider??e).boxShadow};});
    const actions=[...main.querySelectorAll('[data-variant="default"],button.fp-primary-action,a.fp-primary-action')].filter(visible).filter(e=>!/bg-(emerald|green|rose|red|amber|orange|teal|blue|purple|sky|destructive)/.test(e.className)).map(e=>({text:e.textContent.trim().slice(0,60),background:getComputedStyle(e).backgroundColor,foreground:getComputedStyle(e).color}));
    return{selected,actions};
  });
  observe(route+":"+theme,result);
  for(const c of result.selected){expect(c.background,route+" selected "+c.text).toBe(theme==="dark"?"rgb(26, 39, 71)":"rgb(11, 19, 41)");expect(c.foreground,route+" foreground "+c.text).toBe(theme==="dark"?"rgb(212, 175, 55)":"rgb(255, 255, 255)");if(theme==="dark")expect(c.marker).toContain("rgb(212, 175, 55)");}
  for(const c of result.actions){expect(c.background,route+" action "+c.text).toBe("rgb(212, 175, 55)");expect(c.foreground,route+" action foreground "+c.text).toBe("rgb(11, 19, 41)");}
}
const platformRoutes=["/","/approvals","/products","/bookings","/partners","/partner-groups","/finance","/wallets","/statements","/disputes","/reports","/audit","/email-center","/notifications","/chat","/team","/settings","/search","/booking-tags"];
const partnerRoutes=["/partner","/partner/products","/partner/bookings","/partner/finance","/partner/wallet","/partner/statements","/partner/disputes","/partner/reports","/partner/notifications","/partner/team","/partner/settings","/partner/search","/partner/chat"];
for(const theme of["light","dark"])for(const workspace of["platform","partner"]){test(workspace+" pages share readable action and selection colors in "+theme,async({page})=>{
  await login(page,workspace==="platform"?admin:partner,theme);
  for(const route of workspace==="platform"?platformRoutes:partnerRoutes){await page.goto(route);await settled(page,theme);await checkPalette(page,theme,route);if(["/","/products","/bookings","/approvals","/finance","/partner/products"].includes(route))await page.screenshot({path:evidence+"/"+workspace+"-"+(route.replaceAll("/","-")||"overview")+"-"+theme+".png",fullPage:true});}
});}

for(const theme of["light","dark"])test("public and sign-in controls follow the palette in "+theme,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem("fourth-piramida-theme",theme),theme);
  for(const route of["/login","/register","/explore","/explore/trips","/verify/voucher"]){
    await page.goto(route);const scope=route==="/verify/voucher"?page.locator("body"):page.getByRole("main");await settled(page,theme,scope);await checkPalette(page,theme,route,scope);
  }
  await page.goto("/forgot-password");const recovery=page.getByRole("dialog");await expect(recovery).toBeVisible();await expect(recovery.getByRole("button",{name:"Send Reset Link",exact:true})).toHaveCSS("background-color","rgb(212, 175, 55)");
});

for(const theme of["light","dark"])test("dialog actions stay gold and selected badges remain readable in "+theme,async({page})=>{
  await login(page,admin,theme);await page.goto("/products");await page.getByRole("button",{name:"New Product",exact:true}).click();const dialog=page.getByRole("dialog");const create=dialog.getByRole("button",{name:"Create draft & continue",exact:true});await expect(create).toHaveCSS("background-color","rgb(212, 175, 55)");await expect(create).toHaveCSS("color","rgb(11, 19, 41)");await page.screenshot({path:evidence+"/gold-dialog-"+theme+".png"});await page.keyboard.press("Escape");
  await page.goto("/settings");await page.getByRole("tab",{name:/Finance & Rates/}).click();const badge=page.getByRole("tab",{name:/Finance & Rates/}).locator("span").filter({hasText:/^Core$/});await expect(badge).toBeVisible();const colors=await badge.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,fg:getComputedStyle(e).color}));observe("settings-badge:"+theme,colors);expect(colors.fg).toBe(theme==="dark"?"rgb(243, 217, 130)":"rgb(11, 19, 41)");expect(colors.bg).toBe(theme==="dark"?"rgb(53, 61, 68)":"rgb(212, 175, 55)");
  await page.goto("/team");await settled(page,theme);await checkPalette(page,theme,"/team badge");const axe=await new AxeBuilder({page}).include('main [role="tablist"]').withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);await page.screenshot({path:evidence+"/readable-tabs-"+theme+".png",fullPage:true});
});

for (const theme of ["light", "dark"]) test("selection, hover, focus and chat actions work in " + theme, async ({page}) => {
  await login(page, admin, theme);
  await page.goto("/partner-groups");
  await page.getByRole("button", {name: new RegExp(group.name)}).click();
  for (const name of [/Members/, /Linked tours/, /^Activity$/]) {
    const tab = page.getByRole("tab", {name});
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await page.mouse.move(0, 0);
    await expect(tab).toHaveCSS("background-color", theme === "dark" ? "rgb(26, 39, 71)" : "rgb(11, 19, 41)");
    await checkPalette(page, theme, "group tabs");
  }
  await page.goto("/bookings");
  await settled(page, theme);
  await page.getByRole("button", {name: "Filters", exact: true}).click();
  await page.getByRole("textbox", {name: "Tour date from", exact: true}).fill("06-11-2026");
  await page.getByRole("button", {name: "Open calendar", exact: true}).first().click();
  const selectedDay = page.getByRole("gridcell", {selected: true}).getByRole("button");
  await expect(selectedDay).toHaveCSS("background-color", theme === "dark" ? "rgb(26, 39, 71)" : "rgb(11, 19, 41)");
  await page.keyboard.press("Escape");
  await page.goto("/chat");
  const chat = page.locator("[data-chat-panel]");
  const start = chat.getByRole("button", {name: "New chat", exact: true});
  await expect(start).toHaveCSS("background-color", "rgb(212, 175, 55)");
  await start.click();
  await chat.getByRole("textbox", {name: "Search active partners"}).fill(company.legalName);
  await chat.getByRole("button", {name: company.legalName, exact: true}).click();
  await chat.getByRole("textbox", {name: "Write a message"}).fill("Theme check " + theme);
  const send = chat.getByRole("button", {name: "Send message", exact: true});
  await expect(send).toBeEnabled();
  await chat.getByRole("textbox", {name: "Write a message"}).press("Tab");
  await expect(send).toBeFocused();
  await expect(send).toHaveCSS("outline-style", "solid");
  await send.hover();
  await expect(send).toHaveCSS("background-color", "rgb(230, 197, 90)");
  await send.click();
  await expect(chat.getByText("Theme check " + theme, {exact: true})).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(send).toHaveCSS("background-color", "rgb(212, 175, 55)");
  await chat.getByRole("button", {name: "Add emoji", exact: true}).click();
  await expect(chat.getByRole("dialog", {name: "Emoji picker"}).locator(".fp-selected-control")).toHaveCount(1);
  await page.screenshot({path: evidence + "/chat-" + theme + ".png"});
});

test("mobile Arabic tabs preserve focus, scrolling and containment",async({page})=>{
  await login(page,admin,"dark");await page.request.put("/api/localization/preference",{headers:origin,data:{locale:"ar"}});await page.setViewportSize({width:320,height:900});await page.goto("/settings");await expect(page.locator("html")).toHaveAttribute("dir","rtl");const tabs=page.getByRole("tab");await expect(tabs.first()).toBeVisible();await tabs.first().focus();await page.keyboard.press("ArrowLeft");await expect(tabs.nth(1)).toBeFocused();await expect(tabs.nth(1)).toHaveAttribute("aria-selected","true");await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);await checkPalette(page,"dark","settings Arabic");await page.screenshot({path:evidence+"/settings-arabic-320-dark.png",fullPage:true});
});
