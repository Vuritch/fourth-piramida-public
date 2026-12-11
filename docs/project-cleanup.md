# Generated files and repository hygiene

Stop host development servers before clearing their caches. Docker infrastructure may remain running.

```sh
pnpm run clean --dry-run
pnpm run clean
```

Use `run` explicitly because pnpm also has its own `clean` command. The project cleaner accepts a fixed list of generated paths, rejects links/outside paths and refuses folders containing tracked source. It preserves source, dependencies, production builds, Git history, credentials, databases, uploads, runtime executables and backups. Read the dry-run output before cleaning.

Generated reviews, PDF previews and browser evidence belong under ignored `output/`, `playwright-report/` and `test-results/`. Disposable local experiments belong under ignored `scratch/`. Benchmark and diagnostic reports under `docs/performance-results/` are ignored; include its `.gitkeep` placeholder in the source commit to preserve the directory for existing report writers. These artifact ignores do not remove files already tracked by Git.

Keep current behavior/setup guidance in [the documentation index](README.md). Archive superseded audits, one-off implementation reports and raw evidence outside the repository when retaining them for review. Keep unresolved findings in [known issues](known-issues.md), rather than deleting their status with the reports.

Preserve agent instructions, source tests, migration history, license/security policy and photo attribution. Secrets and external recovery backups must stay outside the GitHub source snapshot.
