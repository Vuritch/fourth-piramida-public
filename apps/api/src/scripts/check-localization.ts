import { database } from "../database.js";
import { LocalizationService } from "../modules/localization/localization.service.js";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

try {
  const service = new LocalizationService();
  const exportDir = path.resolve(import.meta.dirname, "../../../../.local/localization");
  const exportMissing = process.argv.includes("--export-missing");
  if (exportMissing) await mkdir(exportDir, { recursive: true });
  for (const language of await service.languages()) {
    const catalog = await service.catalogFor(language.code);
    console.log(JSON.stringify({ language: language.code, enabled: language.isEnabled, source: language.isSource,
      total: catalog.total, translated: catalog.translated, missing: catalog.total - catalog.translated,
      percent: catalog.completenessPercent, identicalToSource: catalog.identicalToSource,
      businessCoverage: catalog.businessCoverage }));
    if (exportMissing && !language.isSource) {
      const template = await service.template(language.code, { missingOnly: true, limit: 10000 });
      await writeFile(path.join(exportDir, `${language.code}-missing.json`), JSON.stringify(template, null, 2) + "\n");
    }
  }
} catch (error) { console.error(error); process.exitCode = 1; }
finally { await database.$disconnect(); }
