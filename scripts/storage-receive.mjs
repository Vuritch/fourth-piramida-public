import { open, link, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { verifyStorageArchive } from "./storage-archive.mjs";

/** Publish only after the producer exits successfully and authentication passes. */
export async function receiveStorageArchive(output, passphrase, stream, producerFinished = Promise.resolve()) {
  producerFinished.catch(() => {});
  const target = resolve(output), partial = target + ".partial";
  const file = await open(partial, "wx", 0o600);
  try {
    for await (const bytes of stream) await file.writeFile(bytes);
    await producerFinished; await file.sync(); await file.close();
    const manifest = await verifyStorageArchive(partial, passphrase);
    await link(partial, target);
    return manifest;
  } finally { await file.close().catch(() => {}); await unlink(partial).catch(() => {}); }
}
