import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runExclusiveDatabaseJob } from "@fourth-piramida/database";
import { database } from "../database.js";
import { env } from "../env.js";
import { assertPartnerWorkspaceSeedAllowed, seedPartnerWorkspace } from "./partner-workspace-seed.js";

try {
  const emailIndex = process.argv.indexOf("--email");
  const email = emailIndex >= 0 ? process.argv[emailIndex + 1] : undefined;
  if (!email || !process.argv.includes("--apply")) throw new Error("Usage: db:seed:partner --email test1@gmail.com --apply (local demo data only).");
  assertPartnerWorkspaceSeedAllowed(env.DATABASE_URL, email);
  const result = await runExclusiveDatabaseJob(env.DATABASE_URL, 734099, () => seedPartnerWorkspace(email));
  if (!result.acquired) throw new Error("Another Partner workspace seed is running. Retry after it finishes.");
  const folder = resolve("../../docs/performance-results");
  await mkdir(folder, { recursive: true });
  const file = resolve(folder, `partner-seed-${email.split("@")[0]!.replace(/[^a-z0-9]/gi, "")}.json`);
  await writeFile(file, JSON.stringify(result.result, null, 2) + "\n");
  console.log(JSON.stringify({ event: "partner_workspace_seed", status: "completed", email, report: file }));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Partner workspace seed failed.");
  process.exitCode = 1;
} finally { await database.$disconnect(); }
