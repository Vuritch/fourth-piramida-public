import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, ListObjectVersionsCommand } from "@aws-sdk/client-s3";

import { env } from "../../env.js";
import { assertDatabaseJobOwnership, currentDatabaseJob } from "@fourth-piramida/database";
import { EncryptedFileStore, PRIVATE_FILE_OVERHEAD } from "../../storage/encrypted-files.js";
import { accountStorage, StorageObjectExistsError, type StorageContext } from "../../storage/storage-accounting.js";

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
class InvalidDocumentStorageKeyError extends Error {}

function validatedKey(key: string): string {
  if (!/^[0-9a-f-]{36}\.blob$/.test(key)) throw new InvalidDocumentStorageKeyError("Invalid document storage key.");
  return key;
}

export interface BookingDocumentStorage {
  put(key: string, bytes: Buffer, context?: StorageContext): Promise<void>;
  get(key: string): Promise<Buffer>;
  assertAvailable?(key: string): Promise<void>;
  remove(key: string): Promise<void>;
  purge?(key: string): Promise<void>;
}

export class DocumentStorageUnavailableError extends Error {
  constructor(message = "Document storage is temporarily unavailable. Please try again shortly.") { super(message); this.name = "DocumentStorageUnavailableError"; }
}
export class DocumentStorageNotFoundError extends Error {
  constructor() { super("This document file is no longer available. Contact Admin for assistance."); this.name = "DocumentStorageNotFoundError"; }
}

export class LocalDevelopmentDocumentStorage implements BookingDocumentStorage {
  private readonly directory: string;

  constructor(subdirectory = "booking-documents") {
    const root = env.DOCUMENT_LOCAL_DIR ?? ".local/documents";
    this.directory = subdirectory === "booking-documents" ? resolve(root) : resolve(root, subdirectory);
  }

  private path(key: string): string {
    return resolve(this.directory, validatedKey(key));
  }

  private checkEnvironment(): void {
    assertDatabaseJobOwnership();
    if (process.env["NODE_ENV"] === "production") throw new DocumentStorageUnavailableError();
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    this.checkEnvironment();
    if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error("Document exceeds the storage size limit.");
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeFile(this.path(key), bytes, { flag: "wx", mode: 0o600 });
  }

  async get(key: string): Promise<Buffer> {
    this.checkEnvironment();
    try {
      const file = this.path(key);
      if ((await stat(file)).size > MAX_DOCUMENT_BYTES) throw new DocumentStorageUnavailableError("This stored document exceeds the supported size. Contact Admin for assistance.");
      return await readFile(file);
    } catch (error) {
      if ((error as { code?: string })?.code === "ENOENT") throw new DocumentStorageNotFoundError();
      if (error instanceof DocumentStorageUnavailableError || error instanceof InvalidDocumentStorageKeyError) throw error;
      throw new DocumentStorageUnavailableError();
    }
  }

  async assertAvailable(key: string) {
    this.checkEnvironment();
    try {
      const details = await stat(this.path(key));
      if (!details.isFile() || !details.size || details.size > MAX_DOCUMENT_BYTES) throw new DocumentStorageUnavailableError();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new DocumentStorageNotFoundError();
      throw new DocumentStorageUnavailableError();
    }
  }

  async remove(key: string): Promise<void> {
    this.checkEnvironment();
    await rm(this.path(key), { force: true });
  }
}

export class S3BookingDocumentStorage implements BookingDocumentStorage {
  private readonly client: S3Client;

  constructor(private readonly bucket: string, region: string, endpoint?: string,
    forcePathStyle = false, credentials?: { accessKeyId: string; secretAccessKey: string },
    private readonly prefix = "booking-documents") {
    this.client = new S3Client({ region, ...(endpoint ? { endpoint } : {}), forcePathStyle, maxAttempts: 2,
      ...(credentials ? { credentials } : {}) });
  }

  private objectKey(key: string): string {
    return `${this.prefix}/${validatedKey(key)}`;
  }

  private async operation<T>(work: (signal: AbortSignal) => Promise<T>, timeout = 20000, missingIsNotFound = false): Promise<T> {
    assertDatabaseJobOwnership();
    const job = currentDatabaseJob();
    const signal = job ? AbortSignal.any([job.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
    try { return await work(signal); }
    catch (error) {
      if (error instanceof DocumentStorageUnavailableError || error instanceof DocumentStorageNotFoundError || error instanceof InvalidDocumentStorageKeyError || error instanceof StorageObjectExistsError) throw error;
      const failure = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (failure?.$metadata?.httpStatusCode === 412) throw new StorageObjectExistsError();
      if (missingIsNotFound && (failure?.name === "NoSuchKey" || failure?.name === "NotFound" ||
          failure?.$metadata?.httpStatusCode === 404 && failure?.name !== "NoSuchBucket")) throw new DocumentStorageNotFoundError();
      throw new DocumentStorageUnavailableError();
    }
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error("Document exceeds the storage size limit.");
    await this.operation(signal => this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key),
      Body: bytes, ContentType: "application/octet-stream", IfNoneMatch: "*" }), { abortSignal: signal }), 60000);
  }

  async get(key: string): Promise<Buffer> {
    return this.operation(async signal => {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }), { abortSignal: signal });
      const stream = result.Body as (AsyncIterable<Uint8Array> & { destroy?: (error?: Error) => void }) | undefined;
      if (!stream) throw new DocumentStorageNotFoundError();
      const stop = () => stream.destroy?.(new Error("Document read timed out."));
      signal.addEventListener("abort", stop, { once: true });
      try {
        signal.throwIfAborted();
        if (result.ContentLength && result.ContentLength > MAX_DOCUMENT_BYTES) throw new DocumentStorageUnavailableError("This stored document exceeds the supported size. Contact Admin for assistance.");
        const chunks: Buffer[] = []; let total = 0;
        for await (const chunk of stream) {
          signal.throwIfAborted(); total += chunk.length;
          if (total > MAX_DOCUMENT_BYTES) throw new DocumentStorageUnavailableError("This stored document exceeds the supported size. Contact Admin for assistance.");
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks, total);
      } finally { signal.removeEventListener("abort", stop); stream.destroy?.(); }
    }, 20000, true);
  }

  async remove(key: string): Promise<void> {
    await this.operation(signal => this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }), { abortSignal: signal }));
  }

  async assertAvailable(key: string) {
    await this.operation(async signal => {
      const object = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }), { abortSignal: signal });
      if (!object.ContentLength || object.ContentLength > MAX_DOCUMENT_BYTES) throw new DocumentStorageUnavailableError();
    }, 20000, true);
  }

  async purge(key: string): Promise<void> {
    return this.operation(async signal => {
    const objectKey = this.objectKey(key);
    const versions: string[] = [];
    let keyMarker: string | undefined, versionMarker: string | undefined;
    do {
      const page = await this.client.send(new ListObjectVersionsCommand({ Bucket: this.bucket, Prefix: objectKey,
        ...(keyMarker ? { KeyMarker: keyMarker } : {}), ...(versionMarker ? { VersionIdMarker: versionMarker } : {}) }), { abortSignal: signal });
      for (const item of [...page.Versions ?? [], ...page.DeleteMarkers ?? []])
        if (item.Key === objectKey && item.VersionId) versions.push(item.VersionId);
      keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
      versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
    } while (keyMarker);
    if (versions.length) for (const VersionId of versions)
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey, VersionId }), { abortSignal: signal });
    else await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }), { abortSignal: signal });
    });
  }
}

class UnavailableDocumentStorage implements BookingDocumentStorage {
  async put(): Promise<void> { throw new DocumentStorageUnavailableError(); }
  async get(): Promise<Buffer> { throw new DocumentStorageUnavailableError(); }
  async remove(): Promise<void> { throw new DocumentStorageUnavailableError(); }
}

function createPrivateStorage(prefix: "booking-documents" | "finance-receipts" | "dispute-attachments" | "chat-attachments"): BookingDocumentStorage {
  if (env.DOCUMENT_STORAGE_DRIVER === "filesystem") {
    const file = new EncryptedFileStore(env.DOCUMENT_PRIVATE_DIR!, prefix, Buffer.from(env.DOCUMENT_ENCRYPTION_KEY!, "base64"));
    const storage: BookingDocumentStorage = {
      async put(key, bytes) { try { await file.put(key, bytes); } catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new StorageObjectExistsError(); throw new DocumentStorageUnavailableError(); } },
      async get(key) { try { return await file.get(key); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new DocumentStorageNotFoundError(); throw new DocumentStorageUnavailableError(); } },
      async assertAvailable(key) { try { await file.assertAvailable(key); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new DocumentStorageNotFoundError(); throw new DocumentStorageUnavailableError(); } },
      remove: key => file.remove(key), purge: key => file.remove(key),
    };
    return accountStorage(storage, prefix, env.DOCUMENT_PRIVATE_DIR, PRIVATE_FILE_OVERHEAD);
  }
  if (env.DOCUMENT_STORAGE_DRIVER === "s3" && env.DOCUMENT_S3_BUCKET && env.DOCUMENT_S3_REGION) {
    if (env.DOCUMENT_S3_FORCE_PATH_STYLE && !["true", "false"].includes(env.DOCUMENT_S3_FORCE_PATH_STYLE)) {
      throw new Error("DOCUMENT_S3_FORCE_PATH_STYLE must be true or false.");
    }
    const accessKeyId = env.DOCUMENT_S3_ACCESS_KEY_ID;
    const secretAccessKey = env.DOCUMENT_S3_SECRET_ACCESS_KEY;
    if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
      throw new Error("DOCUMENT_S3_ACCESS_KEY_ID and DOCUMENT_S3_SECRET_ACCESS_KEY must be set together.");
    }
    return accountStorage(new S3BookingDocumentStorage(env.DOCUMENT_S3_BUCKET, env.DOCUMENT_S3_REGION,
      env.DOCUMENT_S3_ENDPOINT, env.DOCUMENT_S3_FORCE_PATH_STYLE === "true",
      accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined, prefix), prefix);
  }
  if (env.DOCUMENT_S3_BUCKET || env.DOCUMENT_S3_REGION) {
    throw new Error("DOCUMENT_S3_BUCKET and DOCUMENT_S3_REGION must be set together.");
  }
  return process.env["NODE_ENV"] === "production" ? new UnavailableDocumentStorage()
    : accountStorage(new LocalDevelopmentDocumentStorage(prefix), prefix, env.DOCUMENT_LOCAL_DIR ?? ".local/documents");
}

export function createBookingDocumentStorage(): BookingDocumentStorage {
  return createPrivateStorage("booking-documents");
}

export function createFinanceReceiptStorage(): BookingDocumentStorage {
  return createPrivateStorage("finance-receipts");
}

export function createDisputeAttachmentStorage(): BookingDocumentStorage {
  return createPrivateStorage("dispute-attachments");
}

export function createChatAttachmentStorage(): BookingDocumentStorage {
  return createPrivateStorage("chat-attachments");
}

export function identifyDocumentMimeType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}
