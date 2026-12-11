"use client";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { apiFetch, fetchApiResponse, requestErrorMessage } from "@/lib/api-fetch";
import { subscribeToPrivatePreview } from "@/lib/private-image-preview";
import { cn } from "@/lib/utils";
import { T } from "./localization-provider";

export function PrivateImage({ src, previewScope = "", placeholderClassName, onLoadError, ...props }: Omit<ComponentProps<"img">, "src" | "onError"> & { src: string; previewScope?: string; placeholderClassName?: string; onLoadError?: () => void }) {
  const container = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(props.loading !== "lazy");
  const [state, setState] = useState({ source: "", url: "", error: "" });
  const errorCallback = useRef(onLoadError); errorCallback.current = onLoadError;
  useEffect(() => {
    if (visible || !container.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setVisible(true); }, { rootMargin: "200px" });
    observer.observe(container.current); return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    if (/^(blob:|data:)/.test(src)) { setState({ source: src, url: src, error: "" }); return; }
    let active = true;
    const subscription = subscribeToPrivatePreview(previewScope, src, props.loading === "lazy");
    const expire = () => { active = false; subscription.release(); setState({ source: "", url: "", error: "" }); };
    window.addEventListener("session:expired", expire);
    subscription.result.then(url => {
      if (active) setState({ source: src, url, error: "" });
    }).catch(error => { if (active) { setState({ source: src, url: "", error: requestErrorMessage(error) }); errorCallback.current?.(); } });
    return () => {
      active = false;
      window.removeEventListener("session:expired", expire);
      subscription.release();
    };
  }, [src, visible, previewScope, props.loading]);
  return <span ref={container} className={cn("inline-block min-h-10 max-w-full", state.source !== src && placeholderClassName)} aria-busy={visible && state.source !== src}>
    {state.source === src && state.url ? <img {...props} src={state.url} onError={() => { setState({ source: src, url: "", error: "Unable to preview file as an image" }); errorCallback.current?.(); }} />
      : state.source === src && state.error ? <span className="block p-2 text-xs" role="status"><T source={state.error} /> </span>
      : <span className="sr-only"><T source="Loading..." /></span>}
  </span>;
}

export function PrivateFileLink({ href, children, download, nativeDownload = false, ...props }: Omit<ComponentProps<"a">, "href" | "download"> & { href: string; download?: string; nativeDownload?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <><a {...props} href={href} download={download} aria-busy={busy} onClick={async event => {
    props.onClick?.(event);
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || /^(blob:|data:)/.test(href)) return;
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    if (nativeDownload && download) {
      try {
        const check = new URL(href, window.location.origin);
        if (check.origin !== window.location.origin) throw new Error("Unable to download file. Please try again.");
        check.searchParams.set("download", "check");
        await apiFetch(check.pathname + check.search);
        const link = document.createElement("a");
        link.href = href;
        link.download = download;
        link.click();
      } catch (cause) { setError(requestErrorMessage(cause)); }
      finally { setBusy(false); }
      return;
    }
    const opened = props.target === "_blank" && !download ? window.open("about:blank", "_blank") : null;
    if (opened) opened.opener = null;
    try {
      const response = await fetchApiResponse(href, {}, 120000);
      if (!response.ok) throw new Error("Unable to download file. Please try again.");
      const blob = await response.blob(), objectUrl = URL.createObjectURL(blob);
      const disposition = response.headers.get("content-disposition");
      if (opened && !/^attachment\b/i.test(disposition ?? "")) { opened.location.replace(objectUrl); setTimeout(() => URL.revokeObjectURL(objectUrl), 600000); return; }
      opened?.close();
      const link = document.createElement("a"); link.href = objectUrl;
      const encoded = response.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      link.download = download || (encoded ? decodeURIComponent(encoded) : "document-file"); link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (cause) { opened?.close(); setError(requestErrorMessage(cause)); }
    finally { setBusy(false); }
  }}>{children}</a>{error && <span role="alert" className="block text-xs text-destructive"><T source={error} /></span>}</>;
}
