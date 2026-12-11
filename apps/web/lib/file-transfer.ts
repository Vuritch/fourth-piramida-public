// One browser tab shares two slots across uploads, downloads and private previews.
// A download retains its slot until its body has been consumed or cancelled.
const maximum = 2;
let active = 0;
let activePreviews = 0;
const queue: { preview: boolean; start: () => void; abort: () => void }[] = [];
function drain() {
  while (active < maximum) {
    const interactive = queue.findIndex(entry => !entry.preview);
    const next = interactive >= 0 ? interactive : activePreviews === 0 && queue.length ? 0 : -1;
    if (next === -1) return;
    queue.splice(next, 1)[0]!.start();
  }
}
async function acquire(signal: AbortSignal, preview: boolean): Promise<() => void> {
  signal.throwIfAborted();
  if (queue.length >= 64) throw new Error("Several files are waiting. Please try again in a moment.");
  return new Promise((resolve, reject) => {
    const entry = { preview, start: () => {
      signal.removeEventListener("abort", entry.abort);
      if (signal.aborted) { reject(signal.reason); drain(); return; }
      active++;
      if (preview) activePreviews++;
      let released = false;
      resolve(() => { if (!released) { released = true; active--; if (preview) activePreviews--; drain(); } });
    }, abort: () => { const index = queue.indexOf(entry); if (index >= 0) queue.splice(index, 1); reject(signal.reason); } };
    signal.addEventListener("abort", entry.abort, { once: true });
    queue.push(entry); drain();
  });
}
export function isFileTransfer(url: string | URL | Request, init: RequestInit) {
  const origin = typeof window !== "undefined" ? window.location?.origin || "http://local.invalid" : "http://local.invalid";
  const target = new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url, origin);
  if (target.origin !== origin) return false;
  const path = target.pathname;
  if (!/^\/api\/(?:partner|platform)\//.test(path)) return false;
  return typeof Blob !== "undefined" && init.body instanceof Blob || typeof FormData !== "undefined" && init.body instanceof FormData ||
    /\/(?:attachments\/[^/]+|documents\/[^/]+|receipts\/[^/]+|receipt|receipt-file|pdf|voucher\.pdf|monthly-export)$/.test(path);
}
export type TransferRequest = RequestInit & { onUploadProgress?: (percentage: number) => void; backgroundPreview?: boolean };

function uploadWithProgress(url: string | URL, init: TransferRequest & { signal: AbortSignal }, bytes: Blob) {
  return new Promise<Response>((resolve, reject) => {
    init.signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const finish = () => init.signal.removeEventListener("abort", abort);
    xhr.open(init.method ?? "POST", url.toString());
    new Headers(init.headers).forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total) init.onUploadProgress?.(Math.round(event.loaded * 100 / event.total));
    };
    xhr.onload = () => {
      finish();
      const headers = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const separator = line.indexOf(":");
        if (separator > 0) headers.append(line.slice(0, separator), line.slice(separator + 1).trim());
      }
      const body = [204, 205, 304].includes(xhr.status) ? null : xhr.responseText;
      resolve(new Response(body, { status: xhr.status, statusText: xhr.statusText, headers }));
    };
    xhr.onerror = () => { finish(); reject(new TypeError("Upload connection interrupted")); };
    xhr.onabort = () => { finish(); reject(init.signal.reason); };
    init.signal.addEventListener("abort", abort, { once: true });
    init.onUploadProgress?.(0);
    xhr.send(bytes);
  });
}

export async function transferFetch(url: string | URL | Request, init: TransferRequest & { signal: AbortSignal }): Promise<Response> {
  const release = await acquire(init.signal, init.backgroundPreview === true);
  try {
    if (init.onUploadProgress && init.body instanceof Blob && !(url instanceof Request)) {
      return await uploadWithProgress(url, init, init.body).finally(release);
    }
    const response = await fetch(url, init);
    if (!response.body) { release(); return response; }
    const reader = response.body.getReader();
    let done = false;
    const finish = () => { if (!done) { done = true; init.signal.removeEventListener("abort", abort); release(); } };
    const abort = () => { void reader.cancel().catch(() => {}); finish(); };
    init.signal.addEventListener("abort", abort, { once: true });
    if (init.signal.aborted) abort();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try { const chunk = await reader.read(); if (chunk.done) { finish(); controller.close(); } else controller.enqueue(chunk.value); }
        catch (error) { finish(); controller.error(error); }
      },
      async cancel(reason) { try { await reader.cancel(reason); } finally { finish(); } },
    });
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) { release(); throw error; }
}
