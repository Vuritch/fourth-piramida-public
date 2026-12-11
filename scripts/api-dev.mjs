import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createHash } from "node:crypto";

const root = fileURLToPath(new URL("../", import.meta.url));
export function apiWatchPaths(projectRoot = root) {
  return [
    path.join(projectRoot, "apps/api/src"),
    ...["access", "database", "localization"].map(name => path.join(projectRoot, "packages", name, "dist")),
  ];
}

const runtimeFile = filename => !/\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$|\.map$/i.test(filename);
// Windows can emit change events for dependency/build activity even when file
// contents are identical. Restart only when these runtime inputs really change.
function fingerprint(paths) {
  const hash = createHash("sha256");
  function visit(filename) {
    const info = fs.statSync(filename);
    if (info.isDirectory()) for (const name of fs.readdirSync(filename).sort()) visit(path.join(filename, name));
    else if (info.isFile() && runtimeFile(filename)) { hash.update(filename); hash.update("\0"); hash.update(fs.readFileSync(filename)); hash.update("\0"); }
  }
  for (const directory of paths) visit(directory);
  return hash.digest("hex");
}

export function watchApiDevelopment({ projectRoot = root, args = ["--import", "tsx", "src/server.ts"], cwd = path.join(projectRoot, "apps/api"), stdio = "inherit", debounceMs = 500 } = {}) {
  const paths = apiWatchPaths(projectRoot), watchers = [];
  let previous = fingerprint(paths), child, timer, closed = false, busy = false, queued = false;
  let retryTimer, retryDelay = 1000;
  function start() {
    const startedAt = Date.now();
    const running = spawn(process.execPath, args, { cwd, stdio, windowsHide: true });
    child = running;
    function retry(reason) {
      if (closed || child !== running) return;
      child = undefined;
      if (Date.now() - startedAt >= 30000) retryDelay = 1000;
      console.warn(`[api-dev] API server stopped (${reason}). Retrying in ${retryDelay / 1000}s.`);
      retryTimer = setTimeout(start, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 10000);
    }
    running.once("error", error => retry(error.message));
    running.once("exit", (code, signal) => retry(signal ?? `exit code ${code}`));
  }
  async function stop() {
    const running = child; child = undefined;
    if (!running?.pid || running.exitCode !== null || running.signalCode !== null) return;
    await new Promise(resolve => {
      const deadline = setTimeout(() => running.kill("SIGKILL"), 30000);
      running.once("exit", () => { clearTimeout(deadline); resolve(); });
      running.kill("SIGTERM");
    });
  }
  function schedule() { if (!closed) { clearTimeout(timer); timer = setTimeout(() => { void check(); }, debounceMs); } }
  async function check() {
    if (closed) return;
    if (busy) { queued = true; return; }
    busy = true;
    try {
      const next = fingerprint(paths);
      if (next !== previous) {
        previous = next;
        console.log("API runtime files changed. Restarting development server...");
        clearTimeout(retryTimer);
        retryDelay = 1000;
        await stop(); if (!closed) start();
      }
    } catch (error) {
      // A compiler can briefly replace an output directory. Keep the current
      // server alive and retry once the batch of filesystem writes has settled.
      if (["ENOENT", "EBUSY", "EPERM"].includes(error.code)) schedule();
      else console.error(`Unable to inspect API development files: ${error.message}`);
    } finally { busy = false; if (queued) { queued = false; schedule(); } }
  }
  try {
    for (const directory of paths) watchers.push(fs.watch(directory, { recursive: true }, (_event, filename) => { if (!filename || runtimeFile(String(filename))) schedule(); }));
    start();
  } catch (error) { watchers.forEach(watcher => watcher.close()); throw error; }
  return { async close() { closed = true; clearTimeout(timer); clearTimeout(retryTimer); watchers.forEach(watcher => watcher.close()); await stop(); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) console.log(JSON.stringify({ paths: apiWatchPaths(), changeDetection: "runtime-content" }));
  else {
    const watcher = watchApiDevelopment();
    process.once("SIGINT", () => { void watcher.close(); });
    process.once("SIGTERM", () => { void watcher.close(); });
  }
}
