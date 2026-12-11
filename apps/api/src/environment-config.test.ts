import assert from "node:assert/strict";
import test from "node:test";
import { parseEnvironment } from "./environment-config.js";

const development = { DATABASE_URL: "postgresql://fixture:fixture@localhost:5432/fixture?schema=fp_test_config",
  BETTER_AUTH_SECRET: "a".repeat(40), BETTER_AUTH_URL: "http://localhost:4000", WEB_ORIGIN: "http://localhost:3000" };
const production = { ...development, NODE_ENV: "production", BETTER_AUTH_URL: "https://app.example.invalid",
  WEB_ORIGIN: "https://app.example.invalid", SMTP_HOST: "smtp.example.invalid", SMTP_FROM: "fixture@example.invalid",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), DOCUMENT_S3_BUCKET: "private-fixture",
  DOCUMENT_STORAGE_DRIVER: "s3", DOCUMENT_S3_REGION: "eu-central-1" };

test("storage cleanup has bounded configurable work and rejects unbounded/zero budgets", () => {
  const defaults = parseEnvironment(development);
  assert.equal(defaults.STORAGE_CLEANUP_BATCH_SIZE, 100); assert.equal(defaults.STORAGE_CLEANUP_MAX_BATCHES, 10); assert.equal(defaults.STORAGE_CLEANUP_BUDGET_MS, 15000);
  for (const [name, value] of [["STORAGE_CLEANUP_BATCH_SIZE", "1001"], ["STORAGE_CLEANUP_MAX_BATCHES", "0"], ["STORAGE_CLEANUP_BUDGET_MS", "60001"]]) {
    assert.throws(() => parseEnvironment({ ...development, [name!]: value }), new RegExp(name!));
  }
});

test("file-loaded process settings reach the parsed configuration", () => {
  const config = parseEnvironment({ ...development, PORT: "4100", HOST: "127.0.0.1", DATABASE_POOL_MAX: "7", API_RUN_JOBS: "false" });
  assert.equal(config.PORT, 4100); assert.equal(config.HOST, "127.0.0.1");
  assert.equal(config.DATABASE_POOL_MAX, 7); assert.equal(config.API_RUN_JOBS, "false");
});
test("production encrypted filesystem requires its own key and persistent absolute path", () => {
  const source = { ...production, DOCUMENT_S3_BUCKET: "", DOCUMENT_S3_REGION: "", DOCUMENT_STORAGE_DRIVER: "filesystem", DOCUMENT_PRIVATE_DIR: "/app-data/private-documents", DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") };
  const config = parseEnvironment(source);
  assert.equal(config.DOCUMENT_STORAGE_DRIVER, "filesystem"); assert.equal(config.STORAGE_MAX_BYTES, 50 * 1024 ** 3);
  assert.equal(config.ABANDONED_DRAFT_RETENTION_DAYS, 0);
  assert.throws(() => parseEnvironment({ ...source, DOCUMENT_ENCRYPTION_KEY: "" }), /DOCUMENT_ENCRYPTION_KEY/);
  assert.throws(() => parseEnvironment({ ...source, DOCUMENT_PRIVATE_DIR: "relative" }), /DOCUMENT_PRIVATE_DIR/);
  assert.throws(() => parseEnvironment({ ...source, DOCUMENT_STORAGE_DRIVER: "development" }), /production/);
  assert.throws(() => parseEnvironment({ ...source, STORAGE_MAX_BYTES: "-1" }), /STORAGE_MAX_BYTES/);
});
test("production fails closed for insecure or incomplete configuration", () => {
  assert.equal(parseEnvironment(production).REQUIRE_PLATFORM_MFA, "true");
  assert.equal(parseEnvironment(production).SMTP_REQUIRE_TLS, "true");
  for (const field of ["DOCUMENT_S3_BUCKET", "DATA_ENCRYPTION_KEY", "SMTP_FROM"]) {
    assert.throws(() => parseEnvironment({ ...production, [field]: "" }), new RegExp(field));
  }
  assert.throws(() => parseEnvironment({ ...production, WEB_ORIGIN: "http://app.example.invalid" }), /HTTPS/);
  assert.throws(() => parseEnvironment({ ...production, REQUIRE_PLATFORM_MFA: "false" }), /MFA/);
  assert.throws(() => parseEnvironment({ ...production, BETTER_AUTH_SECRET: "replace-with-a-high-entropy-secret-at-least-32-characters" }), /generated secret/);
  assert.throws(() => parseEnvironment({ ...development, API_RUN_JOBS: "no" }), /true or false/);
  assert.throws(() => parseEnvironment({ ...development, DATA_ENCRYPTION_KEY: "x".repeat(44) }), /32 bytes/);
  assert.throws(() => parseEnvironment({ ...development, GOOGLE_CLIENT_ID: "only-one-half" }), /together/);
  assert.throws(() => parseEnvironment({ ...production, DOCUMENT_S3_ENDPOINT: "http://storage.example.invalid" }), /HTTPS/);
  assert.throws(() => parseEnvironment({ ...production, DOCUMENT_S3_ENDPOINT: "http://storage:9000",
    DATABASE_URL: "postgresql://fixture:fixture@postgres:5432/fixture?schema=public" }), /HTTPS/);
  assert.equal(parseEnvironment({ ...development, DOCUMENT_S3_ENDPOINT: "http://storage:9000" }).DOCUMENT_S3_ENDPOINT,
    "http://storage:9000");
  assert.equal(parseEnvironment({ ...production, DOCUMENT_S3_ENDPOINT: "https://storage.example.invalid" }).DOCUMENT_S3_ENDPOINT,
    "https://storage.example.invalid");
});
