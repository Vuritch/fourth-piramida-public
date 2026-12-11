# Contributing

Read `apps/web/AGENTS.md` before web changes and the relevant bundled Next.js documentation. Use the Node/pnpm versions in `package.json` and install with the frozen lockfile.

Keep changes focused. Preserve existing uncommitted work. Use forward migrations; never edit an applied migration. Keep booking state, capacity changes, audit events and financial postings in the same transaction. Use `postLedgerEntry` with the caller's transaction, an explicit signed amount, an idempotency key and booking ownership. Do not update or delete immutable ledger or issued statement history to make a test pass.

Run unit tests without a database and meaningful integration tests in an isolated `fp_test_*` schema. Add regressions for changed concurrency, permissions, financial calculations or API contracts. Check TypeScript, lint and localization; use Playwright for altered user flows, keyboard access, mobile layout and CSP. The CI verification script is the source of truth for release checks.

Use the shared browser response/fetch helper and shared internal API proxy. Keep authentication cookies scoped, preserve cancellation signals, do not retry financial mutations automatically, and never trust incoming forwarded IPs without a controlled proxy. Log safe error classes and request IDs, never request bodies, document contents or credentials.

Follow `.editorconfig`. Avoid mass formatting unrelated files. Describe the resulting behavior, relevant checks and known limitations in pull requests.

Repository review ownership is assigned to `@Vuritch` in `.github/CODEOWNERS`; GitHub must grant that account write access. This is a private proprietary project (`UNLICENSED`), and dependencies retain their own licenses. Do not publish the repository or change its license through routine maintenance.
