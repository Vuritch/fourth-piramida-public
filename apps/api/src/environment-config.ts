type Source = Readonly<Record<string, string | undefined>>;

export function parseEnvironment(source: Source) {
  const optional = (name: string) => source[name]?.trim() || undefined;
  const required = (name: string) => {
    const value = optional(name);
    if (!value) throw new Error(`${name} is required.`);
    return value;
  };
  const boolean = (name: string, fallback: string) => {
    const value = optional(name) ?? fallback;
    if (value !== "true" && value !== "false") throw new Error(`${name} must be true or false.`);
    return value;
  };
  const integer = (name: string, fallback: number, max: number) => {
    const value = Number(optional(name) ?? fallback);
    if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(`${name} is out of range.`);
    return value;
  };
  const mode = optional("NODE_ENV") ?? "development";
  if (!["development", "test", "production"].includes(mode)) throw new Error("NODE_ENV is invalid.");
  const production = mode === "production";
  const storageDriver = optional("DOCUMENT_STORAGE_DRIVER") ?? (optional("DOCUMENT_S3_BUCKET") ? "s3" : production ? "filesystem" : "development");
  if (!["filesystem", "s3", "development"].includes(storageDriver) || production && storageDriver === "development") throw new Error("DOCUMENT_STORAGE_DRIVER must select a production filesystem or S3 backend.");
  const fileKey = optional("DOCUMENT_ENCRYPTION_KEY");
  if (fileKey && (!/^[A-Za-z0-9+/]{43}=$/.test(fileKey) || Buffer.from(fileKey, "base64").length !== 32)) throw new Error("DOCUMENT_ENCRYPTION_KEY must encode exactly 32 bytes in base64.");
  const privateDirectory = optional("DOCUMENT_PRIVATE_DIR");
  if (storageDriver === "filesystem" && (!privateDirectory || !/^(?:\/|[A-Za-z]:[\\/])/.test(privateDirectory) || !fileKey)) throw new Error("Filesystem storage requires an absolute DOCUMENT_PRIVATE_DIR and DOCUMENT_ENCRYPTION_KEY.");
  const origin = (name: string) => {
    const value = required(name);
    let url: URL;
    try { url = new URL(value); } catch { throw new Error(`${name} must be an HTTP origin.`); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash || production && url.protocol !== "https:") {
      throw new Error(`${name} must be a ${production ? "HTTPS" : "HTTP(S)"} origin without a path.`);
    }
    return url.origin;
  };
  const pair = (first: string, second: string) => {
    if (Boolean(optional(first)) !== Boolean(optional(second))) throw new Error(`${first} and ${second} must be configured together.`);
  };
  const secret = required("BETTER_AUTH_SECRET");
  if (secret.length < 32 || production && /change.?me|replace-with|dev.only|example.secret/i.test(secret)) {
    throw new Error("BETTER_AUTH_SECRET must be a generated secret of at least 32 characters.");
  }
  const databaseUrl = required("DATABASE_URL");
  let database: URL;
  try { database = new URL(databaseUrl); } catch { throw new Error("DATABASE_URL is invalid."); }
  if (!["postgres:", "postgresql:"].includes(database.protocol)) throw new Error("DATABASE_URL must use PostgreSQL.");
  const schema = database.searchParams.get("schema") ?? "public";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error("DATABASE_URL schema is invalid.");
  const storageEndpoint = optional("DOCUMENT_S3_ENDPOINT");
  const fxEndpoint = optional("FX_PROVIDER_URL") ?? "https://open.er-api.com/v6/latest/USD";
  try { const endpoint = new URL(fxEndpoint);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash) throw new Error();
  } catch { throw new Error("FX_PROVIDER_URL must be a valid HTTPS endpoint without credentials."); }
  const fxProvider = optional("FX_PROVIDER") ?? "EXCHANGE_RATE_API";
  if (!["EXCHANGE_RATE_API", "DISABLED"].includes(fxProvider)) throw new Error("FX_PROVIDER is invalid.");
  if (storageEndpoint) {
    let endpoint: URL;
    try { endpoint = new URL(storageEndpoint); } catch { throw new Error("DOCUMENT_S3_ENDPOINT is invalid."); }
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || production && endpoint.protocol !== "https:") {
      throw new Error("DOCUMENT_S3_ENDPOINT requires a valid HTTP(S) URL and HTTPS in production.");
    }
  }
  for (const [first, second] of [["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    ["SMTP_USER", "SMTP_PASSWORD"], ["DOCUMENT_S3_BUCKET", "DOCUMENT_S3_REGION"],
    ["DOCUMENT_S3_ACCESS_KEY_ID", "DOCUMENT_S3_SECRET_ACCESS_KEY"]]) pair(first!, second!);
  const mfa = boolean("REQUIRE_PLATFORM_MFA", production ? "true" : "false");
  if (production && mfa !== "true") throw new Error("Production requires REQUIRE_PLATFORM_MFA=true.");
  const encryptionKey = optional("DATA_ENCRYPTION_KEY");
  const smtpSecure = boolean("SMTP_SECURE", "false");
  const smtpRequireTls = boolean("SMTP_REQUIRE_TLS", production ? "true" : "false");
  if (production && smtpSecure !== "true" && smtpRequireTls !== "true") {
    throw new Error("Production SMTP requires implicit TLS or SMTP_REQUIRE_TLS=true.");
  }
  if (encryptionKey && (!/^[A-Za-z0-9+/]{43}=$/.test(encryptionKey) || Buffer.from(encryptionKey, "base64").length !== 32)) {
    throw new Error("DATA_ENCRYPTION_KEY must encode exactly 32 bytes in base64.");
  }
  if (production) {
    for (const name of ["SMTP_HOST", "SMTP_FROM", "DATA_ENCRYPTION_KEY"]) required(name);
    if (storageDriver === "s3") { required("DOCUMENT_S3_BUCKET"); required("DOCUMENT_S3_REGION"); }
    if (optional("DOCUMENT_LOCAL_DIR")) throw new Error("Production cannot use DOCUMENT_LOCAL_DIR.");
  }
  const nonnegative = (name: string, fallback: number) => {
    const value = Number(optional(name) ?? fallback);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a nonnegative safe integer.`);
    return value;
  };
  const draftRetentionDays = nonnegative("ABANDONED_DRAFT_RETENTION_DAYS", 0);
  if (draftRetentionDays > 3650) throw new Error("ABANDONED_DRAFT_RETENTION_DAYS must be between 0 and 3650.");
  return Object.freeze({
    NODE_ENV: mode, DATABASE_URL: databaseUrl, DATABASE_POOL_MAX: integer("DATABASE_POOL_MAX", 5, 100),
    HOST: optional("HOST") ?? "0.0.0.0", PORT: integer("PORT", 4000, 65535),
    API_RUN_JOBS: boolean("API_RUN_JOBS", "true"),
    BOOKING_PUSH_ENABLED: boolean("BOOKING_PUSH_ENABLED", "true"),
    API_RATE_LIMIT_PER_MINUTE: integer("API_RATE_LIMIT_PER_MINUTE", 1200, 100000),
    FX_PROVIDER: fxProvider, FX_PROVIDER_URL: fxEndpoint, FX_MAX_AGE_HOURS: integer("FX_MAX_AGE_HOURS", 24, 24),
    BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: origin("BETTER_AUTH_URL"), WEB_ORIGIN: origin("WEB_ORIGIN"),
    REQUIRE_PLATFORM_MFA: mfa,
    HSTS_INCLUDE_SUBDOMAINS: boolean("HSTS_INCLUDE_SUBDOMAINS", "false"),
    PRODUCT_IMAGE_DIRECTORY: optional("PRODUCT_IMAGE_DIRECTORY"),
    TRUSTED_PROXY_IPS: (optional("TRUSTED_PROXY_IPS") ?? "").split(",").map((item) => item.trim()).filter(Boolean),
    GOOGLE_CLIENT_ID: optional("GOOGLE_CLIENT_ID"), GOOGLE_CLIENT_SECRET: optional("GOOGLE_CLIENT_SECRET"),
    SMTP_HOST: optional("SMTP_HOST"), SMTP_FROM: optional("SMTP_FROM"),
    SMTP_PORT: String(integer("SMTP_PORT", 587, 65535)), SMTP_SECURE: smtpSecure,
    SMTP_REQUIRE_TLS: smtpRequireTls,
    ENABLE_MAIL_TEST_SCENARIOS: boolean("ENABLE_MAIL_TEST_SCENARIOS", "false") === "true",
    SMTP_USER: optional("SMTP_USER"), SMTP_PASSWORD: optional("SMTP_PASSWORD"),
    DATA_ENCRYPTION_KEY: encryptionKey,
    DOCUMENT_S3_BUCKET: optional("DOCUMENT_S3_BUCKET"), DOCUMENT_S3_REGION: optional("DOCUMENT_S3_REGION"),
    DOCUMENT_S3_ENDPOINT: optional("DOCUMENT_S3_ENDPOINT"),
    DOCUMENT_S3_FORCE_PATH_STYLE: boolean("DOCUMENT_S3_FORCE_PATH_STYLE", "false"),
    DOCUMENT_S3_ACCESS_KEY_ID: optional("DOCUMENT_S3_ACCESS_KEY_ID"),
    DOCUMENT_S3_SECRET_ACCESS_KEY: optional("DOCUMENT_S3_SECRET_ACCESS_KEY"),
    DOCUMENT_LOCAL_DIR: optional("DOCUMENT_LOCAL_DIR"),
    DOCUMENT_STORAGE_DRIVER: storageDriver, DOCUMENT_PRIVATE_DIR: privateDirectory,
    DOCUMENT_ENCRYPTION_KEY: fileKey,
    STORAGE_MAX_BYTES: nonnegative("STORAGE_MAX_BYTES", production ? 50 * 1024 ** 3 : 0),
    STORAGE_COMPANY_MAX_BYTES: nonnegative("STORAGE_COMPANY_MAX_BYTES", production ? 5 * 1024 ** 3 : 0),
    STORAGE_MAX_FILES: nonnegative("STORAGE_MAX_FILES", production ? 100000 : 0),
    STORAGE_COMPANY_MAX_FILES: nonnegative("STORAGE_COMPANY_MAX_FILES", production ? 20000 : 0),
    STORAGE_MIN_FREE_BYTES: nonnegative("STORAGE_MIN_FREE_BYTES", production ? 10 * 1024 ** 3 : 0),
    STORAGE_CLEANUP_BATCH_SIZE: integer("STORAGE_CLEANUP_BATCH_SIZE", 100, 1000),
    STORAGE_CLEANUP_MAX_BATCHES: integer("STORAGE_CLEANUP_MAX_BATCHES", 10, 100),
    STORAGE_CLEANUP_BUDGET_MS: integer("STORAGE_CLEANUP_BUDGET_MS", 15000, 60000),
    BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS: nonnegative("BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS", production ? 30 : 0),
    ABANDONED_DRAFT_RETENTION_DAYS: draftRetentionDays,
  });
}
