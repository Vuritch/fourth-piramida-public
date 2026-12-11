export type AccessProblem = "ACCOUNT_SUSPENDED" | "ACCESS_EXPIRED" | "ACCESS_CHANGED";
export function showAccessProblem(reason: AccessProblem) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("access:blocked", { detail: { reason } }));
}
export function accessProblemCode(code: unknown): AccessProblem | null {
  return code === "ACCOUNT_SUSPENDED" || code === "ACCESS_EXPIRED" ? code : null;
}
