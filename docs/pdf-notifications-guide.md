# Booking PDFs, statement PDFs and live notifications

## Customer booking voucher

1. Sign in as a partner and open **Reservations Desk** (`/partner/bookings`). Admins use **Reservations Desk** (`/bookings`).
2. Find a **confirmed** reservation. On desktop, hover the document download icon in its action row; its label is **Download voucher**. On a phone, tap **Download voucher** on the reservation card.
3. Choose **Document language**, then tap **Download voucher**. The button displays **Preparing PDF...** while the document is generated.
4. Open the downloaded PDF. Check the tour title, official booking reference, status, service date, tour start time, pickup hotel, assigned pickup time, guest name/counts, selected extras and public instructions.
5. Send the downloaded **file** to the customer using your usual WhatsApp/email workflow. The customer can save it on their phone and open it without a Fourth Piramida account. They can show the reference to pickup/admission staff, who can search the reservation in their workspace.

The PDF uses a navy/white/gold design with large tour and reference text, separate date/location cards, embedded fonts and searchable text. English, German and Polish document text, and Arabic with right-to-left layout, cover the four currently enabled languages. Published translations in the selected language override the stock document labels. Default-language UI fallback copy cannot override these German/Polish/Arabic defaults. Saved public tour translations are used for the tour title/instructions; missing translated instructions fall back to saved source-language instructions. Selected extras and free-text operational instructions retain their saved wording.

The application prepares the PDF through an authenticated JSON POST, then hands its file request to the browser or download manager. It no longer fetches PDF bytes into the popup: extensions that capture attachments cannot leave it validating an empty body after saving a file. The prepared bytes are checked server-side, preparation errors remain in the popup, and duplicate clicks are blocked while preparing. The popup closes when the prepared download is handed off. Refresh Reservations Desk, open a confirmed booking's **Download voucher** popup, select **Deutsch · German** or **Polski · Polish**, and download again. Previously downloaded files are unchanged. An English title on a legacy booking means no translated title was frozen for that booking; editing today's product does not rewrite old booking snapshots.

Tour and pickup times have separate, larger time blocks. Egyptian local-time text replaces the technical timezone identifier. An unconfirmed meeting point has an amber card and one clear instruction to contact the agency, without repeating the same message.

Pending reservations do not offer a confirmation voucher. Downloading a cancelled or no-show booking shows a prominent warning; completed trips are marked as completed records. The voucher is a booking confirmation, not a payment receipt. Internal B2B/settlement prices, margins, identity numbers, dates of birth, room numbers, lead contact details and internal staff notes are excluded. The agency's contact phone is included when configured. The **Partner & Passenger Visible Instructions** entered in Pickup Dispatch are included.

If pickup time is missing, the PDF asks the customer to obtain it from their agency and explicitly distinguishes it from the tour start time. If the exact meeting point is absent, the PDF asks them to confirm it. After an amendment, cancellation, or pickup change, download and send the latest version; previously downloaded files remain unchanged.

## Partner statement PDF

1. Partners open **Periodic Statements** (`/partner/statements`). Admins open **Periodic Statements** (`/statements`) and select the agency.
2. Open the relevant statement period.
3. Tap **Download PDF**, choose the language, and download. **Export CSV** remains available beside it.
4. Check the agency, statement reference/status, UTC accounting period, currency, opening/closing balances and saved transaction lines.

Statements are private agency accounting documents. Positive balances mean the agency owes Fourth Piramida; negative balances mean Fourth Piramida owes the agency. Long statements repeat their table header on subsequent pages and include page numbers. Existing audited reconciliations show both the originally issued closing balance and corrected balance, with the saved correction reason/date. The original statement lines and history are preserved.

Admin previews of prepared statements carry **Draft - not issued**. Partners cannot download prepared/voided statements or another agency's statement. Exports above 10,000 saved lines return a clear message directing the user to CSV.

## Live notification checks

1. Open an admin session in one browser and a partner session in another browser or private window. Keep both workspaces open.
2. Submit a reservation from the partner account. The admin's bell/inbox should update promptly for the saved submission event.
3. Confirm the reservation from the admin account. The partner receives the saved confirmation notification without refreshing the page. A small, dismissible toast offers a link to the related record; there is no sound.
4. Open **Activity & Alerts** (`/notifications`) or **Notifications** (`/partner/notifications`). Open a second tab for the same account. Mark a notification as read or archive it in one tab and check the other tab updates.
5. In an inbox with more than 50 notifications, tap **Load more**, then generate another notification. The loaded pages and current filters remain available during the refresh.
6. Disconnect and reconnect the browser briefly. The stream reconnects and reloads saved inbox state, including changes made while disconnected.
7. To test fallback specifically, block `/api/notifications/stream` in browser developer tools, leaving ordinary `/api/notifications` requests available, and reload. Generate a notification. The bell polls around every 30-40 seconds and the inbox around every 35 seconds. Repeated failures increase the delay up to five minutes. Remove the block and reload to restore streaming.
8. Mute a notification category in **Notification preferences**. Existing category preferences continue to determine which events create notifications.

These are live **in-app** notifications while the workspace is open. They do not introduce browser push notifications, automatic PDF sending, or notifications after the browser is closed. The existing email notification workflow is separate.

### Statement lifecycle recipients and destinations

Each saved lifecycle event creates at most one in-app notice per eligible recipient.
The event ID is the deduplication key, so retrying that event cannot create another
card, while a later resolution remains a separate notice.

| Event | Intended audience | Destination |
| --- | --- | --- |
| Issue | Same-company Partner Admin and eligible Partner staff | `/partner/statements?statementId=…` |
| Dispute | Platform Admin and eligible Platform staff | `/statements?statementId=…` |
| Resolve | Same-company Partner Admin and eligible Partner staff | `/partner/statements?statementId=…` |
| Accept | Platform Admin and eligible Platform staff | `/statements?statementId=…` |

Recipients need `statements.view`; staff additionally need company-wide (`ALL`)
scope. Suspended/expired/archived access is excluded, staff verification and password
reset restrictions apply, and Partner recipients need an active company. Each user's
`STATEMENT` preference is respected independently: an owner muting the category does
not mute opted-in staff. The event actor is excluded. Opening a link still enforces
current access, including permission changes after the notice was created.

Older `/partner/finance/statements/…` and `/platform/finance/statements/…` links are
normalized to these existing workspaces. No new statement page is required.

## Data and access behavior

- PDF routes use existing authenticated admin/partner authorization and active-company scope. Responses are private and are not cached. No anonymous/public document URL is created.
- Prepared download tickets expire after three minutes and bind to the requesting user, agency, document and document kind. The file GET still requires authentication and the existing role/active-company checks. Tickets support download-manager retries. Temporary PDF bytes stay in bounded API-process memory (64 MiB total, 32 MiB per document, up to 32 entries), expire automatically, and clear on shutdown. An API restart or an expired ticket requires preparing the file again. Multiple API replicas would need shared temporary storage or routing to the preparing instance; the current VPS setup uses a single API process.
- Public tour content is frozen into the commercial snapshot for new confirmations. Approved changes to another tour freeze that tour's public content; changes to selected options refresh those selected labels while preserving the original tour information.
- Legacy confirmed bookings use their saved commercial title and current saved pickup details. Historical meeting instructions are not invented from the current catalog when the older snapshot lacks them.
- Statement exports read saved statement lines and existing reconciliation records; live ledger entries and current prices are not used to recalculate history.
- Notification changes advance a committed, per-recipient database revision. PostgreSQL LISTEN/NOTIFY wakes API processes after the transaction commits. Streams send only an invalidation cursor; the authenticated saved inbox supplies message data. Reconnect always refreshes that inbox, rather than assuming every network event arrived.
- Sessions, roles, company membership/status and admin MFA eligibility are rechecked before events and on 15-second heartbeats. Revoked connections close. Each API process shares one PostgreSQL listener and permits at most six live connections per recipient; extra tabs can continue using polling.
- PDF generation uses isolated Chromium contexts, escaped text and blocked network access. Two jobs can render concurrently; the queue and timeouts are bounded. Download rate limits are per authenticated user. Streaming lifetimes are excluded from ordinary HTTP latency statistics.

## Local setup and future VPS deployment

For a fresh checkout, install dependencies and apply the complete checked-in forward migration chain before building. If Chromium is missing on a local development machine, install the matching bundled browser once:

```powershell
pnpm --filter @fourth-piramida/api exec playwright install chromium
pnpm --filter @fourth-piramida/database db:migrate:deploy
pnpm dev
```

The release Docker image installs matching Chromium, its Linux dependencies and Noto fallback fonts. The Caddy configuration excludes the notification endpoint from compression; Caddy flushes `text/event-stream` responses immediately by default. This work prepares the application for the future Hostinger VPS; it does not deploy it.

The following command creates synthetic preview documents under ignored `output/pdf/`:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/preview-documents.ts
```

Implementation references: [PostgreSQL NOTIFY](https://www.postgresql.org/docs/current/sql-notify.html), [Caddy streaming behavior](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming), [Playwright PDF generation](https://playwright.dev/docs/api/class-page#page-pdf).

For reproducible regression commands, see [testing](testing.md). Targeted PDF/browser checks do not replace the [full release limitations](known-issues.md). Generated previews and evidence are excluded from Git.
