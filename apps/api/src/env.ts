import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadEnv } from "dotenv";
import { parseEnvironment } from "./environment-config.js";

const sourceDirectory = dirname(fileURLToPath(import.meta.url));
const projectEnvironment: Record<string, string> = {};

loadEnv({
  path: resolve(sourceDirectory, "../../../.env"),
  processEnv: projectEnvironment,
});

export const env = parseEnvironment({ ...projectEnvironment, ...process.env });
// Legacy security checks and libraries also inspect NODE_ENV directly.
process.env["NODE_ENV"] ??= env.NODE_ENV;
