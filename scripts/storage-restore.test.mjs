import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { Readable } from "node:stream";
import { createStorageArchive, verifyStorageArchive } from "./storage-archive.mjs";

test("a real PostgreSQL dump survives encrypted backup and restores into an empty owned test database", { timeout: 60000 }, async () => {
  const source = `fp_test_backup_${randomUUID().replaceAll("-", "")}`, target = `${source}_restored`, owned = new Set();
  const root = await mkdtemp(join(tmpdir(), "fp-restore-test-"));
  function task(command, input) {
    const child = spawn("docker", ["compose", "-f", "compose.yaml", "exec", "-T", "postgres", "sh", "-ec", command], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let diagnostic = ""; child.stderr.on("data", b => { diagnostic = (diagnostic + b).slice(-2000); });
    const done = new Promise((ok, fail) => { child.on("error", fail); child.on("close", code => code === 0 ? ok() : fail(new Error(`PostgreSQL recovery test failed (${code}): ${diagnostic}`))); }); done.catch(() => {});
    child.stdin.on("error", () => {}); if (input) Readable.from(input).pipe(child.stdin); else child.stdin.end();
    return { done, async *stream() { yield* child.stdout; await done; } };
  }
  async function sql(database, statement) {
    assert.match(database, /^(?:postgres|fp_test_backup_[a-f0-9]{32}(?:_restored)?)$/);
    const command = `export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ${database} -At`;
    const run = task(command, [statement]); const chunks = []; for await (const b of run.stream()) chunks.push(b); return Buffer.concat(chunks).toString("utf8").trim();
  }
  try {
    await sql("postgres", `CREATE DATABASE ${source}`); owned.add(source);
    await sql(source, "CREATE TABLE recovery_fixture(id integer PRIMARY KEY, marker text NOT NULL); INSERT INTO recovery_fixture VALUES (1, 'upload-metadata-and-db-recovered');");
    const dump = task(`export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d ${source} -Fc`);
    const path = join(root, "recovery.fpbackup"), passphrase = randomBytes(32).toString("hex"), upload = randomBytes(100000);
    await createStorageArchive(path, passphrase, [dump.stream(), Readable.from([upload])]);
    await verifyStorageArchive(path, passphrase, join(root, "verified"));
    assert.deepEqual(await readFile(join(root, "verified/uploads.tar")), upload);
    await sql("postgres", `CREATE DATABASE ${target}`); owned.add(target);
    const restore = task(`export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d ${target}`, [await readFile(join(root, "verified/database.dump"))]);
    for await (const _ of restore.stream()) { /* drain */ }
    assert.equal(await sql(target, "SELECT marker FROM recovery_fixture WHERE id=1"), "upload-metadata-and-db-recovered");
  } finally {
    for (const name of owned) { assert.match(name, /^fp_test_backup_[a-f0-9]{32}(?:_restored)?$/); await sql("postgres", `DROP DATABASE ${name}`); }
    if (dirname(root) === tmpdir()) await rm(root, { recursive: true });
  }
});
