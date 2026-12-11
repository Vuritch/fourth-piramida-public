"use client";
import { useEffect, useRef, useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { prepareUploadPhoto } from "@/lib/prepare-upload-photo";

/** The user previews a smaller copy and explicitly chooses it before upload. */
export function UploadPhotoTools({ file, onChange, disabled, onBusyChange }: Readonly<{ file: File | null; onChange: (file: File) => void; disabled: boolean; onBusyChange: (busy: boolean) => void }>) {
  const t = useT(); const [candidate, setCandidate] = useState<File | null>(null), [preview, setPreview] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const currentFile = useRef(file); currentFile.current = file;
  useEffect(() => { setCandidate(null); setError(""); }, [file]);
  useEffect(() => { if (!candidate) { setPreview(""); return; } const url = URL.createObjectURL(candidate); setPreview(url); return () => URL.revokeObjectURL(url); }, [candidate]);
  if (!file) return null;
  const image = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  const size = (bytes: number) => `${(bytes / 1048576).toFixed(2)} MB`;
  async function optimize() {
    if (!file) return; setBusy(true); onBusyChange(true); setError("");
    try { const result = await prepareUploadPhoto(file); if (currentFile.current !== file) return; if (result === file) setError(t("This file is already compact. Keep the original.")); else setCandidate(result); }
    catch { setError(t("The photo could not be optimized. You can still upload the original.")); }
    finally { setBusy(false); onBusyChange(false); }
  }
  return <div className="space-y-2 text-xs text-muted-foreground">
    <p>{t("Selected file: {size}. The original is preserved unless you choose a smaller copy.", { size: size(file.size) })}</p>
    {image && !candidate && <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => void optimize()}><T source="Preview a smaller photo" /></Button>}
    {candidate && <div className="space-y-2 rounded-lg border p-3">
      {preview && <img src={preview} alt={t("Smaller photo preview")} className="max-h-56 max-w-full rounded object-contain" />}
      <p>{t("Smaller copy: {size}. Check that all text is readable before choosing it.", { size: size(candidate.size) })}</p>
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={disabled} onClick={() => onChange(candidate)}><T source="Use smaller copy" /></Button><Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setCandidate(null)}><T source="Keep original" /></Button></div>
    </div>}
    {error && <p role="status">{t(error)}</p>}
  </div>;
}
