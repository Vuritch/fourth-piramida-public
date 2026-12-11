import { setTimeout as delay } from "node:timers/promises";

const api = new URL(process.env.API_INTERNAL_URL?.trim() || "http://localhost:4000");
if (!["http:", "https:"].includes(api.protocol) || api.username || api.password) {
  throw new Error("API_INTERNAL_URL must be an HTTP(S) URL without credentials.");
}
const readiness = new URL("/ready", api);
const deadline = Date.now() + 60_000;
console.log(`Waiting for the API at ${api.origin} before starting the website...`);

while (Date.now() < deadline) {
  try {
    const response = await fetch(readiness, { signal: AbortSignal.timeout(2000), redirect: "error" });
    if (response.ok && (await response.json()).status === "ready") {
      console.log("API is ready. Starting the website.");
      process.exit(0);
    }
  } catch {
    // The API may still be generating database types or loading its modules.
  }
  await delay(500);
}

console.error(`The API at ${api.origin} did not become ready within 60 seconds. Check the API startup logs and Docker database.`);
process.exitCode = 1;
