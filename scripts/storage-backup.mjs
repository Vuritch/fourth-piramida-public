import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { readFile, open, unlink, statfs, lstat } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createStorageArchive, storageArchiveStream, verifyStorageArchive } from "./storage-archive.mjs";

const [command, ...args] = process.argv.slice(2);
function option(name, required = true) { const i = args.indexOf(name); const value = i < 0 ? undefined : args[i + 1]; if (required && (!value || value.startsWith("--"))) throw new Error(`Provide ${name}.`); return value; }
const passphrase = (await readFile(option("--passphrase-file"), "utf8")).trim();
if (passphrase.length < 32) throw new Error("Use a backup passphrase of at least 32 characters.");
if (command === "verify" || command === "extract") {
  const result = await verifyStorageArchive(option("--input"), passphrase, command === "extract" ? option("--directory") : undefined);
  console.log(JSON.stringify({ event: "backup_verified", ...result }));
} else if (command === "backup") {
  const stdout = args.includes("--stdout");
  if (stdout && args.includes("--output")) throw new Error("Choose stdout or a local output file.");
  const directory = resolve(option("--deploy-dir", false) ?? "deploy"), output = stdout ? null : resolve(option("--output"));
  if (output) try { await lstat(output); throw new Error("Choose a new backup output filename."); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const base = ["compose", "--env-file", resolve(directory, ".env.production"), "-f", resolve(directory, "compose.production.yaml")];
  const children = new Set(); let interrupted = false, recovering = false;
  const interrupt = () => { interrupted = true; for (const child of children) child.kill(); };
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  function run(args) {
    if (interrupted && !recovering) throw new Error("Backup interrupted; restarting the application.");
    const child = spawn("docker", [...base, ...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    children.add(child); child.once("close", () => children.delete(child)); child.stderr.resume();
    const finished = new Promise((ok, fail) => { child.on("error", fail); child.on("close", code => code === 0 ? ok() : fail(new Error(`Backup Docker step failed (${code}). Check service logs.`))); });
    // Attach immediately so a producer failure cannot become an unhandled rejection.
    finished.catch(() => {});
    return { child, finished, async *stream() { try { yield* child.stdout; await finished; } finally { if (child.exitCode === null) child.kill(); } } };
  }
  async function capture(args) { const task = run(args), parts = []; for await (const chunk of task.stream()) parts.push(chunk); return Buffer.concat(parts).toString("utf8"); }
  const lockPath = resolve(directory, ".storage-backup.lock"), lock = await open(lockPath, "wx", 0o600);
  let stopped = false;
  try {
    const state = await capture(["ps", "--status", "running", "--services"]);
    for (const name of ["api", "worker", "web"]) if (!state.split(/\r?\n/).includes(name)) throw new Error("Start API, worker and web before backing up; the tool restores their running state.");
    const settings = JSON.parse(await capture(["exec", "-T", "api", "node", "-e", "console.log(JSON.stringify({driver:process.env.DOCUMENT_STORAGE_DRIVER,privateDir:process.env.DOCUMENT_PRIVATE_DIR,photoDir:process.env.PRODUCT_IMAGE_DIRECTORY}))"]));
    if (settings.driver !== "filesystem" || settings.privateDir !== "/app-data/private-documents" || settings.photoDir !== "/app-data/product-images") throw new Error("This backup tool requires the supplied filesystem volume paths. S3/custom paths require their own reviewed export.");
    const sizes = await capture(["exec", "-T", "api", "du", "-sb", "/app-data/product-images", "/app-data/private-documents", "/app-data/legacy-product-images"]);
    const databaseSize = await capture(["exec", "-T", "postgres", "sh", "-ec", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT pg_database_size(current_database())"']);
    const estimated = sizes.trim().split(/\r?\n/).reduce((sum, line) => sum + Number(line.split(/\s/)[0]), Number(databaseSize.trim()));
    const disk = output ? await statfs(dirname(output), { bigint: true }) : null;
    if (!Number.isFinite(estimated) || disk && Number(disk.bavail * disk.bsize) < estimated * 1.1 + 10 * 1024 ** 3) throw new Error("Backup destination needs estimated backup size plus 10 GiB free headroom. Use an existing external destination or copy off-server and remove verified old backups.");
    // Stop writers and cleanup together. PostgreSQL remains online for pg_dump.
    // No consistency claim relies on timing between a DB snapshot and live deletes.
    stopped = true; await capture(["stop", "-t", "130", "web", "worker", "api"]);
    const database = run(["exec", "-T", "postgres", "sh", "-ec", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc']);
    let uploads;
    try {
      const entries = [database.stream(), (async function* () {
        uploads = run(["run", "--rm", "--no-deps", "-T", "--entrypoint", "tar", "api", "-C", "/app-data", "-cf", "-", "product-images", "private-documents", "legacy-product-images"]);
        yield* uploads.stream();
      })()];
      const metadata = { backend: "filesystem", consistent: "writers-stopped", appImage: (await capture(["images", "-q", "api"])).trim() };
      if (stdout) await pipeline(Readable.from(storageArchiveStream(passphrase, entries, metadata)), process.stdout);
      else await createStorageArchive(output, passphrase, entries, metadata);
    } finally { if (database.child.exitCode === null) database.child.kill(); if (uploads?.child.exitCode === null) uploads.child.kill(); }
    if (output) {
      // createStorageArchive authenticates before publishing the local file.
      console.log(JSON.stringify({ event: "backup_created_and_verified", path: output }));
    } else console.error(JSON.stringify({ event: "backup_stream_completed", verification: "receiver-required" }));
  } finally {
    try { recovering = true; if (stopped) await capture(["start", "api", "worker", "web"]); }
    finally { process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt); await lock.close(); await unlink(lockPath); }
  }
} else throw new Error("Use backup, verify or extract. See docs/storage-deployment.md.");
