// A separate Node test reporter provides structured outcomes without trusting console output.
export default async function* reportApiTests(events) {
  const report = { version: 1, failures: [], summary: null };
  const activeStack = new Map();
  for await (const { type, data } of events) {
    if (type === "test:start") {
      const stackKey = `${data.file ?? ""}:${data.nesting}`;
      activeStack.set(stackKey, data.testId);
    }
    if (type === "test:fail") {
      const error = data.details.error;
      const cause = error.cause;
      const normalizedFile = data.file?.replaceAll("\\", "/");
      const frame = typeof cause?.stack === "string" && normalizedFile
        ? cause.stack.replaceAll("\\", "/").split("\n").find(line => line.includes(`${normalizedFile}:`))
        : null;
      const location = frame?.match(/:(\d+):(\d+)\)?$/);
      const parentStackKey = `${data.file ?? ""}:${(data.nesting ?? 0) - 1}`;
      const inferredParentId = (data.nesting ?? 0) > 0 ? (activeStack.get(parentStackKey) ?? null) : 0;
      report.failures.push({
        file: data.file, name: data.name, testId: data.testId, parentId: data.parentId ?? inferredParentId,
        failureType: error.failureType,
        assertion: cause && typeof cause === "object" ? {
          code: cause.code, operator: cause.operator, actual: cause.actual, expected: cause.expected,
          line: location ? Number(location[1]) : null,
          column: location ? Number(location[2]) : null,
        } : null,
      });
    }
    // Only the final aggregate summary certifies that the entire child runner finished.
    if (type === "test:summary" && data.file === undefined) report.summary = data;
  }
  yield JSON.stringify(report, (_key, value) => typeof value === "bigint" ? value.toString() : value) + "\n";
}
