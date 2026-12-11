# Latest project local dataset

The latest seed provides fictional data for Deliveries 1–4 and paid extra services. It keeps the approved language-only scheduling model and automatic operational completion with unresolved requirements. No named human Guides or new cancellation rules are introduced.

The dataset includes 60 tours (52 published, four draft, four archived), six categories, English/Arabic/German/Polish business content, three extra-service pricing types, and 96 Bookings for each active Partner account. Preserve existing login accounts, password hashes, OAuth accounts, two-factor data, sessions, linked company profiles and language settings if an authorized local reset switches the active schema.

The scenarios include drafts, submission/review/change requests, rejected and withdrawn requests, confirmed capacity, pending/applied/rejected amendments, document upload/removal/replacement during amendment review, hotel/room/document warnings, waivers, pickup assignments, full/partial cancellation, no-show, operational completion, independent financial review, collections, statements and disputes. All commercial FX rates and payment documents are explicitly fictional.

Run the seeder only against a freshly migrated, isolated local `fp_demo_*` or `fp_test_*` schema with the appropriate preserved/bootstrap accounts:

```powershell
$env:ALLOW_LOCAL_SAMPLE_SEED = 'true'
pnpm --filter @fourth-piramida/api db:seed:latest
```

The CLI suppresses email in its own process, takes the established database job lock, and refuses remote, production or ordinary application schemas. The default is 96 Bookings per active Partner; `SEED_BOOKINGS_PER_PARTNER` accepts 24–200. A completed rerun leaves existing fixture edits, accepted snapshots and finance history intact. A partly created dataset must be reviewed or replaced in another fresh schema; running the seeder cannot wipe existing business rows.

Historical rows are newly created, explicitly fictional fixtures. Their quote is calculated by the backend, and their original frozen requirements, voucher content, service interval, exception policy and capacity events are created together. The existing operational completion worker and finance services then produce completion, warnings, collections, reviews and immutable postings. They are never repairs of prior historical records.

The seeder does not change the active `DATABASE_URL` or automatically reset business data. Before a separately authorized schema switch, back up and verify the source, database and private storage, preserve login records, and retain the original schema for recovery. Store reset evidence outside Git.

Licensed destination photo fixtures live in `fixtures/tour-photos`. The production image excludes these files. `db:seed:latest` attaches the photos through the regular upload flow. For an existing local dataset, set `ALLOW_LOCAL_SAMPLE_SEED=true`, then run `pnpm --filter @fourth-piramida/api db:seed:photos` to attach covers to the demo tours. This additive command preserves existing covers and booking and financial history. Author, source and license information is in `apps/api/assets/tour-photo-credits.json`. The public credits page displays attribution for known photos referenced by a tour. Non-English tour titles use localized category and location identifiers. English titles retain descriptive itinerary names. Fixtures use the seed's Cairo calendar day, with language coverage for approximately 90 days and operating seasons for 180 days. An ordinary rerun preserves accepted dates and historical data.
