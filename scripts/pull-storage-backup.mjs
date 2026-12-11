import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { receiveStorageArchive } from "./storage-receive.mjs";

const args = process.argv.slice(2);
function option(name, fallback) { const index = args.indexOf(name); const value = index < 0 ? fallback : args[index + 1]; if (!value || value.startsWith("--") || /[\r\n\0]/.test(value)) throw new Error(`Provide ${name}.`); return value; }
const host = option("--host"), port = option("--port", "22"), repo = option("--remote-repo"), remoteKey = option("--remote-passphrase-file");
if (!/^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9][A-Za-z0-9.:-]*$/.test(host) || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !repo.startsWith("/") || !remoteKey.startsWith("/")) throw new Error("Use a valid SSH destination/port and absolute remote Linux paths.");
const passphrase = (await readFile(option("--passphrase-file"), "utf8")).trim();
if (passphrase.length < 32) throw new Error("Use a backup passphrase of at least 32 characters.");
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const command = ["node", repo + "/scripts/storage-backup.mjs", "backup", "--stdout", "--deploy-dir", repo + "/deploy", "--passphrase-file", remoteKey].map(quote).join(" ");
// Credentials stay in existing SSH configuration/agent. Host keys must already
// be verified; this command never accepts an unknown key automatically.
const child = spawn("ssh", ["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-p", port, host, command], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const finished = new Promise((resolve, reject) => { child.once("error", reject); child.once("close", code => code === 0 ? resolve() : reject(new Error(`Remote backup failed (${code}); check remote service status.`))); });
finished.catch(() => {});
const interrupt = () => child.kill(); process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
try {
  const manifest = await receiveStorageArchive(option("--output"), passphrase, child.stdout, finished);
  console.log(JSON.stringify({ event: "off_server_backup_verified", manifest }));
} finally { process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt); if (child.exitCode === null) child.kill(); }
