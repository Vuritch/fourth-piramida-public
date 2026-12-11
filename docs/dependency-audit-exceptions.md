# Dependency audit applicability

Updated 10 November 2026. Better Auth and its Prisma adapter are pinned to 1.7.7 in the API and web packages. The transitive `qs` package is pinned to 6.16.1.

The previous two Better Auth exceptions have been removed from `package.json` and `pnpm-workspace.yaml` after installing the patched release:

- [GHSA-965c-763c-88jm](https://github.com/advisories/GHSA-965c-763c-88jm) requires Magic Link together with OAuth. `apps/api/src/auth.ts` does not register Magic Link.
- [GHSA-r4xp-prcw-77qf](https://github.com/advisories/GHSA-r4xp-prcw-77qf) requires OAuth Proxy. This application does not register OAuth Proxy.

The application still registers `twoFactor` only and uses its atomic custom authentication rate limiter. The new versions also address the bundled Drizzle-adapter advisory and the `qs` comma-serialization advisory. Verify the resolved lockfile using `pnpm audit --json`; no advisory IDs are suppressed.

Deploy API and web together. Restart pending authentication/linking flows after the upgrade because the corrected token-purpose isolation rejects pre-upgrade state. No user/account reset is required. Run authentication, MFA, recovery and access regressions when updating these packages or adding authentication plugins.
