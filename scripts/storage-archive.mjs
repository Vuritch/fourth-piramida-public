import { createCipheriv, createDecipheriv, randomBytes, scrypt as derive, createHash } from "node:crypto";
import { promisify } from "node:util";
import { createReadStream } from "node:fs";
import { open, mkdir, readdir, unlink, link } from "node:fs/promises";
import { join, resolve } from "node:path";

const scrypt = promisify(derive), magic = Buffer.from("FPBAK001"), frameLimit = 1024 * 1024;
const names = ["database.dump", "uploads.tar"];
async function keyFor(passphrase, salt) {
  if (passphrase.length < 32) throw new Error("Use a backup passphrase of at least 32 characters.");
  return scrypt(passphrase, salt, 32);
}
function frame(type, bytes) { const header = Buffer.alloc(5); header[0] = type; header.writeUInt32BE(bytes.length, 1); return Buffer.concat([header, bytes]); }

/** The same authenticated format can be written locally or streamed over SSH. */
export async function* storageArchiveStream(passphrase, entries, metadata = {}) {
  if (entries.length !== 2) throw new Error("A backup requires the database and uploads together.");
  const salt = randomBytes(16), nonce = randomBytes(12), header = Buffer.concat([magic, salt, nonce]);
  const cipher = createCipheriv("aes-256-gcm", await keyFor(passphrase, salt), nonce); cipher.setAAD(header);
  yield header;
  const manifest = { version: 1, createdAt: new Date().toISOString(), metadata, entries: [] };
  for (let i = 0; i < entries.length; i++) {
    const hash = createHash("sha256"); let size = 0;
    for await (const piece of entries[i]) {
      const bytes = Buffer.from(piece);
      for (let pos = 0; pos < bytes.length; pos += frameLimit) {
        const chunk = bytes.subarray(pos, pos + frameLimit); size += chunk.length; hash.update(chunk);
        yield cipher.update(frame(i + 1, chunk));
      }
    }
    if (!size) throw new Error("Empty backup component: " + names[i]);
    yield cipher.update(frame(i + 1, Buffer.alloc(0)));
    manifest.entries.push({ name: names[i], size, sha256: hash.digest("hex") });
  }
  yield cipher.update(frame(3, Buffer.from(JSON.stringify(manifest))));
  yield cipher.final(); yield cipher.getAuthTag();
}
export async function createStorageArchive(path, passphrase, entries, metadata = {}) {
  const partial = resolve(path) + ".partial", file = await open(partial, "wx", 0o600);
  try {
    for await (const bytes of storageArchiveStream(passphrase, entries, metadata)) await file.writeFile(bytes);
    await file.sync(); await file.close();
    const manifest = await verifyStorageArchive(partial, passphrase);
    await link(partial, resolve(path)); return manifest;
  } finally { await file.close().catch(() => {}); await unlink(partial).catch(() => {}); }
}

export async function verifyStorageArchive(path, passphrase, extractDirectory) {
  const input = await open(path, "r"); const outputs = [];
  let directory;
  try {
    const stats = await input.stat(); if (stats.size < 57) throw new Error("Backup is incomplete.");
    const header = Buffer.alloc(36); await input.read(header, 0, 36, 0);
    if (!header.subarray(0, 8).equals(magic)) throw new Error("Unsupported backup format.");
    const tag = Buffer.alloc(16); await input.read(tag, 0, 16, stats.size - 16);
    const decipher = createDecipheriv("aes-256-gcm", await keyFor(passphrase, header.subarray(8, 24)), header.subarray(24));
    decipher.setAAD(header); decipher.setAuthTag(tag);
    if (extractDirectory) {
      directory = resolve(extractDirectory); await mkdir(directory, { recursive: true, mode: 0o700 });
      if ((await readdir(directory)).length) throw new Error("Extract only into an empty protected directory.");
      for (const name of names) outputs.push(await open(join(directory, name), "wx", 0o600));
    }
    const hashes = names.map(() => createHash("sha256")), sizes = [0, 0];
    let pending = Buffer.alloc(0), index = 0, manifest;
    async function consume(bytes) {
      pending = Buffer.concat([pending, bytes]);
      while (pending.length >= 5) {
        const type = pending[0], size = pending.readUInt32BE(1);
        if (size > frameLimit || type !== index + 1 || type > 3) throw new Error("Invalid backup framing.");
        if (pending.length < 5 + size) break;
        const chunk = pending.subarray(5, 5 + size); pending = pending.subarray(5 + size);
        if (type === 3) {
          if (manifest || !size) throw new Error("Invalid backup manifest.");
          manifest = JSON.parse(chunk.toString("utf8")); index++;
        } else if (!size) index++;
        else { hashes[index].update(chunk); sizes[index] += size; if (outputs[index]) await outputs[index].writeFile(chunk); }
      }
    }
    for await (const chunk of createReadStream(path, { start: 36, end: stats.size - 17, highWaterMark: 64 * 1024 })) await consume(decipher.update(chunk));
    await consume(decipher.final()); // Authentication must succeed before any restore.
    if (pending.length || index !== 3 || !manifest || manifest.version !== 1 || manifest.entries?.length !== 2) throw new Error("Incomplete backup.");
    for (let i = 0; i < 2; i++) {
      const item = manifest.entries[i];
      if (!sizes[i] || item.name !== names[i] || item.size !== sizes[i] || item.sha256 !== hashes[i].digest("hex")) throw new Error("Backup checksum mismatch.");
    }
    for (const output of outputs) { await output.sync(); await output.close(); }
    return manifest;
  } catch (error) {
    for (const output of outputs) await output.close().catch(() => {});
    // Only files opened by this invocation may be removed.
    if (directory) for (let i = 0; i < outputs.length; i++) await unlink(join(directory, names[i])).catch(() => {});
    throw error;
  } finally { await input.close(); }
}
