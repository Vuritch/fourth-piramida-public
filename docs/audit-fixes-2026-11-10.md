# Audit fixes — 10 November 2026

The changes address the bugs and remaining performance risks reported in the local-code audit. They preserve the monthly billing rules and existing working-tree edits. No paid service was added.

## Behaviour and implementation

| Area | Result | Visible effect |
| --- | --- | --- |
| Chat permissions | Sending permission permits deletion of one's own messages. Platform and partner owners can moderate conversations they can access. The API supplies `canDelete`; read-only members get no mutation controls. | Staff cannot remove another person's instructions. |
| Safe deletion | A deletion keeps the message identity, clears its body, removes attachment metadata and reactions, and removes its Chat notifications for every recipient in one transaction. File removal starts after commit. Existing durable storage accounting allows orphan maintenance to retry failed removal. Downloads reject deleted attachments. | Deleted-message placeholders remain; failed transactions retain original files. |
| Retry safety | The original request identity and hash survive deletion. Retrying a previously deleted send returns its redacted tombstone. | Deleted content does not reappear after a delayed retry. |
| Live reconciliation | Conversation revisions and indexed per-message mutation revisions cover deletions and reactions. A bounded changes endpoint reconciles loaded history and quoted messages on live hints, reconnect and the existing periodic refresh. | Other tabs see deletion and reaction updates, including changes to older loaded messages. |
| Async conversation state | Mutation responses are scoped to their original conversation and generation. Deletion does not optimistically replace arrays or restore stale arrays on failure. | A failed deletion cannot replace the newly selected company's conversation. |
| Personal reads | Native PostgreSQL `ON CONFLICT` advances each person's read position atomically and monotonically. | Multiple tabs do not collide on first read or move a receipt backwards. |
| Attachment replies | The shared web proxy forwards `x-reply-to-id`; the API rejects malformed reply IDs. | A PDF/image reply retains its quoted-message link. |
| Reactions | One supported emoji per person/message is persisted, replaceable and removable. All participants see the aggregate; permissions and company scope apply to mutations. | Reactions survive refresh and reach the other side. |
| Search | Server search covers full non-deleted text and attachment names. Browser search terms travel in a POST body rather than the URL. Read-only members retain search access. Results page by stable message sequence, 25 at a time, and open the matching history location. Trigram indexes support growing histories. | Old messages can be found without manually loading every page. |
| Statements | Focus/visibility/Finance refresh retains the current paginated view, search and page size. Selection and request guards reject stale detail responses. | Returning to Statements keeps the current page instead of rendering the full history. |
| Catalog validation | Language tags are checked by Intl and canonicalized. Unsupported configured languages fall back to the default instead of creating arbitrary locale indexes. Inverted price bounds are rejected. | Invalid filters return a validation response. |
| Wallet wording | The negative-balance notice asks for settlement and accurately describes continued monthly billing. | The notice no longer promises a booking-completion restriction. |
| Monthly summaries | The service reuses the durable incremental due projection, fetches source metadata only for outstanding entries in batches of 500, and retries serialization conflicts. The browser reconciles every 60 seconds and on relevant events, coalescing overlapping requests. | Settled history is not replayed for every summary refresh. |
| Finance CSV | HTTP exports use a repeatable database cursor and emit at most 500 rows per batch, with cancellation, response backpressure and the shared two-transfer admission budget. Original source dates still govern monthly clearing entries. CSV cells escape formula prefixes, including leading whitespace. Web proxies allow the export deadline. | Large exports preserve a consistent snapshot while bounding API memory. |
| Billing regressions | Assigned-staff submission and restoration tests now assert monthly funding, unchanged posted Wallet cash, and preservation of unrelated holds. Historical captured-funding coverage remains in the Wallet suite. | Test expectations agree with the intended billing rules. |
| Localization | Generated source metadata is current; new search, reaction, deletion and warning copy has Arabic defaults. Emoji/count summaries are explicitly classified as business display values. | New controls work with translation and RTL layouts. |
| Dependencies | Better Auth and its Prisma adapter are pinned to 1.7.7; transitive `qs` is pinned to 6.16.1. Both advisory suppression lists were removed. | Patched authentication and query-string dependencies are installed. |

## Schema and local migration recovery

Apply additive migrations before starting the updated API and web processes. The chat schema adds deletion markers, reconciliation revisions, a reaction table and search indexes. The `20261110100500_chat_search_extension_path` migration resolves the shared `pg_trgm` extension schema for incremental upgrades; previously applied migration files remain unchanged.

The active local demo database had the deletion column/index already present without its migration record. Their definitions were checked against the migration before recording it as applied. The remaining migrations were then deployed and `prisma migrate status` confirmed the local schema is current. Existing business records were retained. A fresh VPS database uses normal `prisma migrate deploy`; it does not need that local baseline repair.

Deploy the API and web with the same Better Auth release. Pending authentication/linking flows created before the security upgrade may need to be restarted. User/account records do not need a reset.

## Verification

Evidence is stored under `test-results/audit-fixes-20261110` and the chat browser run directories referenced by `chat-browser-run.log`.

- Unit, access, authentication, MFA, recovery, company isolation, chat reliability, collection-correction, monthly settlement and historical Wallet integration checks.
- Browser regressions for live messages/files/receipts/reactions, full-history search, read-only controls, failed-delete navigation, remote deletion, attachment replies, focus refresh, mobile/RTL, accessibility, public catalog and paginated statement export.
- An 8,001-entry Finance fixture: warm summary query results each contained at most one row; CSV emitted all 8,001 opening-snapshot rows in batches of at most 500, excluded a concurrently added movement, and stopped on cancellation.
- TypeScript, lint, localization, schema validation, API contracts, production builds and dependency audit.

Final results: 287 unit checks and all 11 maintained chat/performance browser scenarios passed. Targeted integration runs covering the affected financial, access and chat paths passed. The dependency audit reported zero advisories, and the active local database reported its schema up to date.

Cold projection creation still processes historical rows in bounded batches. Runtime cost also depends on outstanding entries and export size. Local fixtures establish these behaviours; capacity on a particular VPS requires measurement on that VPS.
