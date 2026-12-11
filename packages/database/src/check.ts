import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PrismaPg } from "@prisma/adapter-pg";
import { config as loadEnv } from "dotenv";

import { PrismaClient } from "./generated/prisma/client.ts";

const sourceDirectory = dirname(fileURLToPath(import.meta.url));
const projectEnvironment: Record<string, string> = {};

loadEnv({
  path: resolve(sourceDirectory, "../../../.env"),
  processEnv: projectEnvironment,
});

const connectionString =
  process.env["DATABASE_URL"] ?? projectEnvironment["DATABASE_URL"];

if (!connectionString) {
  throw new Error("DATABASE_URL is required.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

type DatabaseInfo = {
  database: string;
  version: string;
};

try {
  const rows = await prisma.$queryRawUnsafe<DatabaseInfo[]>(
    "SELECT current_database() AS database, version() AS version",
  );

  const databaseInfo = rows[0];

  if (!databaseInfo) {
    throw new Error("PostgreSQL connection succeeded but returned no metadata.");
  }

  console.log(`Database: ${databaseInfo.database}`);
  console.log(`Server:   ${databaseInfo.version}`);
  console.log("Prisma PostgreSQL connection: OK");
} finally {
  await prisma.$disconnect();
}
