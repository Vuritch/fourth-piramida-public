export function getInternalApiUrl(): string {
  return process.env["API_INTERNAL_URL"]?.trim().replace(/\/+$/, "") || "http://localhost:4000";
}
