# Control colors

Use color to distinguish actions from selection throughout both workspaces.

| Role | Light theme | Dark theme |
| --- | --- | --- |
| Main action | Gold `#d4af37`, navy text | Gold `#d4af37`, navy text |
| Selected tab or filter | Navy `#0b1329`, white text | Raised navy `#1a2747`, gold text and gold inset border |
| Secondary action | Neutral or outlined | Neutral or outlined |
| Operational status and destructive action | Preserve semantic colors | Preserve semantic colors |

Use the shared `Button` default variant for main actions and `variant="selected"`
for selection toggles. Native main actions use `fp-primary-action`; native selected
controls use `fp-selected-control`. `AnimatedTabs` and `ScrollableTabs` provide
their own selected styling. Radix tab triggers use `fp-tab-trigger` with their
existing `data-state` attribute. Counter badges use `data-slot="tab-badge"`.

The role variables live in `apps/web/app/globals.css`. Avoid page-specific
navy/gold background overrides on these controls. Keep gold as an accent on light
surfaces: small gold text on white has insufficient contrast. A navy action on an
already gold marketing banner is an intentional inverse treatment.

Run `pnpm test:theme` for local PostgreSQL schema isolation, lint, localization,
types, production builds, rendered palette checks, and focused browser checks.
Use `--skip-build` only when reusing builds from the same production source.
