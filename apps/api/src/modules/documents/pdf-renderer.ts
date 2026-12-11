import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, type Browser } from "playwright";
import { escapeHtml, type DocumentAssets } from "./document-template.js";

const require = createRequire(import.meta.url);
let assets: DocumentAssets | undefined;
export function documentAssets(): DocumentAssets {
  if (assets) return assets;
  // Static fonts preserve normal PDF text mappings; Chromium outlines variable fonts as Type3 glyphs.
  const fontCss = [
    ["@fontsource/noto-sans", "Noto Sans", "DocumentSans"],
    ["@fontsource/noto-sans-arabic", "Noto Sans Arabic", "DocumentArabic"],
  ].flatMap(([packageName, original, family]) => [400, 600, 700].map((weight) =>
    readFileSync(require.resolve(`${packageName}/${weight}.css`), "utf8")
      .replaceAll(original!, family!).replace(/url\(\.\/files\/([^)]+)\)/g, (_match, file: string) =>
        `url(data:font/${file.endsWith(".woff2") ? "woff2" : "woff"};base64,${readFileSync(require.resolve(`${packageName}/files/${file}`)).toString("base64")})`))).join("");
  assets = {
    fontCss,
    logo: `data:image/png;base64,${readFileSync(new URL("../../../assets/fourth-piramida-logo.png", import.meta.url)).toString("base64")}`,
  };
  return assets;
}
export class PdfUnavailableError extends Error {
  constructor() { super("The PDF could not be prepared. Please try again shortly."); }
}
let browser: Promise<Browser> | null = null, active = 0, closing = false;
const waiters: { resolve: () => void; reject: () => void; timer: ReturnType<typeof setTimeout> }[] = [];
async function slot() {
  if (closing || waiters.length >= 12) throw new PdfUnavailableError();
  if (active < 2) { active++; return; }
  await new Promise<void>((resolve, reject) => {
    const waiter = { resolve, reject: () => reject(new PdfUnavailableError()), timer: setTimeout(() => {
      const index = waiters.indexOf(waiter); if (index >= 0) waiters.splice(index, 1); reject(new PdfUnavailableError());
    }, 20000) };
    waiters.push(waiter);
  });
}
function release() {
  const next = waiters.shift();
  if (next) { clearTimeout(next.timer); next.resolve(); } else active--;
}
async function getBrowser() {
  if (!browser) browser = chromium.launch({ headless: true }).then((instance) => {
    instance.once("disconnected", () => { browser = null; }); return instance;
  }).catch((error: unknown) => { browser = null; throw error; });
  return browser;
}
export async function renderDocumentPdf(html: string, reference: string): Promise<Buffer> {
  await slot();
  let context: Awaited<ReturnType<Browser["newContext"]>> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    context = await (await getBrowser()).newContext({ javaScriptEnabled: false, offline: true });
    deadline = setTimeout(() => { void context?.close().catch(() => {}); }, 45000);
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.setContent(html, { waitUntil: "load", timeout: 15000 });
    await page.evaluate("document.fonts.ready");
    return await page.pdf({ format: "A4", printBackground: true, tagged: true, outline: true,
      margin: { top: "14mm", bottom: "19mm", left: "16mm", right: "16mm" }, displayHeaderFooter: true,
      headerTemplate: "<span></span>", footerTemplate: `<div style="width:100%;font-family:Arial,sans-serif;font-size:8px;color:#627487;margin:0 16mm;display:flex;justify-content:space-between;border-top:1px solid #dce5ec;padding-top:8px"><span>FOURTH PIRAMIDA · ${escapeHtml(reference)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>` });
  } catch { throw new PdfUnavailableError(); }
  finally { if (deadline) clearTimeout(deadline); await context?.close().catch(() => {}); release(); }
}
export async function closePdfRenderer() {
  closing = true;
  for (const waiter of waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(); }
  const current = browser; browser = null; await current?.then((instance) => instance.close()).catch(() => {});
}
