# Storage on the existing VPS disk

The sample production limits were designed for a dedicated 100 GB / 8 GB VPS with
local storage. Review and set the byte budgets against the target's usable disk
and workload. For a shared Droplet, use the [DigitalOcean capacity and deployment checks](../deploy/README.md#shared-digitalocean-deployment).

## Fresh deployment

1. Use fresh PostgreSQL and upload volumes. Apply all additive migrations before
   starting the new API/worker/web image. Keep this application's database,
   product images, private documents and legacy uploads in its own Compose
   project and volumes on the shared host. `.dockerignore` excludes local data,
   fixture media and runtime public uploads from the release context.
2. Copy the service environment templates. API and worker must share
   `DOCUMENT_STORAGE_DRIVER=filesystem`,
   `DOCUMENT_PRIVATE_DIR=/app-data/private-documents`, the **same**
   `DOCUMENT_ENCRYPTION_KEY` and the same quota/retention values.
   Generate that key independently from `DATA_ENCRYPTION_KEY` and auth secrets;
   for example `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   Save it in protected service env files and a separate offline recovery copy.
   Do not rotate it by replacing its value: existing files require their original key.
   Encryption does not protect a fully compromised VPS or a whole-server snapshot
   containing both the live files and their env-file key. Exported application
   backups use a separate passphrase and contain no live keys.
3. The image creates app-owned private/public directories. Compose shares
   `private-documents` between API and worker and `product-images` for public
   photos. Private files are never mounted into the web public folder. Ordinary
   upgrades replace containers and preserve volumes; never run `down -v`.
4. Bootstrap only the real first admin using
   `node apps/api/dist/scripts/bootstrap-platform-admin.js` inside the API container, with
   `BOOTSTRAP_PLATFORM_ADMIN_EMAIL`, `BOOTSTRAP_PLATFORM_ADMIN_NAME`, and
   `BOOTSTRAP_PLATFORM_ADMIN_PASSWORD` supplied securely to that operation.
   Remove bootstrap credentials afterwards. Enroll MFA and configure real
   company, currency, payment, language and tour settings through the existing UI.
   Do not run demo, latest, partner-workspace, showcase or test-user seeds.
5. Run `node apps/api/dist/scripts/check-operations.js` inside the API container.
   It checks a real encrypted write/read/delete, SMTP, worker freshness
   and storage capacity. Test authorized/forbidden downloads with real accounts.

Before releasing a new image, run `pnpm test:clean-launch` on a Docker-enabled
workstation or CI runner. It builds the release image, applies migrations to an
isolated database, starts the API, worker and web services, and checks for sample
media, populated business tables and hardcoded demo copy. Run it independently
of traffic or deployment on the shared host.

For an upgrade that keeps an existing catalog, run
`node apps/api/dist/scripts/check-tour-photo-integrity.js` using the destination
database configuration before switching images. It lists tours still pointing
directly to the retired static photo directory. Upload approved copies through
the Tour Editor before switching those installations. Existing managed uploads
use the same URLs and volumes, and known stock uploads retain their photo credits.

Email Center offers a plain SMTP test. To preview the staged email templates,
set `ENABLE_MAIL_TEST_SCENARIOS=true` on an isolated staging or development API.
Use a test mail transport for that environment.

## Defaults and growth

| Setting | Production default | Purpose |
| --- | ---: | --- |
| `STORAGE_MAX_BYTES` | 53,687,091,200 (50 GiB) | Shared new upload budget |
| `STORAGE_COMPANY_MAX_BYTES` | 5,368,709,120 (5 GiB) | Each partner company's private uploads |
| `STORAGE_MAX_FILES` | 100,000 | Shared upload count |
| `STORAGE_COMPANY_MAX_FILES` | 20,000 | Each company's upload count |
| `STORAGE_MIN_FREE_BYTES` | 10,737,418,240 (10 GiB) | Minimum local free headroom before uploads |
| `ABANDONED_DRAFT_RETENTION_DAYS` | 0 (off) | Explicit policy for inactive, unsubmitted draft documents |

On a shared host, measure free space with all sites running before setting these values in both service env files. Include PostgreSQL, Docker images, logs and the web image cache in your disk budget.

All upload types share the budget, including tour photos. Filesystem private
encryption adds 36 bytes per file, included in metering. Reservations count until
completion or recovery, preventing concurrent uploads from exceeding the budget.
Development defaults to unlimited quotas/zero free-space threshold; set explicit
values to rehearse limits locally. Zero disables an individual limit. Reaching a
limit blocks new uploads with HTTP 507, not existing downloads.

100 GB advertised disk is about 93 GiB before system overhead. These limits are
guardrails, not allocated free space. PostgreSQL, indexes, OS, images, Docker,
logs, Next image cache and backups also use the disk. The
admin panel reports metered uploads separately from actual free disk. It warns
at 80% of the global byte/file budget or below twice the free-space floor; the
hourly worker logs `operational_alert`. Connect existing monitoring to those
logs and test alert delivery. The UI is admin-only, including against platform
staff with operations permissions.

New tour photos are oriented, stripped of metadata, resized inside 2400 × 2400
without enlarging, and encoded to WebP quality 82. Identical normalized photos
reuse one public file. A tour allows 30 gallery photos plus its cover. Responsive
same-origin covers use the existing Next optimizer; remote URLs remain external.
Public files removed from all galleries/covers are reclaimed after seven days,
with a reference check under the upload row lock. Private originals and PDFs are
preserved by default; the optional browser photo preview lets the user inspect
and explicitly choose a smaller JPEG. It never silently recompresses a PDF or
changes already stored evidence.

Claimed financial evidence, dispute files and chat history have no automatic
expiry. Booking cleanup follows the monthly policy in [document storage](document-storage.md).
Unclaimed finance receipts expire after 24 hours. Abandoned writes/reservations
are recovered after 24 hours, including encrypted temporary files. Keep the
worker running. Existing legacy files are not automatically rewritten or erased;
fresh production starts with empty upload volumes.

Use the real HTTPS hostname to test a 20 MiB booking upload over a throttled connection. The host proxy needs to allow a 20 MiB request body and give the app at least 125 seconds to respond on file routes. Keep authenticated responses out of shared caches.

Storage Monitor compares each configured local file family against the current schema, up to 10,000 entries per family. The comparison is read-only. Families above the limit or stored in S3 are marked explicitly. Review unmatched files against other databases and recovery copies before removing any bytes.

Review RAM during concurrent uploads and PDF generation. Watch memory peaks,
restarts and disk growth before increasing quotas. Include the operating system
and other workloads in the host's memory budget.

## Encrypted application backups

Use included host backups plus an application backup copied to a trusted computer
or storage location you already own. A copy on this same VPS cannot recover VPS
loss. This tooling does not purchase a service, configure remote credentials,
schedule a job, or enable the host's paid daily-backup upgrade.

The Node 24 backup command pauses web/API/worker (maintenance downtime for the complete backup),
leaves PostgreSQL running, streams `pg_dump -Fc` and all three upload volumes into
one AES-256-GCM authenticated archive, verifies it and restarts the app in a
`finally` block. No plaintext archive is staged. Backups include private encrypted
blobs, public photos and legacy photos. Keys, env files and auth secrets are
**not** included: preserve matching keys separately. S3/custom volume paths are
rejected rather than silently omitted. No external DB/file writers may run during
the backup.

Create a protected file containing an independent random backup passphrase of at
least 32 characters. Restrict it to the operator (`chmod 600`). From the repository:

```sh
node scripts/storage-backup.mjs backup --deploy-dir deploy --passphrase-file /secure/backup-passphrase --output /existing-backup-destination/2026-11-07.fpbackup
node scripts/storage-backup.mjs verify --passphrase-file /secure/backup-passphrase --input /existing-backup-destination/2026-11-07.fpbackup
```

The output directory must exist, with estimated backup size plus 10 GiB free.
Archives stream with bounded memory, do not overwrite existing recovery points,
and incomplete `.partial` files are removed on ordinary failures. A lock prevents
two backup commands in the same deployment directory. Catchable interruption
attempts to restart the app. After host power loss/forced kill, explicitly check
services and remove a stale lock only after confirming no backup is running.
Preserve the previous verified off-server recovery point before removing older
copies. Avoid filling a 100 GB VPS with multiple full 50 GiB backups. Choose a
nightly maintenance window and schedule the documented command only after a
destination, copy/verification and retention procedure are confirmed.

## Restore rehearsal

1. Verify the archive on the trusted recovery machine. Extract only into an empty,
   protected directory using the command below. It authenticates the full archive
   and validates both SHA-256 hashes; a bad key/corruption removes this invocation's
   partial extracts. Do not restore while verification is incomplete.
2. Start an isolated recovery stack with fresh empty PostgreSQL/upload volumes,
   matching PostgreSQL major version, the recorded application image, original
   document/data keys and auth secrets. Keep API/worker/web stopped and disable
   real outbound mail. Use `pg_restore --exit-on-error --no-owner` with the container's
   existing protected PostgreSQL credentials to restore `database.dump` into its
   empty database. Do not use `--clean` against an existing production database.
3. Inspect `tar -tf uploads.tar`: the expected top-level paths are only
   `product-images`, `private-documents`, and `legacy-product-images`. Extract those
   into `/app-data` using a one-off API container with its matching fresh volumes
   and node UID ownership. Legacy photos must also populate the volume mounted
   read-only in the web container. Never expose private blobs through web storage.
4. Start the recovered services, apply any later forward migrations deliberately,
   and run operations/financial integrity checks. Confirm image URLs and download
   original private bytes with an authorized account; confirm a different company
   is forbidden. Record recovery timestamp, archive checksums, restore duration,
   attachment counts and the result of a new upload. Rehearse before launch.

```sh
node scripts/storage-backup.mjs extract --passphrase-file /secure/backup-passphrase --input /recovery/2026-11-07.fpbackup --directory /recovery/verified-empty
```

Automated tests cover authenticated archive recovery, wrong passwords, tampering,
truncation/producer failure, preservation of existing outputs, and a real
PostgreSQL dump/restore into uniquely owned test databases. They complement the
required rehearsal with the actual VPS volumes and keys.

## Stream directly to a computer you already own

A near-full 100 GB VPS cannot stage another full archive beside 50 GiB of uploads. The new pull command streams the encrypted archive over your existing SSH connection directly to your own computer. No archive or plaintext staging file is created on the VPS, and no paid storage service is needed.

Install the matching source/scripts and Node 24 on the receiver. Keep the same independent backup passphrase in protected files on both machines. First establish and verify the VPS SSH host key using your normal SSH client. The tool requires an already trusted key and existing SSH key/agent access; it never accepts an unknown key or sends a passphrase in command-line arguments.

Run on the receiving computer (paths are examples):

```sh
node scripts/pull-storage-backup.mjs --host operator@your-vps --remote-repo /srv/fourth-piramida --remote-passphrase-file /secure/backup-passphrase --passphrase-file /your-protected-folder/backup-passphrase --output /your-existing-backup-disk/2026-11-10.fpbackup
```

Use `--port` for a non-default SSH port. The destination directory must already exist and have space for the archive. Node pipes the binary bytes directly, including on Windows; do not pipe binary output through a text-oriented PowerShell command. Writers stay paused for the entire dump, upload transfer and remote cleanup/restart. Slow home upload/download connectivity means longer downtime; streaming saves VPS disk space, not downtime.

The receiver writes an exclusive `.partial` file, waits for a successful remote exit (including the restart attempt), authenticates the archive and validates both checksums before publishing it. Failed/truncated transfers do not replace an existing recovery point. Catchable errors clean their partial file; power loss can leave one for operator inspection. The server's `backup --stdout` mode emits only encrypted bytes to stdout and safe status to stderr. Verify and rehearse the documented restore before relying on the new recovery point. Keep storage/auth/encryption keys separately; they are not included in the archive.
