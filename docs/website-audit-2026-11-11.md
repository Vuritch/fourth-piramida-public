# Website audit — 11 November 2026

The current checkout needs four fixes before a production rollout. Two affect month-end settlement, one allows sign-in redirects to leave the website, and one allows an operational CSV export to contain financial data without the corresponding export grant. The audit used the working tree based on `84e48d3`, including the newer local changes. All checks used synthetic local data.

## Release blockers

### 1. Month-end transfers can clear the wrong Finance entry

The monthly worker chooses outstanding sources by their posting month and stores each source-to-transfer link. The due projection ignores that link and allocates the transfer as an ordinary negative movement, in recording order. A backdated debit can therefore remain open after the worker creates a settlement for that month. The existing settlement prevents another close for the same month and currency.

**Reproduced:** I recorded a $40 February debit before a backdated $100 January debit. The worker moved $100 to Wallet, reported one settlement and zero failures, then showed the remaining $40 under January. Running it again in March and April left the same pending amount. This uses backdated entries recorded before the affected periods close. A separate probe confirmed that the database correctly rejects new postings backdated into a closed period.

**Change:** Consume the exact outstanding source from `monthly_finance_sources` when replaying a monthly transfer. Apply the same rule during incremental updates and projection rebuilds. Flag any amount that remains in an already-settled month for explicit reconciliation. Verify the per-source allocation and month totals alongside the Wallet journal. Existing settlements with this symptom need a read-only reconciliation before any corrective postings. [Monthly worker](../apps/api/src/modules/finance/monthly-finance.service.ts) · [Due projection](../apps/api/src/modules/finance/partner-payment-terms.service.ts) · [Reproduction](../test-results/full-website-audit-20261111/targeted-probes.json)

### 2. Wallet can show a Finance debt after it has been paid

The eligibility calculation groups movements without a booking by their own entry IDs. A monthly debit and its transfer can land in separate groups even when an explicit source link exists. Finance nets the two movements to zero while Wallet treats the original debit as a remaining blocker.

**Reproduced:** A company started with $200 in Wallet and $100 in company-level Finance debt. Closing the month left $100 in Wallet, $0 in Finance, and $0 overdue. The Wallet API still returned `blockingDebt: 100.00`. This can block moving or withdrawing eligible Finance credit later because the guard relies on this field.

**Change:** Join the monthly source link into the Wallet eligibility grouping and share the allocation rule with the due calculation. Cover booking-linked and company-level entries, partial payments, existing settlements, and native currencies. [Wallet eligibility SQL](../apps/api/src/modules/wallet/wallet-finance.ts) · [Reproduction](../test-results/full-website-audit-20261111/targeted-probes.json)

### 3. Sign-in links can send a signed-in user to an external site

The server and client sign-in paths use a slash-prefix check. A path starting with `/\` passes that check and Chromium treats it as an external destination. Duplicate query keys also reach code that assumes a string. A malformed encoded tour code reaches an unchecked `decodeURIComponent`.

**Reproduced:** Signed-in Partner visits to both Login and Two-Factor attempted navigation to `http://example.invalid/audit`. Playwright intercepted the navigation before an external request went out. A duplicate `redirect` parameter and a malformed tour code both replaced the login screen with the generic recovery page, while the document still returned HTTP 200.

**Change:** Reuse `safeApplicationLink` across the server and client authentication paths. Normalize query values to a single string, validate the decoded tour segment, and fall back to the correct workspace. Cover valid deep links, malformed encoding, backslashes, control characters and repeated parameters. [Login](../apps/web/app/(auth)/login/page.tsx) · [Two-Factor](../apps/web/app/(auth)/two-factor/page.tsx) · [Shared validator](../apps/web/lib/safe-navigation.ts) · [Browser reproduction](../test-results/full-website-audit-20261111/auth-redirect-browser.json)

### 4. Operational report exports can include restricted Finance totals

The CSV endpoint accepts either export capability. It then uses view permissions to choose which sections to include. An employee can have operational export and financial view while the owner has withheld financial export.

**Reproduced:** A platform staff account with `reports.export` and `financial_reports.view` received an HTTP 200 CSV with the company's $87.34 closing balance. A finance viewer with neither export permission received 403. This is a permission boundary within the user's authorized workspace.

**Change:** Apply section-level export permissions when producing the CSV. Keep the UI aligned with the server and test the separate combinations of operational, financial and collection access. [Permission policy](../packages/access/src/policy.ts) · [Report data and CSV](../apps/api/src/modules/reports/report.service.ts) · [Reproduction](../test-results/full-website-audit-20261111/targeted-probes.json)

## Other defects and usability findings

| Priority and area | Evidence and user impact | Recommended change |
| --- | --- | --- |
| P2 · Partner directory selection | I selected one company on page one. After switching to page two the footer still said `1 agencies selected`, and Export selected downloaded a header-only file. The select-all checkbox also compares the number of selections to the current page length. | Export authorized selected IDs through the server, or limit selection to the current page and clear it on navigation. Make the displayed count reflect the records the action will use. [Directory](../apps/web/components/partner-management.tsx) · [Browser reproduction](../test-results/full-website-audit-20261111/browser-probes.json) |
| P2 · CSV text handling | The Pickup export returned a quoted but unescaped ` =1+1` hotel field. Source review found the same whitespace edge in Statement CSV and no formula-prefix protection in Partner Companies CSV. Spreadsheet applications can interpret formula-like cells. | Share the whitespace-aware text-cell encoding already used by Finance/Reports. Keep signed numeric amounts numeric and verify guest, hotel, company and note fields. [Pickup manifest](../apps/api/src/modules/bookings/booking-pickup-assignment.service.ts) · [Statement CSV](../apps/web/components/statement-workspace.tsx) · [Reproduction](../test-results/full-website-audit-20261111/targeted-probes.json) |
| P2 · Statement bulk data and export consistency | A `statements.view` account could request the whole statement JSON while the PDF endpoint correctly returned 403. The normal paged view remains scoped, and a foreign Partner got 404. The browser CSV reads full JSON and calculates its closing balance from the previously selected state while reading correction metadata from the new response. A reconciliation during export can make those fields disagree. | Make paged detail the normal read contract and move CSV to an authorized server endpoint using one statement snapshot. Keep view, full download and PDF behavior consistent with the configured roles. [Statement routes](../apps/api/src/modules/finance/partner-statement.routes.ts) · [Browser export](../apps/web/components/statement-workspace.tsx) |
| P2 · Public catalog accessibility | Axe found two unnamed comboboxes at 320 px in Arabic RTL, in light and dark theme. The destination and sort controls use visible text outside the actual trigger without a programmatic label. | Wire translated `aria-label` or `aria-labelledby` to the trigger for destination, sort and the expanded duration filter. Verify keyboard access and a screen reader announcement. [Catalog](../apps/web/components/public-trips-catalog.tsx) · [Dark-mode evidence](../test-results/full-website-audit-20261111/dark-and-asset-check.json) |
| P2 · Finance keyboard controls | Axe found focusable controls inside clickable Finance rows in light and dark Arabic RTL. A user can tab into a control nested in another element presented as a button. | Give each row a distinct primary link or button and render secondary actions as sibling controls. Test tab order, Enter and Space. [Finance rows](../apps/web/components/finance-workspace.tsx) · [Dark-mode evidence](../test-results/full-website-audit-20261111/dark-and-asset-check.json) |
| P2 · Color contrast | Axe measured Bookings collection text at 3.84:1 and its helper text at 3.11:1 on white. Partner Wallet included white text on green at 3.65:1. Public catalog gold text on a pale gold background measured 4.25:1. These examples need 4.5:1 for normal text. | Keep the navy/gold palette and use darker semantic text and action colors on light surfaces. Add contrast checks for status, table and action tokens in both themes. [Bookings](../apps/web/components/booking-table.tsx) · [Wallet](../apps/web/components/wallet-workspace.tsx) · [Browser findings](../test-results/full-website-audit-20261111/browser-probes.json) |
| P3 · Report links and CSV parity | The Reports workspace initializes its own 30-day range and ignores `from`/`to` in the page URL. The API date filter works when called directly. The CSV contains filter metadata and ledger sections but omits the pending financial review count shown on screen. | Make applied filters linkable and preserve them on refresh. Include the authorized pending count and keep export controls tied to the currently displayed filter. [Report workspace](../apps/web/components/report-workspace.tsx) · [Report CSV](../apps/api/src/modules/reports/report.service.ts) |
| P3 · Readiness search shortcut | Global Search still lists a dedicated Readiness destination. That route now redirects to the default Bookings view, so the shortcut does not focus any readiness action. | Point the result to a real readiness filter or update its title and destination to reflect the unified Bookings workflow. [Search destinations](../packages/access/src/search.ts) · [Readiness redirect](../apps/web/app/(workspace)/readiness/page.tsx) |
| P3 · Chat reaction toolbar | Two browser runs failed the same interaction. The toolbar closes after selecting an emoji, then reopens with the pointer still in place. An instrumented run confirmed the toolbar was open and focusable 500 ms after selection. The reaction persisted, and the subsequent reply and mobile flows completed in that instrumented run. | Preserve the dismissed state until the pointer actually leaves the stable message region or the user deliberately opens the controls. Cover the layout change when the reaction badge appears. [Chat toolbar](../apps/web/components/chat-provider.tsx) · [Instrumented browser log](../test-results/full-website-audit-20261111/chat-toolbar/browser.log) |

## Performance and capacity findings

1. **The Partner header runs a full Finance eligibility calculation.** The closed Wallet button calls the same summary as the Wallet workspace. Its SQL groups the full company ledger per relevant currency. `EXPLAIN ANALYZE` took 1.41 seconds for one USD calculation and visited the fixture's 100,001 ledger rows. Repeated Wallet summary requests on other Partner pages took hundreds of milliseconds, including one at 1.19 seconds. Give the header a small balance/count response and defer eligibility until a user opens the relevant detail. Maintain a durable projection for detailed eligibility where volume warrants it. Keep outgoing transaction checks authoritative. [Header](../apps/web/components/navbar-wallet-button.tsx) · [Wallet summary](../apps/api/src/modules/wallet/wallet-read.ts) · [Query plan](../test-results/full-website-audit-20261111/wallet-eligibility-explain.json)
2. **Startup and fallback refreshes multiply work.** Admin Bookings made 14 API calls during a cold load, excluding the stream. The list and summary each ran twice, and Wallet review counts ran once per queue type at mount and again after the initial sync. In the settled 35-second idle run, there were two wallet warning GETs, two presence POSTs and one access-context GET. A second run during concurrent browser activity also made five booking list/summary pairs. The latter result needs a repeat with live-stream state instrumentation before attributing it to a single cause. Share startup requests, batch the Wallet review counts, distinguish initial sync from actual data changes and refresh the warning summary on targeted events with a fallback. Preserve permission-revocation checks and reconnect reconciliation. [Booking refresh](../apps/web/components/booking-table.tsx) · [Live sync](../apps/web/components/live-notifications.tsx) · [Steady idle evidence](../test-results/full-website-audit-20261111/idle-requests.json)
3. **Mobile hydration remains heavy.** The tested workspaces transferred hundreds of kilobytes of cold JavaScript. Admin Overview and Partner Overview reached largest contentful paint around 9.8 and 9.4 seconds on the throttled profile. Partner Tours reached about 8.7 seconds. Several screens recorded a single browser task longer than one second. Prioritize the first visible data, defer editors and inactive tabs, and keep the shared shell small. Test click responsiveness after the first data load so a visible header alone cannot pass the performance check. [Browser timings](../test-results/full-website-audit-20261111/page-metrics.json)
4. **Mobile Login fetches a hidden desktop image.** At 320 px, a decorative 2,000-pixel external JPEG transferred about 704 KB. Login, Two-Factor and Reset Password use the same image. Serve a responsive local asset or a desktop-only image source that the mobile browser does not request. Confirm that mobile authentication makes no decorative image request and remains usable when external images are blocked. [Login source](../apps/web/app/(auth)/login/page.tsx) · [Network evidence](../test-results/full-website-audit-20261111/dark-and-asset-check.json)
5. **Reports grows with the full selected range.** Reports returned a 2.2 KB response for 10,000 bookings, but needed about 435 ms through the web proxy, compared with 70 ms for an empty range in single local observations. It loops through 500 booking rows at a time and loads cancellation history for each batch. Aggregates also run on separate snapshots, so totals can disagree during concurrent edits. Aggregate operational status in PostgreSQL with the cancellation state accounted for, use a consistent snapshot, and abort superseded browser requests. A longer range should keep cost predictable across multiple companies. [Report service](../apps/api/src/modules/reports/report.service.ts) · [Volume comparison](../test-results/full-website-audit-20261111/browser-probes.json)
6. **Exports have uneven memory and time limits.** A 25-row statement response was 10,133 bytes and full detail was 668,152 bytes in the same fixture. CSV constructs the complete document in the browser. Audit export has a 10,000-event limit but builds all CSV lines before sending the first one, within a 120-second transaction and a default 30-second web proxy deadline. Under volume, a slow export can exhaust the proxy deadline before it emits data. Use the existing streamed Finance export pattern with a stable snapshot, cancellation, backpressure and separate admission limits. Test interrupted downloads and complete totals. [Statement export](../apps/web/components/statement-workspace.tsx) · [Audit export](../apps/api/src/modules/audit/audit-center.service.ts) · [Proxy deadline](../apps/web/lib/internal-api-proxy.ts)
7. **Broad search remains a load-sensitive path.** The ten-client API burst produced a 2.46-second slowest sample among ten guest-name searches. This benchmark is too small for a production percentile. The exact booking-reference fast path from the earlier fix remains distinct. Observe broad matches on large tenants, avoid launching stale requests while typing and measure concurrent usage on the target VPS. [Benchmark](../test-results/full-website-audit-20261111/benchmark-original.json)

### Earlier fixes checked again

- Bookings returned a bounded response of about 50 KB with a 100,001-entry ledger in the same test company. The earlier full-ledger response was tens of megabytes per page.
- Chat returned about 29 KB for the 50-conversation inbox with 50,000 historical messages. The separate unread endpoint returned 28 bytes. Existing paging, scoped file access and the maintained message reconciliation tests were also exercised.
- The public catalog kept a bounded first page with 1,000 products. The isolated public catalog regression passed pagination, filtering, unpublished and restricted tour exclusions. Its shared-suite fixture assumes the catalog contains only its own seed rows.
- Statement row paging stayed bounded. The bulk export path is still a separate scaling concern. Closed-period posting protection remained in effect in the Finance probe.
- The 80,000 storage rows exercised accounting metadata, and the browser fixture used 20 actual public photos. The test did not simulate 80,000 file reads, production scanning, backup throughput or sustained VPS traffic.

## Verification method

The run used local PostgreSQL, production builds of the API and Next app, and headless Chromium. The larger fixture contained 1,000 products, 10,000 bookings, 100,001 ledger entries, 251 companies, 50,000 chat messages, 201 statements, 200 disputes and 80,000 upload accounting records. The test runner used owned disposable schemas and loopback services. Jobs, live FX, external mail and production scanning were outside the browser timing setup.

There were 64 desktop route or tab variants and 14 representative mobile variants. Each received a fresh browser-context navigation and a reload. The mobile pass used 390 × 844, 4× Chromium CPU throttling, 1.6 Mbit/s download and 100 ms network latency. Selected accessibility checks also used 320 px, Arabic RTL, and an explicit dark preference. These are local observations. The observation window includes time to wait for requests and sample rendering. Several browser and regression processes ran on the same machine. LCP can describe a heading or skeleton before data is usable. Timing rows with pending requests or redirects need special care. This audit did not establish VPS capacity, real-user percentiles or full accessibility conformance.

## Desktop route coverage

The numbers are seconds for the observation window and cold LCP, plus KiB of cold encoded transfer. API counts exclude the persistent stream. A rendered screen can still have action-level findings in this report. An authentication guard or compatibility redirect counts as a visit. Valid setup links and mutations were exercised through targeted tests when available.

### Platform workspace (23)

| Route | HTTP | Cold window (s) | Warm window (s) | Cold LCP (s) | Cold KiB | API calls | Observed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `/` | 200 | 2.72 | 1.95 | 2.03 | 1078 | 13 | Rendered |
| `/approvals` | 200 | 2.03 | 1.95 | 0.58 | 725 | 14 | Rendered |
| `/audit` | 200 | 2.42 | 3.08 | 1.01 | 650 | 14 | Rendered |
| `/booking-tags` | 200 | 2.10 | 2.23 | 0.57 | 558 | 10 | Rendered |
| `/bookings` | 200 | 2.65 | 2.13 | 1.13 | 813 | 14 | Rendered |
| `/chat` | 200 | 1.84 | 1.89 | 0.54 | 606 | 9 | Rendered |
| `/disputes` | 200 | 2.11 | 2.25 | 1.02 | 663 | 11 | Rendered |
| `/email-center` | 200 | 2.13 | 1.98 | 0.99 | 568 | 11 | Rendered |
| `/finance` | 200 | 2.42 | 2.07 | 0.75 | 650 | 13 | Rendered |
| `/notifications` | 200 | 1.79 | 2.30 | 0.85 | 568 | 12 | Rendered |
| `/partner-groups` | 200 | 2.29 | 2.07 | 1.00 | 586 | 11 | Rendered |
| `/partners` | 200 | 2.49 | 2.22 | 1.65 | 603 | 10 | Rendered |
| `/partners/[partnerId]` | 200 | 1.94 | 1.90 | 0.90 | 583 | 12 | Rendered |
| `/pickups` | 200 | 1.63 | 12.89 | 0.54 | 784 | 15 | Redirected to /bookings with pending navigation requests |
| `/products` | 200 | 2.32 | 1.92 | 1.04 | 611 | 11 | Rendered |
| `/products/[productId]` | 200 | 13.22 | 13.11 | 1.14 | 761 | 19 | Redirected to /products with pending navigation requests |
| `/readiness` | 200 | 13.26 | 13.11 | 1.02 | 842 | 19 | Redirected to /bookings with pending navigation requests |
| `/reports` | 200 | 2.15 | 2.03 | 0.96 | 571 | 11 | Rendered |
| `/search` | 200 | 1.73 | 2.08 | 0.76 | 555 | 9 | Rendered |
| `/settings` | 200 | 2.25 | 1.57 | 0.96 | 566 | 9 | Rendered |
| `/statements` | 200 | 2.15 | 2.02 | 0.53 | 647 | 9 | Rendered |
| `/team` | 200 | 1.69 | 1.47 | 0.58 | 595 | 11 | Rendered |
| `/wallets` | 200 | 1.87 | 1.68 | 0.73 | 604 | 13 | Rendered |

### Partner workspace (13)

| Route | HTTP | Cold window (s) | Warm window (s) | Cold LCP (s) | Cold KiB | API calls | Observed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `/partner` | 200 | 3.16 | 2.91 | 2.05 | 1066 | 12 | Rendered |
| `/partner/bookings` | 200 | 4.04 | 3.65 | 0.93 | 800 | 11 | Rendered |
| `/partner/chat` | 200 | 4.03 | 3.48 | 1.16 | 661 | 19 | Rendered |
| `/partner/disputes` | 200 | 3.02 | 2.86 | 0.49 | 656 | 8 | Rendered |
| `/partner/finance` | 200 | 5.15 | 3.17 | 0.50 | 649 | 14 | Rendered |
| `/partner/notifications` | 200 | 2.80 | 2.94 | 0.75 | 564 | 9 | Rendered |
| `/partner/products` | 200 | 3.06 | 2.79 | 1.35 | 1169 | 10 | Rendered |
| `/partner/reports` | 200 | 2.75 | 3.16 | 0.82 | 561 | 8 | Rendered |
| `/partner/search` | 200 | 2.80 | 2.96 | 0.75 | 558 | 7 | Rendered |
| `/partner/settings` | 200 | 3.07 | 3.27 | 0.90 | 644 | 8 | Rendered |
| `/partner/statements` | 200 | 3.15 | 2.79 | 0.52 | 634 | 7 | Rendered |
| `/partner/team` | 200 | 3.13 | 3.14 | 0.61 | 586 | 8 | Rendered |
| `/partner/wallet` | 200 | 4.06 | 3.09 | 2.32 | 601 | 11 | Rendered |

### Public and authentication (16)

| Route | HTTP | Cold window (s) | Warm window (s) | Cold LCP (s) | Cold KiB | API calls | Observed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `/accept-invitation` | 200 | 1.18 | 1.17 | 0.17 | 438 | 0 | Missing token. Invitation unavailable screen |
| `/access-denied` | 200 | 1.22 | 1.16 | 0.21 | 420 | 0 | Access recovery screen |
| `/account-setup` | 200 | 1.13 | 1.09 | 0.76 | 1157 | 1 | Redirected to /login |
| `/complete-profile` | 200 | 1.24 | 1.12 | 0.29 | 469 | 1 | Anonymous entry form |
| `/explore` | 200 | 1.83 | 1.25 | 1.23 | 860 | 0 | Rendered |
| `/explore/trips` | 200 | 1.23 | 1.48 | 0.75 | 1371 | 1 | Rendered |
| `/explore/trips/[code]` | 200 | 1.24 | 1.11 | 0.73 | 1328 | 1 | Rendered |
| `/forgot-password` | 200 | 1.13 | 1.10 | 0.20 | 1157 | 1 | Redirected to /login |
| `/login` | 200 | 1.52 | 1.07 | 0.64 | 1135 | 1 | Rendered |
| `/photo-credits` | 200 | 1.40 | 1.10 | 0.23 | 1016 | 0 | Rendered |
| `/register` | 200 | 1.51 | 1.15 | 0.63 | 1002 | 1 | Rendered |
| `/reset-password` | 200 | 1.57 | 1.07 | 0.69 | 1127 | 0 | Reset entry without a valid token |
| `/security-setup` | 200 | 1.23 | 1.11 | 0.79 | 1219 | 1 | Redirected to /login |
| `/staff-invitation` | 200 | 1.28 | 1.10 | 0.36 | 435 | 1 | Missing token. Expected validation response |
| `/two-factor` | 200 | 1.56 | 1.14 | 0.76 | 1175 | 0 | Challenge entry without an active challenge |
| `/verify/voucher` | 200 | 1.19 | 1.09 | 0.32 | 385 | 0 | Empty-token verification screen |

### Additional desktop scenarios

The deep-linked booking had no frozen commercial snapshot. The detail rendered, but price and extras returned 409. The price call ran twice. The report URL with date filters still used the default UI date range, which is recorded as a finding above.

| Scenario | HTTP | Cold window (s) | Warm window (s) | Cold LCP (s) | Cold KiB | API calls | Observed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `/settings?tab=security` | 200 | 2.08 | 1.80 | 0.92 | 631 | 10 | Rendered |
| `/settings?tab=finance` | 200 | 1.85 | 2.02 | 0.94 | 617 | 12 | Rendered |
| `/settings?tab=localization` | 200 | 2.02 | 1.92 | 1.02 | 770 | 10 | Rendered |
| `/settings?tab=notifications` | 200 | 1.94 | 1.73 | 0.88 | 571 | 10 | Rendered |
| `/settings?tab=system` | 200 | 1.88 | 1.74 | 0.95 | 586 | 11 | Rendered |
| `/partner/settings?tab=finance` | 200 | 3.40 | 3.36 | 0.90 | 646 | 9 | Rendered |
| `/partner/settings?tab=security` | 200 | 2.94 | 2.89 | 0.90 | 648 | 10 | Rendered |
| `/partner/settings?tab=notifications` | 200 | 2.79 | 3.02 | 0.83 | 647 | 9 | Rendered |
| `/partner/settings?tab=preferences` | 200 | 3.43 | 3.48 | 0.93 | 644 | 8 | Rendered |
| `/statements?statementId=<fixture>` | 200 | 2.74 | 2.85 | 1.28 | 667 | 13 | Rendered |
| `/bookings?bookingId=<fixture>` | 200 | 2.81 | 3.06 | 1.98 | 849 | 27 | 6 failed HTTP or script events |
| `/reports?from=2027-01-01&to=2027-03-31` | 200 | 1.95 | 1.81 | 0.98 | 568 | 10 | Rendered |

## Throttled mobile coverage

Cold API calls can still be in progress. In particular, the long warm Bookings observation still had four pending requests and should be repeated with a specific data-ready assertion. No viewport-wide overflow was recorded in the mobile sweep.

| Route | Cold window (s) | Warm window (s) | Cold LCP (s) | Longest cold browser task (s) | Cold KiB | Cold JS KiB | API calls | Pending cold/warm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `/` | 10.40 | 7.55 | 9.77 | 1.12 | 611 | 387 | 12 | 0/0 |
| `/bookings` | 8.19 | 25.45 | 4.00 | 1.34 | 694 | 523 | 8 | 4/4 |
| `/finance` | 9.74 | 7.26 | 2.08 | 1.60 | 649 | 463 | 13 | 0/0 |
| `/products` | 8.83 | 7.30 | 2.05 | 1.57 | 718 | 403 | 11 | 0/2 |
| `/explore/trips` | 7.58 | 4.66 | 4.05 | 1.26 | 813 | 318 | 0 | 0/0 |
| `/partner` | 10.13 | 7.91 | 9.41 | 0.81 | 593 | 390 | 11 | 0/0 |
| `/partner/products` | 10.68 | 4.32 | 8.69 | 1.66 | 716 | 394 | 10 | 0/0 |
| `/partner/bookings` | 8.13 | 5.19 | 1.83 | 0.85 | 796 | 524 | 10 | 0/2 |
| `/approvals` | 6.76 | 3.50 | 1.39 | 0.28 | 721 | 464 | 13 | 0/0 |
| `/chat` | 5.57 | 3.35 | 1.34 | 0.35 | 606 | 376 | 9 | 0/0 |
| `/statements` | 7.71 | 5.07 | 1.43 | 1.33 | 638 | 458 | 9 | 0/0 |
| `/reports` | 6.38 | 4.70 | 1.83 | 0.40 | 567 | 385 | 10 | 0/4 |
| `/partner/chat` | 8.47 | 5.63 | 6.36 | 0.48 | 658 | 378 | 16 | 0/0 |
| `/partner/wallet` | 5.65 | 3.44 | 4.76 | 0.35 | 599 | 425 | 10 | 0/0 |

The API process reached about 478 MiB RSS during the sweep. This excludes Next and Chromium memory. The concurrent API benchmark issued 100 requests, with 90 successful and ten HTTP 404 responses from its outdated approval endpoint. The browser Approval Queue and its current APIs loaded. The raw endpoint timings are useful for workload comparison, with only ten samples per route.

## Regression results

| Check | Result |
| --- | --- |
| Production build, TypeScript, lint, localization, Prisma schema and API contract scan | Passed. The localization audit checked 302 components and pages with zero untranslated code findings. |
| API unit tests | 287 of 287 passed. |
| Full API integration run | 640 of 642 passed across 135 selected files. Two failures are explained below. |
| Finance review and monthly Finance browser tests | 11 of 11 passed. Includes review approval and retry, missing FX, role limits, selected agency, UTC period guidance and Arabic mobile dark mode. |
| Chat, storage and performance browser tests | 10 of 11 passed. The two-browser test failed on the reaction toolbar in the full run and in an isolated rerun. The instrumented run captured the reopen and finished the remaining flow. |
| Broader workflows browser sample | 28 of 43 passed. Included authentication, approvals, product uploads, booking and directory paging, partner catalog, group tooling and pricing. |
| Legacy Finance workspaces browser suite | 10 of 19 passed. The suite covered Finance, Statements and Disputes. It still needs a refresh against the current interaction paths before it can provide a clean release signal. |

The shared public catalog test expected only its 205 seeded records and counted 291 in the shared schema. It passed on its own in a fresh schema. The operational paging test searched for a January transfer without specifying a date range. Its earlier booking, pickup, catalog and messaging assertions completed before that failure. A separate probe reproduced zero matches under the current-month default and one correctly reversed transfer with `period=ALL`. [Full integration log](../test-results/full-website-audit-20261111/integration-all.log) · [Isolated public test](../test-results/full-website-audit-20261111/integration-public-isolated.log) · [Historical transfer control](../test-results/full-website-audit-20261111/targeted-probes.json)

Several broader browser failures reached outdated selectors or fixtures. Examples include a Bookings test intercepting the retired list URL, a group pagination assertion that missed the bidi markers around an otherwise correct range, an approval test targeting the wrong test port, and Finance tests looking for earlier labels. The Bookings contrast failure and Chat toolbar reopen are verified product issues. Other failed scenarios remain evidence gaps until their fixtures and interactions are retested. The browser runs also covered valid login and recovery, tenant-safe access, booking changes and cancellation, private file upload and PDF download, finance corrections, due projection rebuilds, notification delivery, email logic, localization and staff policy through complementary API checks. [Broader browser log](../test-results/full-website-audit-20261111/browser-flows.log) · [Legacy Finance browser log](../test-results/full-website-audit-20261111/finance-legacy/browser.log) · [Focused Chat browser log](../test-results/full-website-audit-20261111/chat-focused/browser.log)

The audit added this report and local test evidence. All 1,388 audited source hashes matched. The 51 audit schema names found in the evidence were absent from PostgreSQL at cleanup, and the audit ports were closed. [Cleanup and integrity check](../test-results/full-website-audit-20261111/final-verification.json)

## Recommended fix order

1. Correct the monthly source allocation in both projections and add reconciliation tests around real Wallet and Finance totals. Fix the shared sign-in redirect validation and report export permissions in the same release.
2. Remove full-ledger eligibility from the workspace header and coalesce the startup refreshes. Validate the slow mobile paths on the current server plan before sizing any infrastructure change.
3. Make selected and bulk exports consistent, stream the large downloads, and correct the keyboard labels, contrast and Chat toolbar behavior.
4. Bring the browser and integration fixtures up to date with the actual API routes, period defaults and controls. Keep the genuine interaction and accessibility assertions. Repeat the release gate on a clean reviewed snapshot, then rehearse mixed traffic, uploads, scanner throughput, backups and restoration on the intended VPS.

