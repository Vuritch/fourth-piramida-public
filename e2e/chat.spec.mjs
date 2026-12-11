import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import AxeBuilder from "@axe-core/playwright";

const db = createPrismaClient(process.env.TEST_DATABASE_URL), requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const evidence = process.env.CHAT_TEST_EVIDENCE, password = "Fictional-chat-browser-password-2026!";
let admin, partner, colleague, viewer, company;
test.beforeAll(async () => {
  for (const [code, name, direction] of [["en", "English", "LTR"], ["ar", "Arabic", "RTL"]]) await db.platformLanguage.upsert({ where: { code }, update: { isEnabled: true }, create: { code, name, nativeName: name, direction, isEnabled: true } });
  const hash = await hashPassword(password);
  company = await db.partnerCompany.create({ data: { legalName: "Nile Travel Partners", status: "ACTIVE" } });
  async function user(name, role, partnerCompanyId = null, accessRoleId = null) {
    const saved = await db.user.create({ data: { name, email: `${randomUUID()}@example.invalid`, emailVerified: true, role, partnerCompanyId, accessRoleId, preferredLanguageCode: "en" } });
    await db.account.create({ data: { userId: saved.id, accountId: saved.id, providerId: "credential", password: hash } }); return saved;
  }
  admin = await user("Operations team", "PLATFORM_ADMIN"); partner = await user("Nile partner", "PARTNER_ADMIN", company.id); colleague = await user("Nile colleague", "PARTNER_ADMIN", company.id);
  const role = await db.accessRole.create({ data: { name: "Chat viewer", workspace: "PARTNER", partnerCompanyId: company.id, permissions: ["chat.view"], bookingScope: "ALL" } });
  viewer = await user("Read only member", "PARTNER_STAFF", company.id, role.id);
});
test.afterAll(() => db.$disconnect());
test.beforeEach(async () => {
  if (!/^fp_test_chat_browser_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema") ?? "")) throw new Error("Owned browser fixture required");
  await db.authRateLimit.deleteMany({});
});
async function login(page, user) {
  const response = await page.context().request.post("http://localhost:4113/api/auth/sign-in/email", { headers: { origin: "http://localhost:3113" }, data: { email: user.email, password } });
  expect(response.ok()).toBeTruthy(); await page.goto(user.role.startsWith("PARTNER") ? "/partner" : "/");
}
const panel = page => page.locator("[data-chat-panel]");
test("two browsers exchange live messages, files, receipts, retries, and personal unread state", async ({ browser }) => {
  const adminContext = await browser.newContext({ baseURL: "http://localhost:3113" }), partnerContext = await browser.newContext({ baseURL: "http://localhost:3113" }), colleagueContext = await browser.newContext({ baseURL: "http://localhost:3113" });
  const a = await adminContext.newPage(), p = await partnerContext.newPage(), c = await colleagueContext.newPage();
  try {
    await login(a, admin); await login(p, partner); await login(c, colleague);
    await a.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await panel(a).getByRole("button", { name: "New chat", exact: true }).click();
    await panel(a).getByRole("textbox", { name: "Search active partners" }).fill(company.legalName);
    await panel(a).getByRole("button", { name: company.legalName, exact: true }).click();
    await panel(a).getByRole("textbox", { name: "Write a message" }).fill("Hello Nile team, how can we help?");
    await panel(a).getByRole("button", { name: "Send message" }).click();
    await expect(p.locator('button[aria-haspopup="dialog"][aria-label="Chat"]')).toContainText("1");
    await expect(c.locator('button[aria-haspopup="dialog"][aria-label="Chat"]')).toContainText("1");
    await p.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await expect(panel(p).getByText("Hello Nile team, how can we help?", { exact: true })).toBeVisible();
    await p.bringToFront();
    await expect.poll(async () => (await db.chatReadState.findFirst({ where: { userId: partner.id } }))?.sequence).toBe(1);
    await expect(c.locator('button[aria-haspopup="dialog"][aria-label="Chat"]')).toContainText("1");
    await expect(panel(a).getByLabel("Seen", { exact: true })).toBeVisible();
    await panel(p).getByRole("textbox", { name: "Write a message" }).fill("We need the pickup details.");
    await expect(panel(a).getByText("Nile partner is typing…", { exact: true })).toBeVisible();
    await panel(p).getByRole("textbox", { name: "Write a message" }).press("Enter");
    await expect(panel(a).getByText("We need the pickup details.", { exact: true }).first()).toBeVisible();
    // A failed send retains its original retry identity and does not lose its text.
    await p.route("**/chat/conversations/*/messages", route => route.request().method() === "POST" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary test outage" }) }) : route.continue());
    await panel(p).getByRole("textbox", { name: "Write a message" }).fill("Please confirm the meeting point.");
    await panel(p).getByRole("textbox", { name: "Write a message" }).press("Enter");
    await expect(panel(p).getByText("Message failed", { exact: true })).toBeVisible(); await p.unroute("**/chat/conversations/*/messages");
    await panel(p).getByRole("button", { name: "Retry", exact: true }).click();
    await expect(panel(a).getByText("Please confirm the meeting point.", { exact: true })).toBeVisible();
    const pdf = Buffer.from("%PDF-1.7\nFictional chat attachment");
    await panel(p).locator('input[type="file"]').setInputFiles({ name: "pickup.pdf", mimeType: "application/pdf", buffer: pdf });
    await panel(p).getByRole("button", { name: "Send message", exact: true }).click();
    const download = panel(a).getByRole("link", { name: /pickup\.pdf/ }); await expect(download).toBeVisible();
    const response = await a.context().request.get(await download.getAttribute("href")); expect(response.ok()).toBeTruthy(); expect(await response.body()).toEqual(pdf);
    // Drafts survive both minimization and normal workspace navigation.
    await panel(p).getByRole("textbox", { name: "Write a message" }).fill("Unsent draft");
    await panel(p).getByRole("button", { name: "Minimize chat" }).click();
    await p.getByRole("link", { name: "Notifications", exact: true }).first().click();
    await p.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await expect(panel(p).getByRole("textbox", { name: "Write a message" })).toHaveValue("Unsent draft");
    // Reaction behavior: hover bubble reveals toolbar, clicking emoji sets reaction and immediately closes toolbar:
    const targetArticle = panel(p).locator("article").filter({ hasText: "We need the pickup details." });
    await targetArticle.locator(".group\\/bubble").hover();
    const cryingEmoji = targetArticle.locator('[data-reaction-toolbar] button[data-reaction-key="crying"]');
    await expect(cryingEmoji).toBeVisible();
    await cryingEmoji.click();
    // Verify toolbar is immediately closed upon selection:
    await expect(targetArticle.locator("[data-reaction-toolbar]")).toHaveAttribute("data-state", "closed");
    await expect(cryingEmoji).not.toBeVisible();
    // Verify single floating reaction badge is visible on message:
    const reactionBadge = targetArticle.locator("[data-reaction-badge]");
    await expect(reactionBadge).toBeVisible();
    await p.screenshot({ path: evidence + "/reaction-preview-light.png" });
    await reactionBadge.click();
    await expect(reactionBadge).toHaveCount(0);
    // WhatsApp reply behavior:
    await panel(p).getByRole("textbox", { name: "Write a message" }).hover();
    await targetArticle.locator(".group\\/bubble").hover();
    const replyBtn = targetArticle.locator('[data-reaction-toolbar] [data-reply-button]');
    await expect(replyBtn).toBeVisible();
    await replyBtn.click();
    await expect(panel(p).locator("[data-replying-banner]")).toBeVisible();
    await expect(panel(p).locator("[data-replying-banner]")).toContainText("We need the pickup details.");
    await panel(p).getByRole("textbox", { name: "Write a message" }).fill("Meeting point is at Terminal 1.");
    await panel(p).getByRole("textbox", { name: "Write a message" }).press("Enter");
    await expect(panel(p).locator("[data-replying-banner]")).toHaveCount(0);
    const replyArticle = panel(p).locator("article").filter({ hasText: "Meeting point is at Terminal 1." });
    await expect(replyArticle.locator("[data-reply-quote]")).toBeVisible();
    await expect(replyArticle.locator("[data-reply-quote]")).toContainText("We need the pickup details.");
    await panel(a).getByRole("link", { name: "Expand chat" }).click(); await expect(a).toHaveURL(/\/chat/);
    await expect(panel(a).getByText("We need the pickup details.", { exact: true }).first()).toBeVisible();
    await a.screenshot({ path: evidence + "/admin-inbox.png", fullPage: true });
    const axe = await new AxeBuilder({ page: a }).include("[data-chat-panel]").withTags(["wcag2a", "wcag2aa"]).analyze(); expect(axe.violations).toEqual([]);
    await p.setViewportSize({ width: 390, height: 844 });
    await expect(panel(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await p.screenshot({ path: evidence + "/partner-mobile.png" });
    await p.keyboard.press("Escape"); await expect(panel(p)).toHaveCount(0);
    await p.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await p.evaluate(() => document.documentElement.classList.add("dark"));
    await p.waitForTimeout(250);
    const darkArticle = panel(p).locator("article").filter({ hasText: "We need the pickup details." }).first();
    await darkArticle.locator(".group\\/bubble").hover();
    await darkArticle.locator('[data-reaction-toolbar] button[data-reaction-key="crying"]').click();
    await p.screenshot({ path: evidence + "/partner-dark-mobile.png" });
    await p.screenshot({ path: evidence + "/reaction-preview-dark.png" });
    await p.context().request.put("/api/localization/preference", { data: { locale: "ar" }, headers: { origin: "http://localhost:3113" } });
    await p.reload(); await p.locator('button[aria-haspopup="dialog"][aria-label="المحادثة"]').click();
    await expect(p.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(panel(p).getByRole("textbox", { name: "اكتب رسالة" })).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await p.screenshot({ path: evidence + "/partner-arabic-mobile.png" });
  } finally { await adminContext.close(); await partnerContext.close(); await colleagueContext.close(); }
});
test("staff with viewing permission can read but cannot send or upload", async ({ page }) => {
  await login(page, viewer); await page.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
  await expect(panel(page).getByText("You have read-only access to chat", { exact: true })).toBeVisible();
  await expect(panel(page).getByRole("textbox", { name: "Write a message" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Attach a file" })).toHaveCount(0);
});

test("history paging, scrolled-up unread state, and reconnect recovery keep every message", async ({ browser }) => {
  await db.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: "en" } });
  const ac = await browser.newContext({ baseURL: "http://localhost:3113" }), pc = await browser.newContext({ baseURL: "http://localhost:3113" });
  const a = await ac.newPage(), p = await pc.newPage();
  try {
    await login(a, admin); await login(p, partner);
    const opening = await ac.request.post("/api/platform/chat/conversations", { data: { partnerCompanyId: company.id }, headers: { origin: "http://localhost:3113" } });
    const { data: conversation } = await opening.json();
    for (let index = 0; index < 55; index++) {
      const result = await pc.request.post(`/api/partner/chat/conversations/${conversation.id}/messages`, { data: { requestId: randomUUID(), body: `History item ${index}` }, headers: { origin: "http://localhost:3113" } });
      expect(result.ok()).toBeTruthy();
    }
    await a.goto(`/chat?conversationId=${conversation.id}`);
    await expect(panel(a).locator("article")).toHaveCount(50);
    await panel(a).getByRole("button", { name: "Load older messages" }).click();
    const count = await db.chatMessage.count({ where: { conversationId: conversation.id } });
    await expect(panel(a).locator("article")).toHaveCount(count);
    const scroller = panel(a).locator("[data-chat-messages]");
    await scroller.evaluate(element => { element.scrollTop = 0; element.dispatchEvent(new Event("scroll")); });
    const nextMessage = "New message while reading earlier history";
    await pc.request.post(`/api/partner/chat/conversations/${conversation.id}/messages`, { data: { requestId: randomUUID(), body: nextMessage }, headers: { origin: "http://localhost:3113" } });
    await expect(panel(a).getByRole("button", { name: "New messages", exact: true })).toBeVisible();
    expect(await scroller.evaluate(element => element.scrollTop)).toBeLessThan(20);
    await panel(a).getByRole("button", { name: "New messages", exact: true }).click();
    await expect(panel(a).locator("[data-chat-messages]").getByText(nextMessage, { exact: true })).toBeVisible();
    await ac.setOffline(true);
    await pc.request.post(`/api/partner/chat/conversations/${conversation.id}/messages`, { data: { requestId: randomUUID(), body: "Message sent during connection loss" }, headers: { origin: "http://localhost:3113" } });
    await ac.setOffline(false); await a.bringToFront();
    await expect(panel(a).locator("[data-chat-messages]").getByText("Message sent during connection loss", { exact: true })).toBeVisible();
    const finalCount = await db.chatMessage.count({ where: { conversationId: conversation.id } });
    await expect(panel(a).locator("article")).toHaveCount(finalCount);
    // An open desktop chat does not imply that the user is reading it.
    await a.getByRole("link", { name: "Notifications", exact: true }).first().click();
    await a.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await panel(a).locator("[data-chat-messages]").focus();
    await expect.poll(async () => (await db.chatReadState.findFirst({ where: { conversationId: conversation.id, userId: admin.id } }))?.sequence).toBe(finalCount);
    const outsideChat = a.getByRole("link", { name: "Notifications", exact: true }).first();
    await outsideChat.focus();
    await expect(outsideChat).toBeFocused();
    const longText = "A long message that needs scrolling. ".repeat(130);
    const longResult = await pc.request.post(`/api/partner/chat/conversations/${conversation.id}/messages`, { data: { requestId: randomUUID(), body: longText }, headers: { origin: "http://localhost:3113" } }); expect(longResult.ok()).toBeTruthy();
    const { data: longMessage } = await longResult.json();
    await expect(panel(a).locator(`[data-message-id="${longMessage.id}"]`)).toBeVisible();
    expect((await db.chatReadState.findFirst({ where: { conversationId: conversation.id, userId: admin.id } })).sequence).toBeLessThan(longMessage.sequence);
    const messages = panel(a).locator("[data-chat-messages]"); await messages.focus();
    await messages.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect.poll(async () => (await db.chatReadState.findFirst({ where: { conversationId: conversation.id, userId: admin.id } }))?.sequence).toBe(longMessage.sequence);
    const screenshot = await new AxeBuilder({ page: a }).include("[data-chat-panel]").withTags(["wcag2a", "wcag2aa"]).analyze(); expect(screenshot.violations).toEqual([]);
  } finally { await ac.close(); await pc.close(); }
});

test("storage report and opt-in photo preparation work in the browser", async ({ browser }) => {
  await db.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: "en" } });
  const context = await browser.newContext({ baseURL: "http://localhost:3113" }), page = await context.newPage();
  try {
    const previewRequests = [];
    page.on("request", request => {
      const target = new URL(request.url());
      if (target.pathname.includes("/attachments/") && target.searchParams.get("preview") === "1") previewRequests.push(target.pathname);
    });
    await login(page, admin); await page.goto("/settings?tab=system");
    await expect(page.getByText("Upload storage", { exact: true })).toBeVisible();
    await expect(page.getByText("Metered uploads", { exact: true })).toBeVisible();
    await expect(page.getByText("Development filesystem", { exact: true })).toBeVisible();
    const origin = { origin: "http://localhost:3113" };
    const opening = await context.request.post("/api/platform/chat/conversations", { headers: origin, data: { partnerCompanyId: company.id } });
    expect(opening.ok()).toBeTruthy();
    const { data: conversation } = await opening.json();
    const message = await context.request.post(`/api/platform/chat/conversations/${conversation.id}/messages`, { headers: origin, data: { requestId: randomUUID(), body: "Review this conversation's next photo." } });
    expect(message.ok()).toBeTruthy();
    const sharp = requireApi("sharp"), photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "gold" } }).png().toBuffer();
    await login(page, partner); await page.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await panel(page).locator('input[type="file"]').setInputFiles({ name: "large-photo.png", mimeType: "image/png", buffer: photo });
    await panel(page).getByRole("button", { name: "Preview a smaller photo", exact: true }).click();
    await expect(panel(page).getByRole("img", { name: "Smaller photo preview" })).toBeVisible();
    await panel(page).getByRole("button", { name: "Use smaller copy", exact: true }).click();
    await expect(panel(page).getByText("large-photo.jpg", { exact: true })).toBeVisible();
    await panel(page).getByRole("button", { name: "Minimize chat" }).click();
    await page.getByRole("link", { name: "Notifications", exact: true }).first().click();
    await page.locator('button[aria-haspopup="dialog"][aria-label="Chat"]').click();
    await expect(panel(page).getByText("large-photo.jpg", { exact: true })).toBeVisible();
    await panel(page).getByRole("button", { name: "Send message", exact: true }).click();
    await expect.poll(async () => db.chatAttachment.count({ where: { fileName: "large-photo.jpg" } })).toBe(1);
    const saved = await db.chatAttachment.findFirstOrThrow({ where: { fileName: "large-photo.jpg" }, include: { message: true } });
    expect(saved.mimeType).toBe("image/jpeg"); expect(saved.byteSize).toBeLessThan(photo.length);
    const response = await context.request.get(`/api/partner/chat/conversations/${saved.message.conversationId}/attachments/${saved.id}`);
    expect(response.ok()).toBeTruthy(); const metadata = await sharp(await response.body()).metadata();
    expect(metadata.width).toBe(2400); expect(metadata.height).toBe(1800);
    const preview = await context.request.get(`/api/partner/chat/conversations/${saved.message.conversationId}/attachments/${saved.id}?preview=1`);
    expect(preview.ok()).toBeTruthy(); const previewMetadata = await sharp(await preview.body()).metadata();
    expect(previewMetadata.width).toBe(960); expect(previewMetadata.height).toBe(720); expect(previewMetadata.format).toBe("webp");
    const image = panel(page).getByRole("img", { name: "large-photo.jpg", exact: true });
    await expect(image).toBeVisible();
    const originalPath = `/api/partner/chat/conversations/${saved.message.conversationId}/attachments/${saved.id}`;
    expect(previewRequests.filter(target => target === originalPath)).toHaveLength(1);
    await image.click();
    const close = page.getByRole("button", { name: "Close preview" });
    await expect(close).toBeVisible();
    const viewer = page.getByRole("img", { name: "large-photo.jpg", exact: true }).last();
    await expect(viewer).toBeVisible();
    expect(previewRequests.filter(target => target === originalPath)).toHaveLength(1);
    await close.click();
    const reply = await context.request.post(`/api/partner/chat/conversations/${conversation.id}/messages`, {
      headers: origin, data: { requestId: randomUUID(), body: "Photo received.", replyToId: saved.message.id },
    });
    expect(reply.ok()).toBeTruthy();
    const quote = panel(page).locator("article").filter({ hasText: "Photo received." }).locator("[data-reply-quote] img");
    await expect(quote).toBeVisible();
    expect(previewRequests.filter(target => target === originalPath)).toHaveLength(1);
  } finally { await context.close(); }
});
