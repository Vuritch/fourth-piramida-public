// Node.js runtime instrumentation
// Intercept client-abort errors (ECONNRESET / aborted) so they don't trigger uncaughtException reload loops

const globalAny = globalThis as Record<string, unknown>;

if (!globalAny["__fp_abort_guard_installed"]) {
  globalAny["__fp_abort_guard_installed"] = true;

  const isAbortError = (error: any): boolean => {
    const code = error?.code || error?.cause?.code;
    const message = error?.message || error?.cause?.message || "";
    return (
      code === "ECONNRESET" ||
      code === "EPIPE" ||
      code === "ERR_STREAM_PREMATURE_CLOSE" ||
      code === "UND_ERR_SOCKET" ||
      message === "aborted" ||
      error?.name === "AbortError"
    );
  };

  // Intercept process.emit so client abort errors do not bubble to Next.js dev server's uncaughtException handler
  const originalEmit = process.emit;
  // @ts-expect-error override process.emit
  process.emit = function (name: string, ...args: any[]) {
    if (name === "uncaughtException") {
      const error = args[0];
      if (isAbortError(error)) {
        // Node treats false as an unhandled exception and exits.
        return true;
      }
    }
    return originalEmit.apply(this, [name, ...args] as any);
  };

  process.on("uncaughtException", (error: any) => {
    if (isAbortError(error)) {
      return;
    }
    console.error("[Uncaught Exception]", error);
  });
}
