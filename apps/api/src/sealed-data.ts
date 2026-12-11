import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "./env.js";

function key(): Buffer {
  if (env.DATA_ENCRYPTION_KEY) {
    const value = Buffer.from(env.DATA_ENCRYPTION_KEY, "base64");
    if (value.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must encode exactly 32 random bytes in base64.");
    return value;
  }
  if (process.env["NODE_ENV"] === "production") throw new Error("Production requires DATA_ENCRYPTION_KEY for protected data.");
  return createHash("sha256").update(`development-protected-data:${env.BETTER_AUTH_SECRET}`).digest();
}
export function assertEncryptionConfigured(): void { key(); }
export function sealData(value: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64")}`;
}
export function openData(value: string, purpose: string): string {
  if (!value.startsWith("v1:")) throw new Error("Unknown protected-data format.");
  const bytes = Buffer.from(value.slice(3), "base64");
  if (bytes.length < 28) throw new Error("Invalid protected data.");
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
