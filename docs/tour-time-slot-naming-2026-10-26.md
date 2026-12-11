# Tour Time Slot terminology update

Applied on 26 October 2026.

## User-facing changes

The built-in labels “Departure,” “Departure time,” and “Departure Time” now use **Tour Time Slot**. Plural labels use **Tour Time Slots**. Calendar dates use **Tour Date** where a date is intended.

The update covers Admin, Admin staff, Partner Admin, Partner staff, guide tools, and public pages:

- Tour creation and editing, availability, schedules, time slot moves, and guide assignments.
- Booking creation, editing, changes, cancellation, requirements, and operational readiness.
- Dashboards, calendars, lists, search, reports, exports, and audit field labels.
- Validation messages, errors, empty states, help text, notifications, email copy, and booking vouchers.
- English source copy and Arabic, Polish, and German built-in translations.

## Existing installations

Older saved interface translations and notification templates resolve to the new terminology. Current administrator translation overrides retain precedence. Translation normalization runs before business values are inserted, so company, tour, and traveler names retain their original spelling.

Internal database columns, API fields, enum values, and existing record identifiers remain compatible. This change does not require a business-data migration.

## Verification

- 37 selected API unit tests passed, including terminology aliases, template translation, validation, documents, and email rendering.
- 46 selected component and browser test records passed.
- 1 database integration test passed for historical translations, current overrides, historical notifications, and PDF labels. It has its own isolated schema in the integration test manifest.
- 48 Chromium end-to-end tests passed for Admin and Partner approval, document, notification, voucher-download, and workspace regressions.
- API and web production builds, type checks, lint, and localization checks passed.
- Localization audit checked 280 components/pages and reported 0 untranslated code findings.
- English, Arabic, Polish, and German sample vouchers were rendered and visually checked.

Tests used an owned local test schema. Its records and registered local document files were cleaned up. The compatibility integration test creates and drops its own schema.

Evidence is retained in `artifacts/tour-time-slot-2026-10-26/`. These are targeted regression checks for this terminology update, not a claim that every unrelated application scenario was retested.
