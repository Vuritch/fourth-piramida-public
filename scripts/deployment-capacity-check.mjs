import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { statfs } from "node:fs/promises";
import { resolve } from "node:path";
const exec = promisify(execFile), args = process.argv.slice(2);
const at = args.indexOf("--deploy-dir"), directory = resolve(at < 0 ? "deploy" : args[at + 1]);
async function docker(args) { return (await exec("docker", args, { windowsHide: true, maxBuffer: 8 * 1024 ** 2 })).stdout.trim(); }
try {
  // Compose's rendered config contains secrets. Parse privately; print only a
  // deliberate capacity allowlist, never the raw result or error stderr.
  const compose = ["compose", "--env-file", resolve(directory, ".env.production"), "-f", resolve(directory, "compose.production.yaml")];
  if (args.includes("--shared-host")) compose.push("-f", resolve(directory, "compose.shared-host.yaml"));
  const [config, info, context] = await Promise.all([
    docker([...compose, "config", "--format", "json"]).then(JSON.parse), docker(["info", "--format", "{{json .}}"]).then(JSON.parse),
    docker(["context", "inspect"]).then(JSON.parse),
  ]);
  const services = Object.entries(config.services).filter(([name]) => name !== "migrate").map(([name, service]) => ({
    name, memoryLimitBytes: Number(service.mem_limit ?? 0), cpuLimit: Number(service.cpus ?? 0),
    logDriver: service.logging?.driver ?? null, logMaxSize: service.logging?.options?.["max-size"] ?? null, logMaxFiles: service.logging?.options?.["max-file"] ?? null,
  }));
  const totalLimits = services.reduce((sum, row) => sum + row.memoryLimitBytes, 0), warnings = [];
  if (totalLimits + 1024 ** 3 > Number(info.MemTotal)) warnings.push("Service ceilings plus 1 GiB operating-system headroom exceed host RAM. Measure actual peaks before launch.");
  if (services.some(row => !row.memoryLimitBytes)) warnings.push("Some services have no explicit memory ceiling.");
  if (services.some(row => row.logDriver !== "json-file" || !row.logMaxSize || !row.logMaxFiles)) warnings.push("Some service logs lack the expected rotation bounds.");
  const endpoint = context[0]?.Endpoints?.docker?.Host;
  let disk = null;
  if (process.platform === "linux" && endpoint?.startsWith("unix://") && info.DockerRootDir) {
    const fs = await statfs(info.DockerRootDir, { bigint: true });
    disk = { freeBytes: String(fs.bavail * fs.bsize), totalBytes: String(fs.blocks * fs.bsize) };
    if (fs.bavail * fs.bsize < 10n * 1024n ** 3n) warnings.push("Docker filesystem is below the 10 GiB free-space guard.");
  }
  const stats = await docker([...compose, "stats", "--no-stream", "--format", "json"]).catch(() => "");
  // Docker stats has no env values; expose only resource counters.
  const usage = stats.split(/\r?\n/).filter(Boolean).map(line => { const value = JSON.parse(line); return { service: value.Service ?? value.Name, cpu: value.CPUPerc, memory: value.MemUsage, memoryPercent: value.MemPerc, pids: value.PIDs }; });
  console.log(JSON.stringify({ event: "deployment_capacity_snapshot", host: { cpus: info.NCPU, memoryBytes: info.MemTotal }, services,
    totalMemoryCeilingsBytes: totalLimits, disk, usage, warnings,
    qualification: "Read-only snapshot. Rehearse concurrent uploads, search, chat, PDF and restore on this host before claiming capacity." }, null, 2));
  if (warnings.length) process.exitCode = 1;
} catch { console.error("Capacity check could not read the production Docker configuration/daemon. Check deployment files and Docker access locally; no secrets were printed."); process.exitCode = 1; }
