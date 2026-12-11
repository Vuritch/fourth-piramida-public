import { inspectTranslationImport } from "./localization-import";

self.addEventListener("message", async (event: MessageEvent<{ file: File; locale: string }>) => {
  const { file, locale } = event.data;
  try { self.postMessage(inspectTranslationImport(await file.text(), locale)); }
  catch { self.postMessage({ error: "read" }); }
});
