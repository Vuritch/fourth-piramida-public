import { createHash } from "node:crypto";

/** Hash normalized, explicitly selected business fields; never arbitrary request JSON. */
export function financialRequestHash(requestId: string, fields: readonly unknown[]): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error("A valid financial operation requestId is required.");
  }
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}
