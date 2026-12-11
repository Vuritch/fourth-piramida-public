import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";

export const requiredSourceFiles = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", ".nvmrc", ".env.example", ".dockerignore",
  "deploy/Dockerfile", "deploy/compose.production.yaml", "deploy/compose.shared-host.yaml", "deploy/Caddyfile", "deploy/.env.example", "deploy/api.env.example",
  "deploy/web.env.example", "deploy/worker.env.example", "deploy/migrate.env.example", "packages/database/prisma/schema.prisma", "apps/api/src/env.ts"];
const roots = new Set(["apps", "packages", "scripts", "deploy", "docs", "e2e", ".github"]);
const rootFiles = new Set(["README.md", "CONTRIBUTING.md", "SECURITY.md", "LICENSE", "AGENTS.md", "CLAUDE.md", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "turbo.json", "tsconfig.base.json", ".npmrc", ".nvmrc", ".dockerignore", ".gitignore", ".env.example", "compose.yaml"]);
const excluded = new Set(["node_modules", ".git", ".local", ".data", "artifacts", ".turbo", "dist", "generated", "test-results", "playwright-artifacts", "playwright-report", ".auth", ".sessions", "backups", "scratch"]);
export function resolveSourceImport(root, from, specifier) {
  const base = specifier.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier))
    : specifier.startsWith("@/") ? `apps/web/${specifier.slice(2)}` : null;
  if (!base) return null;
  const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"];
  const rewrites = base.endsWith(".js") ? [".ts", ".tsx", ".mts", ".cts"].map(extension => `${base.slice(0, -3)}${extension}`)
    : base.endsWith(".mjs") ? [`${base.slice(0, -4)}.mts`] : base.endsWith(".cjs") ? [`${base.slice(0, -4)}.cts`] : [];
  return [base, ...rewrites, ...extensions.map(extension => `${base}${extension}`), ...extensions.map(extension => path.posix.join(base, `index${extension}`))].find(candidate => {
    if (candidate.split("/").some(segment => ["node_modules", "generated", "dist", ".next"].includes(segment) || segment.startsWith(".next-"))) return false;
    const target = path.join(root, candidate);
    return fs.existsSync(target) && fs.statSync(target).isFile();
  }) ?? null;
}
export function includeInSourcePackage(relative) {
  const value = relative.replaceAll("\\", "/"), parts = value.split("/"), basename = parts.at(-1);
  if (!value || path.posix.isAbsolute(value) || parts.some(part => !part || part === "." || part === ".." || excluded.has(part) || part === ".next" || part.startsWith(".next-"))) return false;
  if (!roots.has(parts[0]) && !rootFiles.has(value) && !/^playwright[\w.-]*\.config\.[cm]?js$/.test(value)) return false;
  if (/^apps\/web\/public\/uploads(?:\/|$)|^docs\/performance-results(?:\/|$)/.test(value)) return false;
  const dotenvFile = basename === ".env" || basename.startsWith(".env.") || /\.env(?:$|\.)/.test(basename) || basename === ".envrc";
  if (dotenvFile && !basename.endsWith(".env.example") && basename !== ".env.example") return false;
  if (/\.(?:log|tsbuildinfo|zip|7z|tar|gz|dump|backup|fpbackup(?:\.partial)?|bak|pem|key|p12|pfx)$/i.test(basename) || basename === ".storage-backup.lock" || /(?:storage|auth|browser)[-_]state.*\.json$/i.test(basename)) return false;
  return true;
}
export function checkSourcePackage(root) {
  const missing = requiredSourceFiles.filter(file => !fs.existsSync(path.join(root, file)) || !fs.statSync(path.join(root, file)).isFile());
  if (missing.length) throw new Error(`Source package is missing required files: ${missing.join(", ")}`);
  const files = [];
  function walk(relative) {
    if (!includeInSourcePackage(relative)) return;
    const absolute = path.join(root, relative), info = fs.lstatSync(absolute);
    if (info.isSymbolicLink()) throw new Error(`Source package refuses symbolic link: ${relative}`);
    if (info.isDirectory()) for (const name of fs.readdirSync(absolute).sort()) walk(`${relative}/${name}`);
    else if (info.isFile()) files.push({ path: relative, size: info.size, mode: info.mode });
  }
  for (const name of fs.readdirSync(root).sort()) walk(name);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (files.length > 20000 || total > 256 * 1024 * 1024) throw new Error("Source archive exceeds its bounded file/size budget. Review the included files.");
  for (const required of requiredSourceFiles) if (!files.some(file => file.path === required)) throw new Error(`Required source was excluded: ${required}`);
  const included = new Set(files.map(file => file.path)), excludedImports = [];
  for (const file of files.filter(file => /\.[cm]?[jt]sx?$/.test(file.path))) {
    const source = fs.readFileSync(path.join(root, file.path), "utf8");
    for (const match of source.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']|\bimport\s+["']([^"']+)["']/g)) {
      const specifier = match[1] ?? match[2], resolved = resolveSourceImport(root, file.path, specifier);
      if (resolved && !included.has(resolved)) excludedImports.push(`${file.path} -> ${specifier} (${resolved})`);
    }
  }
  if (excludedImports.length) throw new Error(`Source archive excludes imported local modules:\n${excludedImports.join("\n")}`);
  return { files, total };
}

// A bounded standard ZIP archive using Node's native compression/CRC. No vendor
// runtime or application credentials are needed to create a review package.
export function sourceZip(entries) {
  const local = [], central = []; let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, "utf8"), original = entry.bytes, compressed = deflateRawSync(original);
    const data = compressed.length < original.length ? compressed : original, method = data === original ? 0 : 8;
    const crc = crc32(original), header = Buffer.alloc(30), directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(method, 8);
    header.writeUInt16LE(33, 12); header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(original.length, 22); header.writeUInt16LE(name.length, 26);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(0x314, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(method, 10);
    directory.writeUInt16LE(33, 14); directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(data.length, 20); directory.writeUInt32LE(original.length, 24); directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38); directory.writeUInt32LE(offset, 42);
    local.push(header, name, data); central.push(directory, name); offset += header.length + name.length + data.length;
  }
  const table = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(table.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, table, end]);
}
export function exportSourcePackage(root, output) {
  const checked = checkSourcePackage(root);
  const entries = checked.files.map(file => ({ ...file, bytes: fs.readFileSync(path.join(root, file.path)) }));
  if (entries.reduce((total, file) => total + file.bytes.length, 0) > 256 * 1024 * 1024) throw new Error("Source changed beyond the archive size budget.");
  const manifest = { format: 1, createdAt: new Date().toISOString(), files: entries.map(file => ({ path: file.path, size: file.bytes.length, sha256: createHash("sha256").update(file.bytes).digest("hex") })) };
  entries.push({ path: "SOURCE_PACKAGE_MANIFEST.json", bytes: Buffer.from(JSON.stringify(manifest, null, 2)), mode: 0o100644 });
  const archive = sourceZip(entries);
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, archive, { flag: "wx" });
  return { output, files: checked.files.length, bytes: archive.length, sha256: createHash("sha256").update(archive).digest("hex") };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  if (process.argv.includes("--check")) { const result = checkSourcePackage(root); console.log(JSON.stringify({ event: "source_package_check", files: result.files.length, bytes: result.total, requiredFiles: requiredSourceFiles.length })); }
  else {
    const index = process.argv.indexOf("--output"), output = index >= 0 ? process.argv[index + 1] : `output/fourth-piramida-source-${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
    if (!output || !output.endsWith(".zip")) throw new Error("Choose a new .zip output path.");
    console.log(JSON.stringify(exportSourcePackage(root, path.resolve(root, output))));
    console.log("The archive excludes runtime secrets and diagnostics by path. Review source/fixtures for hard-coded confidential values before external sharing.");
  }
}
