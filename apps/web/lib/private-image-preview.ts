import { fetchApiResponse } from "./api-fetch";

export type PrivatePreviewSize = 480 | 960 | 1600;

export function privateImageSource(source: string, edge: PrivatePreviewSize = 960) {
  if (/^(blob:|data:)/.test(source)) return source;
  const [path = "", query] = source.split("?", 2);
  const params = new URLSearchParams(query);
  params.delete("inline");
  params.set("preview", "1");
  if (edge === 960) params.delete("edge");
  else params.set("edge", String(edge));
  return `${path}?${params}`;
}

type Preview = {
  controller: AbortController;
  consumers: number;
  objectUrl?: string;
  result: Promise<string>;
};

// Reuse only in the active views. Once the last consumer closes, the next
// view must request fresh authorization and the object URL is released.
const previews = new Map<string, Preview>();

function clearPreview(key: string, preview: Preview) {
  if (previews.get(key) === preview) previews.delete(key);
  preview.controller.abort();
  if (preview.objectUrl) URL.revokeObjectURL(preview.objectUrl);
}

export function subscribeToPrivatePreview(scope: string, source: string, backgroundPreview: boolean) {
  const key = JSON.stringify([scope, source]);
  let preview = previews.get(key);
  if (!preview) {
    const controller = new AbortController();
    const entry: Preview = {
      controller,
      consumers: 0,
      result: fetchApiResponse(source, { signal: controller.signal, backgroundPreview }, 60000).then(async response => {
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
          await response.body?.cancel();
          throw new Error("Unable to preview file as an image");
        }
        const blob = await response.blob();
        controller.signal.throwIfAborted();
        entry.objectUrl = URL.createObjectURL(blob);
        return entry.objectUrl;
      }).catch(error => { clearPreview(key, entry); throw error; }),
    };
    previews.set(key, entry);
    preview = entry;
  }
  const entry = preview;
  entry.consumers++;
  let released = false;
  return {
    result: entry.result,
    release() {
      if (released) return;
      released = true;
      if (!--entry.consumers && previews.get(key) === entry) clearPreview(key, entry);
    },
  };
}
