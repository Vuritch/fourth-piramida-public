import { readdirSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkSourcePackage, resolveSourceImport } from "./source-package.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
checkSourcePackage(root);
const excluded = new Set(["node_modules", ".next", "dist", "generated", "test-results", "playwright-report"]);
const sourceFile = /\.(?:[cm]?[jt]sx?)$/;
function walk(relative) {
  return readdirSync(new URL(`../${relative}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
    const path = `${relative}/${entry.name}`;
    if (entry.isDirectory()) return excluded.has(entry.name) || entry.name.startsWith(".next-") || path.includes("public/uploads") ? [] : walk(path);
    return /\.(tsx?|mjs|css|sql|ya?ml|prisma)$/.test(entry.name) ? [path] : [];
  });
}
function git(args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(" ")} failed.`);
  return result.stdout;
}
const paths = ["apps", "packages", "scripts", "deploy", ".github"].flatMap(walk);
const ignored = spawnSync("git", ["check-ignore", "--no-index", "--stdin"], { cwd: root, input: paths.join("\n") + "\n", encoding: "utf8" });
if (ignored.error || ![0, 1].includes(ignored.status)) throw ignored.error ?? new Error(ignored.stderr);
if (ignored.stdout.trim()) throw new Error(`Genuine source files are ignored by Git:\n${ignored.stdout}`);
for (const path of ["apps/web/app/uploads/products/[filename]/route.ts", "apps/web/app/api/platform/catalog/guide-assignments/coverage/route.ts"]) {
  if (!existsSync(new URL(`../${path}`, import.meta.url))) throw new Error(`Required route is missing: ${path}`);
  if (process.argv.includes("--tracked")) {
    const tracked = spawnSync("git", ["ls-files", "--error-unmatch", path], { cwd: root, encoding: "utf8" });
    if (tracked.status !== 0) throw new Error(`Required route is not included in the Git snapshot: ${path}`);
  }
}
if (process.argv.includes("--tracked")) {
  const untracked = git(["ls-files", "--others", "--exclude-standard", "--", "apps", "packages", "scripts", "deploy", ".github"])
    .split(/\r?\n/).filter((path) => path && sourceFile.test(path));
  if (untracked.length > 0) throw new Error(`Source files are not included in the Git snapshot:\n${untracked.join("\n")}`);
  const tracked = new Set(git(["ls-files", "-z"]).split("\0").filter(Boolean));
  const missingImports = [];
  for (const file of tracked) {
    if (!sourceFile.test(file)) continue;
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const imports = [...source.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']|\bimport\s+["']([^"']+)["']/g)]
      .map((match) => match[1] ?? match[2]).filter(Boolean);
    for (const specifier of imports) {
      if (specifier.startsWith("node:") || specifier.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(specifier)
        || specifier.startsWith("@fourth-piramida/")) continue;
      const resolved = resolveSourceImport(root, file, specifier);
      if (resolved && !tracked.has(resolved)) missingImports.push(`${file} -> ${specifier} (${resolved})`);
    }
  }
  if (missingImports.length > 0) throw new Error(`Tracked source imports files absent from the Git snapshot:\n${missingImports.join("\n")}`);
}
console.log(`Source packaging verified: ${paths.length} source/configuration files, no silently ignored routes or excluded local imports${process.argv.includes("--tracked") ? ", no untracked source or untracked local imports" : ""}.`);
