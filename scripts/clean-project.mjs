import { lstat, realpath, readdir, rm } from "node:fs/promises";
import { resolve, relative, isAbsolute, sep, join } from "node:path";
import { spawnSync } from "node:child_process";

const dryRun = process.argv.includes("--dry-run");
if (process.argv.slice(2).some((argument) => argument !== "--dry-run")) {
  throw new Error("Usage: pnpm run clean [--dry-run]. Custom cleanup paths are not accepted.");
}
const root = await realpath(resolve(import.meta.dirname, ".."));
const disposable = [
  ".turbo",
  "apps/web/.next/dev",
  "apps/web/.next/cache",
  "apps/web/.turbo",
  "apps/api/.turbo",
  "packages/database/.turbo",
  "packages/localization/.turbo",
  "apps/web/tsconfig.tsbuildinfo",
  "playwright-report",
  "test-results",
  ".local/refactor-finance.mjs",
];
const runtime = ".local/runtime/node-v24.21.0-win-x64";
if (await lstat(resolve(root, runtime)).then((item) => item.isDirectory() && !item.isSymbolicLink()).catch(() => false)) {
  disposable.push(`${runtime}.zip`);
}
const trackedResult = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
if (trackedResult.error || trackedResult.status !== 0) {
  throw new Error("Cannot verify tracked source files; cleanup was cancelled.");
}
const tracked = trackedResult.stdout.split("\0").filter(Boolean);
const targets = [];

async function measure(path) {
  const item = await lstat(path);
  if (item.isSymbolicLink()) throw new Error(`Refusing to traverse a linked cleanup path: ${path}`);
  if (!item.isDirectory()) return { bytes: item.size, files: 1 };
  const total = { bytes: 0, files: 0 };
  for (const name of await readdir(path)) {
    const size = await measure(join(path, name));
    total.bytes += size.bytes;
    total.files += size.files;
  }
  return total;
}

// Validate every target before removing any files. Only generated artifacts are allowed.
for (const name of disposable) {
  const path = resolve(root, name);
  const inside = relative(root, path);
  if (!inside || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(`Cleanup target is outside the project: ${path}`);
  }
  if (tracked.some((file) => file === name || file.startsWith(`${name}/`))) {
    throw new Error(`Cleanup target contains tracked source files: ${name}`);
  }
  for (let parent = root, index = 0, segments = inside.split(sep); index < segments.length; index++) {
    parent = join(parent, segments[index]);
    const item = await lstat(parent).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!item) break;
    if (item.isSymbolicLink()) throw new Error(`Refusing a linked cleanup path: ${parent}`);
  }
  const exists = await lstat(path).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!exists) continue;
  const resolved = await realpath(path);
  if (resolved.toLowerCase() !== path.toLowerCase()) throw new Error(`Unexpected cleanup target: ${resolved}`);
  targets.push({ name, path, ...await measure(path) });
}

let bytes = 0;
let files = 0;
for (const target of targets) {
  if (!dryRun) await rm(target.path, { recursive: true, force: true });
  bytes += target.bytes;
  files += target.files;
  console.log(`${dryRun ? "Would remove" : "Removed"} ${target.name}: ${(target.bytes / 1024 ** 3).toFixed(3)} GiB`);
}
console.log(JSON.stringify({ dryRun, bytes, files, gib: Number((bytes / 1024 ** 3).toFixed(3)) }));
console.log("Preserved source, dependencies, current production builds, Git history, credentials, databases, uploads, and backups.");
