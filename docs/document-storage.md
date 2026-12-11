# Booking document storage

Product document rules define scope, required status, allowed PDF/image MIME types,
per-file size, multiplicity, and visibility. Draft upload endpoints verify the
file signature and the selected product rule, then save metadata with tenant
ownership. Downloads are authorized per booking and sent as attachments with
`nosniff` and `no-store` headers. Removing a file hides its metadata while
retaining the audit fields.

Local development stores original bytes under `apps/api/.local/documents` by default,
or `DOCUMENT_LOCAL_DIR`; this development adapter cannot run in production.
The supplied production deployment uses `DOCUMENT_STORAGE_DRIVER=filesystem`,
an absolute `DOCUMENT_PRIVATE_DIR` on a persistent Docker volume and a separate
32-byte base64 `DOCUMENT_ENCRYPTION_KEY`. Each immutable private file uses
AES-256-GCM with a random nonce and namespace/key authentication. Files and
directories use restrictive modes; plaintext originals are not also saved.
Keep that key separately: changing or losing it makes existing files unreadable.
S3 remains optional with `DOCUMENT_STORAGE_DRIVER=s3`, `DOCUMENT_S3_BUCKET`
and `DOCUMENT_S3_REGION`, with the AWS credential chain or explicit credentials.
Incomplete production configuration fails startup; storage failures return HTTP 503.
Objects are retrieved through authorized API downloads, never public file URLs. Uploaded PDFs download as attachments. Image previews are converted to WebP, and uploads must decode as still images under the configured pixel limit. Tour photos use public catalog URLs and should contain promotional material only.
Set and verify bucket encryption, private access, versioning, backup, and runtime
permissions in the target environment; application configuration does not set
those infrastructure policies.

Booking documents, finance receipts, dispute attachments and chat attachments use
the same private storage layer. Each upload endpoint validates the permitted
file signatures and sizes and enforces its authorization rules. The application
stores accepted files without antivirus inspection.

Required-document checks are available for saved drafts and are rechecked during
submission. File removal is an explicit authorized operation. Passenger identity
data and passport document files are scheduled for deletion at midnight Cairo time
on the 7th of the month after operational completion or full cancellation. The worker
may finish later when a storage failure requires retry. Existing databases retain
their already recorded due times; new deployments start with the current policy.
Minimal audit metadata and claimed financial evidence remain.
Unreferenced pending finance receipts have their own existing cleanup job.
See [the operations runbook](operations-runbook.md) for deployment and storage recovery. Permitted document operations remain available before departure during amendment review. Pending cancellation locks mutations; fully canceled Bookings expose document history read-only for both roles. Backend guards enforce these rules independently of UI visibility.

The minute-level cleanup worker claims files under the Booking lock, marks downloads unavailable, deletes private bytes including S3 versions/delete markers, and retries failures. Restoration clears unclaimed cleanup; claimed/deleted files no longer satisfy an active Booking requirement. Explicitly removed booking documents become eligible for physical purge after 30 days in production. The worker defers those files if the booking has an open dispute. Set BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS to change this window, or set it to 0 to disable this additional purge trigger. Development defaults to 0. Financial receipts, dispute attachments and invoices are outside this cleanup. S3 permissions must include ListBucketVersions and DeleteObjectVersion on the private booking-documents prefix. Failed version deletion is retried and never reported as a completed purge.

`ABANDONED_DRAFT_RETENTION_DAYS=0` preserves saved draft documents. A positive
value explicitly opts into expiry for inactive, unsubmitted drafts; activity and
status are checked again under the booking lock before claiming a file. This
does not delete the booking, financial evidence or chat history. Unclaimed finance
receipts expire after 24 hours and are purged including S3 versions.

All new upload families reserve bytes/file count in PostgreSQL before writing.
Concurrent uploads share global and company limits; low local disk space also
blocks new writes. Capacity failures return HTTP 507 with a recoverable message;
existing downloads remain available. The worker recovers abandoned reservations
after 24 hours, verifies business references, retries failed deletions, and emits
capacity warnings. Settings → System Health shows admin-only metered usage and
disk headroom. Legacy unmetered files require an inventory; fresh production has
no such legacy uploads. See [deployment and recovery](storage-deployment.md).
