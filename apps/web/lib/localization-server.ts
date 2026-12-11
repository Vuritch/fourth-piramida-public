import { cache } from "react";
import { cookies, headers } from "next/headers";
import type { Metadata } from "next";

import { canonicalLanguageCode, createUiTranslator, isLanguageCode, uiMessageId, type UiTemplate } from "@fourth-piramida/localization";
import { uiCatalog } from "@fourth-piramida/localization/catalog";
import type { LocalizationBootstrap } from "@/components/localization-provider";
import { getInternalApiUrl } from "@/lib/internal-api-proxy";
import { localizationRouteSources } from "./localization-route-sources";
import { sessionCookieNames } from "./session-cookie-names";

type LocaleMetadata = Omit<LocalizationBootstrap, "messages" | "templates">;
const guestMetadata = new Map<string, { value: Promise<LocaleMetadata | null>; expires: number }>();

async function readMetadata(url: URL, cookie?: string): Promise<LocaleMetadata | null> {
  const response = await fetch(url, {
    ...(cookie ? { headers: { cookie } } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) return null;
  const { data } = await response.json() as { data?: LocaleMetadata };
  return data && isLanguageCode(data.locale) && typeof data.catalogVersion === "string"
    && (data.direction === "LTR" || data.direction === "RTL") && Array.isArray(data.languages) ? data : null;
}

function readGuestMetadata(url: URL) {
  const key = url.href;
  const cached = guestMetadata.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = readMetadata(url).then(metadata => {
    const current = guestMetadata.get(key);
    if (current?.value === value) {
      if (metadata) current.expires = Date.now() + 10_000;
      else guestMetadata.delete(key);
    }
    return metadata;
  }).catch(error => {
    if (guestMetadata.get(key)?.value === value) guestMetadata.delete(key);
    throw error;
  });
  guestMetadata.set(key, { value, expires: Date.now() + 2000 });
  const oldest = guestMetadata.keys().next().value;
  if (guestMetadata.size > 32 && oldest !== undefined) guestMetadata.delete(oldest);
  return value;
}

export const serverLocalization = cache(async (): Promise<LocalizationBootstrap | null> => {
  try {
    const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
    const privateRequest = sessionCookieNames.some(name => cookieStore.has(name)) || requestHeaders.has("authorization");
    const preference = cookieStore.get("fp_locale")?.value ?? "";
    const requestedLocale = isLanguageCode(preference) ? canonicalLanguageCode(preference) : "";
    const metadataUrl = new URL("/api/localization/metadata", getInternalApiUrl());
    const guestUrl = new URL(metadataUrl);
    if (requestedLocale) guestUrl.searchParams.set("locale", requestedLocale);
    for (let attempt = 0; attempt < 2; attempt++) {
      const metadata = privateRequest ? await readMetadata(metadataUrl, requestHeaders.get("cookie") ?? "")
        : await readGuestMetadata(guestUrl);
      if (!metadata) return null;
      const catalogUrl = new URL("/api/localization/catalog", getInternalApiUrl());
      catalogUrl.search = new URLSearchParams({ locale: metadata.locale, version: metadata.catalogVersion ?? "" }).toString();
      const catalog = await fetch(catalogUrl, { cache: "force-cache", signal: AbortSignal.timeout(2000) });
      if (catalog.status === 409 && attempt === 0) {
        if (!privateRequest) guestMetadata.delete(guestUrl.href);
        continue;
      }
      if (!catalog.ok) return null;
      const { data } = await catalog.json() as { data: { messages: Record<string, string>; templates?: readonly UiTemplate[] } };
      return { ...metadata, ...data };
    }
    return null;
  } catch { return null; }
});

const messageIdsByRoute = new Map<string, Set<string>>();
const catalogMessageIds = new Set(uiCatalog.map(entry => entry.id));
const serverTemplateIds = new Set(uiCatalog.filter(entry =>
  entry.locations.some(location => location.startsWith("apps/api/"))
).map(entry => entry.id));
const parameterizedRoutes = Object.keys(localizationRouteSources).filter(route => route.includes("["))
  .map(route => [route, new RegExp(`^${route.replace(/\[[^/]+?\]/g, "[^/]+")}$`)] as const);

export function localizationForPage(bootstrap: LocalizationBootstrap | null, pathname: string | null) {
  if (!bootstrap?.catalogVersion || !pathname) return bootstrap;
  const route = Object.hasOwn(localizationRouteSources, pathname) ? pathname : parameterizedRoutes.find(([, pattern]) => pattern.test(pathname))?.[0];
  if (!route) return bootstrap;
  let ids = messageIdsByRoute.get(route);
  if (!ids) {
    const files = new Set(localizationRouteSources[route]);
    ids = new Set(uiCatalog.filter(entry => entry.locations.some(location => files.has(location) || location.startsWith("shared:"))).map(entry => entry.id));
    messageIdsByRoute.set(route, ids);
  }
  const entries = Object.entries(bootstrap.messages);
  // Tenant-managed names and other dynamic translations have no source file.
  const messages = Object.fromEntries(entries.filter(([id]) => ids.has(id) || !catalogMessageIds.has(id)));
  // API validation can arrive on any page. Keep its templates and scope the UI templates to the rendered route.
  const templates = bootstrap.templates?.filter(({ source }) => {
    const id = uiMessageId(source);
    return ids.has(id) || serverTemplateIds.has(id) || !catalogMessageIds.has(id);
  });
  return Object.keys(messages).length === entries.length && templates?.length === bootstrap.templates?.length
    ? bootstrap
    : { ...bootstrap, messages, ...(templates ? { templates } : {}), partial: true };
}

export function translateServer(source: string, bootstrap: LocalizationBootstrap | null): string {
  return createUiTranslator(bootstrap?.messages ?? {}, bootstrap?.templates)(source);
}

export async function localizedMetadata(title: string, description?: string): Promise<Metadata> {
  const bootstrap = await serverLocalization();
  return { title: translateServer(title, bootstrap),
    ...(description ? { description: translateServer(description, bootstrap) } : {}) };
}
