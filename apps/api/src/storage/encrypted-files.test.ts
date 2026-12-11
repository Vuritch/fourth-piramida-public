import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, copyFile, symlink, rm, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EncryptedFileStore, PRIVATE_FILE_OVERHEAD } from "./encrypted-files.js";

test("private filesystem authenticates content and identity, refuses overwrite and never stores plaintext", async () => {
  const root = await mkdtemp(join(tmpdir(), "fp-files-test-")), secret = randomBytes(32), key = `${randomUUID()}.blob`;
  const bytes = Buffer.from("Original private passport / receipt fixture");
  const store = new EncryptedFileStore(root, "booking-documents", secret), path = join(root, "booking-documents", key);
  try {
    await assert.rejects(store.assertAvailable(key), /ENOENT/);
    await store.put(key, bytes); await store.assertAvailable(key); assert.deepEqual(await store.get(key), bytes);
    const encoded = await readFile(path); assert.equal(encoded.length, bytes.length + PRIVATE_FILE_OVERHEAD); assert.equal(encoded.includes(bytes), false);
    await assert.rejects(store.put(key, Buffer.from("replacement")), /EEXIST/); assert.deepEqual(await store.get(key), bytes);
    await assert.rejects(new EncryptedFileStore(root, "booking-documents", randomBytes(32)).get(key));
    const otherKey = `${randomUUID()}.blob`; await copyFile(path, join(root, "booking-documents", otherKey)); await assert.rejects(store.get(otherKey));
    const otherStore = new EncryptedFileStore(root, "finance-receipts", secret); await otherStore.put(key, bytes);
    await copyFile(path, join(root, "finance-receipts", key)); await assert.rejects(otherStore.get(key));
    const corrupted = Buffer.from(encoded); corrupted[25] = corrupted[25]! ^ 1; await writeFile(path, corrupted); await assert.rejects(store.get(key));
    for (const invalid of ["../secret.blob", "/etc/passwd", "x.blob"]) { await assert.rejects(store.get(invalid)); await assert.rejects(store.put(invalid, bytes)); await assert.rejects(store.remove(invalid)); }
    await assert.rejects(store.put(`${randomUUID()}.blob`, Buffer.alloc(0)));
    await assert.rejects(store.put(`${randomUUID()}.blob`, Buffer.alloc(20 * 1024 * 1024 + 1)));
    if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.equal((await readdir(join(root, "booking-documents"))).some(name => name.endsWith(".pending")), false);
    await store.remove(key); await store.remove(key);
  } finally { if (dirname(root) === tmpdir()) await rm(root, { recursive: true }); }
});
test("private filesystem rejects unsafe roots, namespaces, keys and symlinked directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "fp-files-link-")), key = randomBytes(32);
  try {
    assert.throws(() => new EncryptedFileStore("relative", "booking-documents", key));
    assert.throws(() => new EncryptedFileStore(root, "../public", key));
    assert.throws(() => new EncryptedFileStore(root, "booking-documents", Buffer.alloc(31)));
    const path = join(root, "linked"); await symlink(root, path, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(new EncryptedFileStore(path, "booking-documents", key).put(`${randomUUID()}.blob`, Buffer.from("private")));
  } finally { if (dirname(root) === tmpdir()) await rm(root, { recursive: true }); }
});
