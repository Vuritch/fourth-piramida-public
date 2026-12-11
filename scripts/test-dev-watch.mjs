import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { apiWatchPaths, watchApiDevelopment } from "./api-dev.mjs";

test("watch scope contains API and shared runtime output only", () => {
  assert.equal(apiWatchPaths("fixture").length, 4);
  assert.ok(apiWatchPaths("fixture").every(value => !/node_modules|artifacts|\.next/.test(value)));
});
test("a handled client abort does not stop the Next.js Node process", () => {
  const instrumentation = new URL("../apps/web/instrumentation.node.ts", import.meta.url).href;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `
    await import(${JSON.stringify(instrumentation)});
    setImmediate(() => { throw Object.assign(new Error("aborted"), { code: "ECONNRESET" }); });
    setTimeout(() => console.log("still running"), 50);
  `], { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /still running/);
});
test("watcher ignores unrelated and unchanged writes but restarts for real API/shared changes", { timeout: 20000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-dev-watch-"));
  const paths = apiWatchPaths(directory);
  for (const entry of paths) fs.mkdirSync(entry, { recursive: true });
  const ignored = ["artifacts/probe.txt", "node_modules/dependency/index.mjs", "apps/web/.next-development/cache/probe.txt", "apps/web/components/probe.tsx"];
  for (const entry of ignored) { fs.mkdirSync(path.dirname(path.join(directory, entry)), { recursive: true }); fs.writeFileSync(path.join(directory, entry), "initial"); }
  const entry = path.join(paths[0], "probe.mjs"), generation = path.join(directory, "generation.txt");
  fs.writeFileSync(entry, `import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(generation)},process.pid+'\\n');setInterval(()=>{},1000);`);
  const watcher = watchApiDevelopment({ projectRoot: directory, args: [entry], cwd: directory, stdio: "ignore", debounceMs: 100 });
  const generations = () => fs.existsSync(generation) ? fs.readFileSync(generation, "utf8").trim().split("\n").filter(Boolean) : [];
  const wait = async count => { const end = Date.now() + 4500; while (generations().length < count && Date.now() < end) await delay(50); assert.equal(generations().length, count); };
  try {
    await wait(1);
    for (const file of ignored) fs.appendFileSync(path.join(directory, file), "changed");
    fs.writeFileSync(path.join(paths[0], "probe.test.ts"), "// test code does not change runtime\n");
    fs.writeFileSync(path.join(paths[1], "runtime.d.ts"), "// generated type declaration\n");
    const unchanged = fs.readFileSync(entry); fs.writeFileSync(entry, unchanged);
    await delay(600); assert.equal(generations().length, 1);
    fs.appendFileSync(entry, "\n// API source change\n"); await wait(2);
    fs.writeFileSync(path.join(paths[1], "runtime.js"), "// shared build change\n"); await wait(3);
    for (const file of ignored) fs.appendFileSync(path.join(directory, file), "changed again");
    fs.writeFileSync(path.join(paths[1], "runtime.js"), "// shared build change\n");
    fs.writeFileSync(path.join(paths[1], "runtime.d.ts"), "// updated types\n");
    await delay(600); assert.equal(generations().length, 3);
    // Removed runtime files also require one restart.
    fs.unlinkSync(path.join(paths[1], "runtime.js")); await wait(4);
  } finally {
    await watcher.close();
    if (path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-dev-watch-")) fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("watcher restarts a failed API after its dependency recovers without a runtime file change", { timeout: 10000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-dev-watch-"));
  const paths = apiWatchPaths(directory);
  for (const entry of paths) fs.mkdirSync(entry, { recursive: true });
  const entry = path.join(paths[0], "probe.mjs");
  const ready = path.join(directory, "dependency-ready");
  const failed = path.join(directory, "failed");
  const running = path.join(directory, "running");
  fs.writeFileSync(entry, `
    import fs from "node:fs";
    if (!fs.existsSync(${JSON.stringify(ready)})) {
      fs.writeFileSync(${JSON.stringify(failed)}, "failed");
      process.exit(1);
    }
    fs.writeFileSync(${JSON.stringify(running)}, "running");
    setInterval(() => {}, 1000);
  `);
  const watcher = watchApiDevelopment({ projectRoot: directory, args: [entry], cwd: directory, stdio: "ignore" });
  async function waitForFile(file) {
    const deadline = Date.now() + 5000;
    while (!fs.existsSync(file) && Date.now() < deadline) await delay(25);
    assert.ok(fs.existsSync(file), path.basename(file));
  }
  try {
    await waitForFile(failed);
    fs.writeFileSync(ready, "ready");
    await waitForFile(running);
  } finally {
    await watcher.close();
    if (path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-dev-watch-")) fs.rmSync(directory, { recursive: true, force: true });
  }
});
