import { arPlatformCopy } from "./ar.js";
import { dePlatformCopy } from "./de.js";
import { plPlatformCopy } from "./pl.js";

export { arPlatformCopy, dePlatformCopy, plPlatformCopy };

export function platformDictionary(locale: string): Readonly<Record<string, string>> {
  const base = locale.toLowerCase().split("-")[0];
  if (base === "ar") return arPlatformCopy;
  if (base === "de") return dePlatformCopy;
  if (base === "pl") return plPlatformCopy;
  return {};
}
