import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

const packageDirectory = dirname(fileURLToPath(import.meta.url));
const projectEnvironment: Record<string, string> = {};

loadEnv({
  path: resolve(packageDirectory, "../../.env"),
  processEnv: projectEnvironment,
});

const databaseUrl =
  process.env["DATABASE_URL"] ?? projectEnvironment["DATABASE_URL"];

if (!databaseUrl) {
  throw new Error(
    "DATABASE_URL is required. Copy the repository .env.example to .env.",
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
});
