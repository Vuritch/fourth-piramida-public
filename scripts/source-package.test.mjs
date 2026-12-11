import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { inflateRawSync, crc32 } from "node:zlib";
import { checkSourcePackage, exportSourcePackage, includeInSourcePackage, requiredSourceFiles } from "./source-package.mjs";

test("archive policy includes deploy templates/routes and excludes diagnostics, secrets and generated data", () => {
  for (const file of [...requiredSourceFiles, "apps/api/src/env.test.ts", "apps/web/lib/env.ts", "apps/web/app/uploads/products/[filename]/route.ts", "apps/web/app/api/platform/catalog/guide-assignments/coverage/route.ts"]) assert.equal(includeInSourcePackage(file), true, file);
  for (const file of ["artifacts/private.json", ".env", "deploy/.env.api", "deploy/api.env", "deploy/api.env.local", "apps/api/.envrc", "apps/web/.env.local", "apps/web/.next-development/cache/x", "packages/database/src/generated/prisma/client.ts", "node_modules/x", "apps/web/public/uploads/guest.pdf", "backup.dump", "e2e/.auth/user.json", "e2e/storage-state.json", "../escape", "/absolute", "docs/performance-results/private.json"]) assert.equal(includeInSourcePackage(file), false, file);
});
test("source preflight identifies missing required deploy files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fp-package-check-"));
  try {
    assert.throws(() => checkSourcePackage(root), /deploy\/Caddyfile/);
    for (const file of requiredSourceFiles) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), "fixture"); }
    assert.equal(checkSourcePackage(root).files.length, requiredSourceFiles.length);
  } finally { if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("fp-package-check-")) fs.rmSync(root, { recursive: true }); }
});

test("source exports refuse to omit a locally imported module", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fp-package-import-"));
  try {
    for (const file of requiredSourceFiles) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), "fixture"); }
    fs.writeFileSync(path.join(root, "apps/api/src/entry.ts"), 'import { value } from "./private.env";');
    fs.writeFileSync(path.join(root, "apps/api/src/private.env"), "PRIVATE_FIXTURE");
    assert.throws(() => checkSourcePackage(root), /Source archive excludes imported local modules/);
    fs.writeFileSync(path.join(root, "apps/api/src/entry.ts"), 'import { env } from "./env.js";');
    assert.ok(checkSourcePackage(root).files.some(file => file.path === "apps/api/src/env.ts"));
  } finally { if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("fp-package-import-")) fs.rmSync(root, { recursive: true }); }
});
test("created ZIP has valid standard file headers, compression, CRC, complete manifest and no private files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fp-package-zip-"));
  try {
    for (const file of [...requiredSourceFiles, "apps/api/src/hello.ts", "artifacts/private.json", ".env"]) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), file === ".env" ? "PRIVATE_FIXTURE_SECRET" : `fixture ${file}\n`.repeat(10)); }
    const output = path.join(root, "output", "review.zip"), result = exportSourcePackage(root, output), archive = fs.readFileSync(output), files = new Map();
    assert.equal(result.files, requiredSourceFiles.length + 1); assert.equal(result.sha256.length, 64);
    let offset = 0;
    while (archive.readUInt32LE(offset) === 0x04034b50) {
      const method = archive.readUInt16LE(offset + 8), size = archive.readUInt32LE(offset + 18), nameLength = archive.readUInt16LE(offset + 26), extra = archive.readUInt16LE(offset + 28);
      const name = archive.subarray(offset + 30, offset + 30 + nameLength).toString(), start = offset + 30 + nameLength + extra;
      const bytes = method === 8 ? inflateRawSync(archive.subarray(start, start + size)) : archive.subarray(start, start + size);
      assert.equal(crc32(bytes), archive.readUInt32LE(offset + 14)); assert.equal(bytes.length, archive.readUInt32LE(offset + 22)); files.set(name, bytes); offset = start + size;
    }
    assert.equal(archive.readUInt32LE(offset), 0x02014b50); assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
    assert.equal(files.has("artifacts/private.json"), false); assert.equal(files.has(".env"), false);
    const manifest = JSON.parse(files.get("SOURCE_PACKAGE_MANIFEST.json").toString()); assert.equal(manifest.files.length, result.files);
    assert.throws(() => exportSourcePackage(root, output), /EEXIST/);
  } finally { if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("fp-package-zip-")) fs.rmSync(root, { recursive: true }); }
});
