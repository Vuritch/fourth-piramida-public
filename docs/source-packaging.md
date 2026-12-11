# Source review packages

Use the maintained exporter when sharing the project for review. It includes source,
tests, migrations, documentation and the sanitized deployment templates. It excludes
dependencies, generated builds, private uploads, local credentials, backups and audit
artifacts. A source ZIP is separate from a deployable image and a Git release snapshot.

```sh
pnpm source:check
pnpm test:source-package
pnpm source:zip
```

The exporter prints the new archive path, file count, byte size and SHA-256. By default
it writes a timestamped ZIP in `output/`. To choose a new file:

```sh
pnpm source:zip --output output/fourth-piramida-review.zip
```

Existing archives are never overwritten. `SOURCE_PACKAGE_MANIFEST.json` records the
SHA-256 and decompressed size of every included file. The exporter rejects symlinks,
missing required deployment files, unsafe paths and packages over its file/size limits.
It also rejects exclusions that would omit a locally imported source module. Legitimate
source such as `apps/api/src/env.ts` remains included; private dotenv files are excluded.
It uses the project's pinned Node runtime and needs no additional archive library.

Required files include `deploy/Caddyfile`, the production Compose file, Dockerfile,
database schema, package/lock/workspace files and the public environment templates.
Keep `deploy/api.env.example`, `deploy/web.env.example`, `deploy/worker.env.example`
and `deploy/migrate.env.example` sanitized. Real service `.env` files remain excluded.

Filename exclusions cannot detect a confidential value hard-coded in an otherwise
valid source file. Review the source and fictional fixtures before external sharing.
The exporter does not upload anything. It includes the working tree, including new
source files; it does not require or include `.git` history.

Docker has its own exclusions in `.dockerignore`. Run `pnpm test:docker-context` with
local Docker to check that required templates and application routes survive, while
artifacts, nested local runtime templates, logs, secrets and backups stay excluded.
That test uses a small synthetic COPY image and cleans its own temporary container and
image. It is not a production application-image build or deployment smoke test.

For a release, use a clean Git snapshot and follow [deployment](../deploy/README.md)
and [testing](testing.md). `pnpm release:check` deliberately rejects a dirty checkout.
Passing the archive check does not bypass that protection or certify a deployment.
