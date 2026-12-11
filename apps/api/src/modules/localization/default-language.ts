import { database } from "../../database.js";

/** The configured default is a data record, never a compile-time locale list. */
export async function defaultLanguageCode(): Promise<string> {
  const language = await database.platformLanguage.findFirst({ where: { isDefault: true },
    select: { code: true } });
  if (!language) throw new Error("A default platform language must be configured.");
  return language.code;
}
