import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const pinned = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim();
if (!/^\d+\.\d+\.\d+$/.test(pinned)) throw new Error("The project .nvmrc must contain a Node version.");
const bundled = path.join(root, ".local", "runtime", `node-v${pinned}-win-x64`, "node.exe");
const node = process.platform === "win32" && fs.existsSync(bundled) ? bundled : process.execPath;
const version = execFileSync(node, ["--version"], { encoding: "utf8", windowsHide: true }).trim();
if (version !== `v${pinned}`) throw new Error(`Use Node ${pinned} from .nvmrc before starting the project.`);

if (process.argv.includes("--check")) {
  console.log(JSON.stringify({ version, executable: node }));
} else {
  // Standalone package managers can otherwise inherit a different global node
  // for their child scripts even when the package manager itself is current.
  const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === "path") ?? "PATH";
  const environment = { ...process.env, [pathKey]: `${path.dirname(node)}${path.delimiter}${process.env[pathKey] ?? ""}` };
  const child = spawn(node, [path.join(root, "node_modules", "turbo", "bin", "turbo"), "run", "dev"],
    { cwd: root, env: environment, stdio: "inherit", windowsHide: true });
  child.once("error", error => { console.error(`Unable to start project development services: ${error.message}`); process.exitCode = 1; });
  child.once("exit", code => { process.exitCode = code ?? 1; });
  process.once("SIGINT", () => child.kill("SIGINT"));
  process.once("SIGTERM", () => child.kill("SIGTERM"));
}
