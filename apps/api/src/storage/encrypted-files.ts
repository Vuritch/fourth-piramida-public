import { constants } from "node:fs";
import { mkdir, open, link, unlink, lstat, realpath, readdir } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";

const magic = Buffer.from("FPFILE01");
export const PRIVATE_FILE_OVERHEAD = magic.length + 12 + 16;
const maximum = 20 * 1024 * 1024;
const families = new Set(["booking-documents", "finance-receipts", "dispute-attachments", "chat-attachments"]);
export class PrivateFileError extends Error { constructor() { super("The private file could not be read or written securely."); } }

/** Each immutable object is authenticated against its namespace/key, not just its bytes. */
export class EncryptedFileStore {
  constructor(readonly root: string, readonly namespace: string, private readonly key: Buffer) {
    if (!isAbsolute(root) || !families.has(namespace) || key.length !== 32) throw new PrivateFileError();
  }
  private name(key: string) {
    if (!/^[0-9a-f-]{36}\.blob$/.test(key)) throw new PrivateFileError();
    return key;
  }
  private async directory() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const root = resolve(this.root);
    if ((await lstat(root)).isSymbolicLink() || resolve(await realpath(root)) !== root) throw new PrivateFileError();
    const dir = join(root, this.namespace);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if ((await lstat(dir)).isSymbolicLink() || resolve(await realpath(dir)) !== dir) throw new PrivateFileError();
    return dir;
  }
  async put(key: string, bytes: Buffer) {
    key = this.name(key);
    if (!bytes.length || bytes.length > maximum) throw new PrivateFileError();
    const dir = await this.directory(), target = join(dir, key), temporary = join(dir, `.${randomUUID()}.pending`);
    const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(`${this.namespace}/${key}`));
    const encrypted = Buffer.concat([magic, nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
    const file = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    try {
      await file.writeFile(encrypted); await file.sync(); await file.close();
      // An atomic, no-overwrite publication on the same persistent filesystem.
      await link(temporary, target);
    } finally { await file.close().catch(() => {}); await unlink(temporary).catch(() => {}); }
  }
  private async openFile(key: string) {
    const file = await open(join(await this.directory(), this.name(key)), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const details = await file.stat();
      if (!details.isFile() || details.size <= PRIVATE_FILE_OVERHEAD || details.size > maximum + PRIVATE_FILE_OVERHEAD) throw new PrivateFileError();
      return file;
    } catch (error) { await file.close(); throw error; }
  }
  async assertAvailable(key: string) {
    await (await this.openFile(key)).close();
  }
  async get(key: string) {
    const file = await this.openFile(key);
    try {
      const bytes = await file.readFile();
      if (!bytes.subarray(0, magic.length).equals(magic)) throw new PrivateFileError();
      const decipher = createDecipheriv("aes-256-gcm", this.key, bytes.subarray(magic.length, magic.length + 12));
      decipher.setAAD(Buffer.from(`${this.namespace}/${key}`)); decipher.setAuthTag(bytes.subarray(-16));
      try { return Buffer.concat([decipher.update(bytes.subarray(magic.length + 12, -16)), decipher.final()]); }
      catch { throw new PrivateFileError(); }
    } finally { await file.close(); }
  }
  async remove(key: string) { await unlink(join(await this.directory(), this.name(key))).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }); }
  async cleanupPending(before: Date) {
    const dir = await this.directory(); let removed = 0;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^\.[0-9a-f-]{36}\.pending$/.test(entry.name)) continue;
      const path = join(dir, entry.name), stats = await lstat(path);
      if (stats.isFile() && stats.mtime < before) { await unlink(path); removed++; }
    }
    return removed;
  }
}
