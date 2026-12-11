<p align="center">
  <img src="apps/web/public/brand/fourth-piramida-mark.png" width="80" height="80" alt="">
</p>

<h1 align="center">Fourth Piramida</h1>

<p align="center">B2B tour operations and partner booking</p>

<p align="center">
  <a href="#local-development">Local setup</a> ·
  <a href="#verification">Verification</a> ·
  <a href="#deployment">Deployment</a> ·
  <a href="#documentation">Documentation</a>
</p>

## What the platform does

| Workspace | Main workflows |
| --- | --- |
| **Platform Admin** | Publish tours, manage departure availability and guest languages, review bookings and amendments, arrange pickups, and manage partners and staff permissions. |
| **Travel Partner** | Book tours for clients, add paid extras, upload required documents, follow pickup updates, and review wallet activity and statements. |
| **Public website** | Browse published tours and apply for partner access. |

The finance workspace tracks customer collections, booking settlement and wallet transfers in an immutable ledger. It also supports statements and disputes. See the [booking workflow](docs/booking-workflows.md) and [settlement rules](docs/booking-settlement.md).

## Local development

Install **Node.js 24.21 or later in the 24.x series**, **pnpm 12.7.0**, and **Docker with Compose**.

On a fresh checkout, copy [`.env.example`](.env.example) to `.env`. The template matches local PostgreSQL and Mailpit in [`compose.yaml`](compose.yaml). Set `BETTER_AUTH_SECRET` to a randomly generated value and keep your `.env` file out of Git. Generate a value with the following command.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

From the repository root, install dependencies, start the local services, apply migrations, and start the app.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm --filter @fourth-piramida/database db:migrate:deploy
pnpm dev
```

| Service | Address |
| --- | --- |
| Web | [localhost:3000](http://localhost:3000) |
| API readiness | [localhost:4000/ready](http://localhost:4000/ready) |
| Mailpit inbox | [localhost:8025](http://localhost:8025) |

The web app waits for the API before starting. If it keeps waiting, check the API startup logs for a database connection error or a pending migration. Run one development stack per checkout.

### Create the first Platform Admin

Set `BOOTSTRAP_PLATFORM_ADMIN_EMAIL`, `BOOTSTRAP_PLATFORM_ADMIN_NAME`, and `BOOTSTRAP_PLATFORM_ADMIN_PASSWORD` in your local `.env`, then run the bootstrap command and sign in through the web app.

```sh
pnpm --filter @fourth-piramida/api auth:bootstrap-platform-admin
```

For fictional tours and booking scenarios, follow the [local dataset guide](docs/latest-project-demo-data.md). Sample seeding requires explicit opt-in and an isolated local schema.

## Verification

```sh
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm --filter @fourth-piramida/api test:unit
node scripts/local-test.mjs --integration
```

Run database tests in disposable local `fp_test_*` schemas. For a full release check, use a clean commit and follow the [testing guide](docs/testing.md) to set `TEST_DATABASE_URL` and prepare Chromium before running `pnpm release:check`. See [known issues and release limitations](docs/known-issues.md) for the scope of verification.

## Deployment

[Production Docker Compose](deploy/compose.production.yaml) runs the web, API, worker and migration services from one application image. PostgreSQL and upload storage use persistent volumes in the default setup.

Repository members can download the verified Linux x86-64 Docker archive and its SHA-256 checksum. The release notes show how to load the image and set `APP_IMAGE`. [Download the verified Docker image](https://github.com/Vuritch/fourth-piramida/releases/tag/hostinger-4ec99b8)

To build the production image locally, run this command from the repository root. [Dockerfile](deploy/Dockerfile)

```sh
docker build -f deploy/Dockerfile -t fourth-piramida:release .
```

1. Follow the [deployment guide](deploy/README.md) to configure the VPS, domain, environment files, and email delivery. Use the shared-host configuration if the VPS already serves other sites.
2. Set `APP_IMAGE` in `deploy/.env.production` to the verified release. For an image published to a private registry such as GHCR, sign in with an authorized account and pin the published digest in `APP_IMAGE`.
3. Validate Compose with the command below, then rehearse the deployment in staging. Before going live, confirm migration success, service health, HTTPS, email delivery and backup restoration.

```sh
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml config --quiet
```

See the [operations runbook](docs/operations-runbook.md) for migrations, integrity checks and recovery, and the [storage guide](docs/storage-deployment.md) for upload volumes and backups.

## Repository layout

| Path | Contents |
| --- | --- |
| [`apps/web`](apps/web) | Next.js public site and authenticated workspaces |
| [`apps/api`](apps/api) | Express API and background worker |
| [`packages`](packages) | Shared access policies, Prisma database layer and localization catalog |
| [`deploy`](deploy) | Production Dockerfile, Compose files and environment templates |

## Documentation

- [Documentation index](docs/README.md)
- [Staff accounts and access](docs/staff-access.md)
- [Wallet operations](docs/wallet-operator-guide.md) and [reports](docs/reports.md)
- [Localization and language administration](docs/localization.md)
- [Source review ZIPs](docs/source-packaging.md)
- [Contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md)
