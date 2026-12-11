import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createStorageArchive, verifyStorageArchive } from "./storage-archive.mjs";
import { storageArchiveStream } from "./storage-archive.mjs";
import { receiveStorageArchive } from "./storage-receive.mjs";
import { Readable } from "node:stream";
test("off-server streams publish only verified complete backups and preserve existing recovery points", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-backup-stream-test-")), password = randomBytes(32).toString("hex");
  const db = randomBytes(1300000), uploads = randomBytes(2100000), target = join(dir, "received.fpbackup");
  const stream = () => Readable.from(storageArchiveStream(password, [Readable.from([db]), Readable.from([uploads])], { destination: "owned-computer" }));
  try {
    await receiveStorageArchive(target, password, stream());
    await verifyStorageArchive(target, password, join(dir, "restored"));
    assert.deepEqual(await readFile(join(dir, "restored/database.dump")), db);
    assert.deepEqual(await readFile(join(dir, "restored/uploads.tar")), uploads);
    await assert.rejects(receiveStorageArchive(target, password, stream()), /EEXIST/);
    await assert.rejects(receiveStorageArchive(join(dir, "bad"), password, Readable.from([Buffer.from("truncated")])));
    await assert.rejects(receiveStorageArchive(join(dir, "producer-failed"), password, stream(), Promise.reject(new Error("SSH failure"))), /SSH failure/);
    assert.ok((await readdir(dir)).every(name => !name.endsWith(".partial") && name !== "bad" && name !== "producer-failed"));
    await verifyStorageArchive(target, password);
  } finally { if (dirname(dir) === tmpdir()) await rm(dir, { recursive: true }); }
});
test("encrypted backups restore bytes, verify checksums and reject tampering/wrong keys without restoring", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-backup-test-")), path = join(dir, "test.fpbackup"), password = randomBytes(32).toString("hex");
  const db = randomBytes(1500000), uploads = randomBytes(3000000);
  async function* chunks(bytes) { for (let i = 0; i < bytes.length; i += 43333) yield bytes.subarray(i, i + 43333); }
  try {
    const manifest = await createStorageArchive(path, password, [chunks(db), chunks(uploads)]);
    assert.equal(manifest.entries[0].size, db.length);
    assert.deepEqual(await verifyStorageArchive(path, password), manifest);
    await verifyStorageArchive(path, password, join(dir, "restored"));
    assert.deepEqual(await readFile(join(dir, "restored/database.dump")), db);
    assert.deepEqual(await readFile(join(dir, "restored/uploads.tar")), uploads);
    await assert.rejects(verifyStorageArchive(path, "wrong-password".repeat(4), join(dir, "wrong")));
    assert.deepEqual(await readdir(join(dir, "wrong")), []);
    await assert.rejects(verifyStorageArchive(path, password, join(dir, "restored")), /empty/);
    assert.deepEqual(await readFile(join(dir, "restored/database.dump")), db);
    const corrupt = await readFile(path); corrupt[1000] ^= 1; await writeFile(join(dir, "corrupt"), corrupt);
    await assert.rejects(verifyStorageArchive(join(dir, "corrupt"), password, join(dir, "tampered")));
    assert.deepEqual(await readdir(join(dir, "tampered")), []);
    await writeFile(join(dir, "truncated"), corrupt.subarray(0, -20));
    await assert.rejects(verifyStorageArchive(join(dir, "truncated"), password, join(dir, "incomplete")));
    assert.deepEqual(await readdir(join(dir, "incomplete")), []);
    async function* failure() { yield Buffer.from("partial"); throw new Error("producer failed"); }
    await assert.rejects(createStorageArchive(join(dir, "failed"), password, [chunks(db), failure()]), /producer failed/);
    assert.equal((await readdir(dir)).some(name => name.endsWith(".partial") || name === "failed"), false);
    await assert.rejects(createStorageArchive(path, password, [chunks(db), chunks(uploads)]), /EEXIST/);
    assert.deepEqual(await verifyStorageArchive(path, password), manifest);
  } finally { if (dirname(dir) === tmpdir()) await rm(dir, { recursive: true }); }
});
