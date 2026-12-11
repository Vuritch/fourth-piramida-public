import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("a missing explicitly requested file fails before any unit or integration tests run", () => {
  const runner = fileURLToPath(new URL("../../../scripts/test-api.mjs", import.meta.url));
  for (const mode of ["--unit", "--integration"]) {
    const result = spawnSync(process.execPath, [runner, mode, "src/modules/catalog/product-availability.test.ts", "src/DOES_NOT_EXIST.integration.test.ts"], {
      encoding: "utf8", env: { ...process.env, TEST_DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test?schema=fp_test_selection" }, timeout: 15000 });
    assert.notEqual(result.status, 0); assert.match(result.stderr, /Requested test file was not found/);
    assert.doesNotMatch(result.stdout, /test-selection|Cairo spring/);
  }
});
