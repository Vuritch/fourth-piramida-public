# Staff accounts and custom roles

Platform owners open **Users & Roles** at `/team`, select **Platform team** or an existing partner, and manage that workspace. Partner owners use `/partner/team`. The same controls appear in a partner's team tab. Creating staff never creates a new partner company. Existing platform and partner admins remain workspace owners with full access.

## Add a teammate

Choose **Booking User**, **Finance User**, **Tours User**, or **Read-only User** to create or reuse an editable starter role and open the account form. Alternatively create a custom role first, then choose **Add user**. Every staff account has one workspace and one role. Presets leave approval, payout release, reversal, publishing and export disabled.

Invite by email or create an account with a temporary password. Invitation links expire after seven days, are single use, and can be resent or revoked. Temporary-password accounts must verify their email and change their password before entering the workspace. Invited accounts also verify their email after choosing a password. Platform staff follow the configured platform MFA policy. Configure SMTP to deliver invitations, verification and password-reset emails; invitation links can also be copied from the management screen.

Set an optional **Access expires** date and time in Africa/Cairo. The server stores UTC and checks access on every request. Invitation expiry and account access expiry are separate. Extending access does not clear suspension. Suspension and expiry preserve bookings, financial history, assignments and audit records. Edit an account to change its role, details, suspension or expiry; password reset signs out existing sessions.

## Review a role

The role editor shows only permissions supported by the selected workspace. Required viewing permissions are added automatically. Removing a prerequisite also removes dependent actions. **Preview access** shows the pages, actions and booking restrictions without changing the role. Before saving, review permission additions/removals, dependencies, booking scope and affected account/invitation counts. A version check rejects a save if another owner changed the role meanwhile; reopen the role and review the latest version.

Duplicate a role to customize it independently. A role cannot be deleted while accounts or unexpired pending invitations reference it. Reassign accounts and pending invitations first. Built-in owner access is not a custom role; staff cannot grant permissions or manage users, roles or assignments. The database prevents concurrent removal, suspension or demotion of the last active owner, including through older account-removal routes.

## Assign bookings

Roles default to **All workspace bookings**. Choose **Assigned bookings only** for staff who should see specific bookings. Owners manage multiple assignees from the booking's **Staff assignments** panel. A partner owner manages only their company's staff; a platform owner can manage platform staff and staff of the booking's partner. Staff are automatically assigned to bookings they create.

An assignment grants visibility, while the role controls actions. Assignment restrictions apply before pagination and aggregation and cover booking details, documents, collections, disputes, messages, history, search, reports and notifications. Staff without assignments receive empty results. Assigned roles cannot include company-wide finance, wallets, statements or financial reports. Booking quotes and wallet-funded checkout remain available without exposing company balances. Removing an assignment also removes associated notifications from that staff member's feed and prevents queued business emails from sending.

## Implementation and operation

- `packages/access` defines the shared capability catalog, dependencies, presets, API mapping and page mapping used by API and UI.
- Owner management endpoints are under `/api/platform/{users,roles,staff-invitations}` and `/api/partner/{users,roles,staff-invitations}`. Platform requests may select an existing `partnerCompanyId`; partner requests derive company scope from authentication. Role preview is `POST .../roles/preview`.
- Booking assignments use `GET` and `PUT .../bookings/:bookingId/staff-assignments`. `/api/access-context` returns effective access and required setup. `/api/staff-password` completes the temporary-password requirement.
- The access gateway resolves current database state. Prisma query predicates provide record filtering inside service transactions. Raw booking duplicate searches apply the same assignment predicate. Notifications and queued mail recheck recipient access; live notification streams stop when the session or access ends.
- The forward migration `20261020160000_staff_roles_and_assignments` adds staff roles, invitations, lifecycle fields, indexed assignments, notification/dispute scope and database owner/tenant protections. Deploy migrations before starting the new API. Existing admins and partner-admin invitation tables are preserved.
- Role edits, staff edits, suspension and password reset revoke affected sessions. Audit events record account, role, expiry and assignment changes without passwords or invitation tokens. Invitation tokens are stored hashed; queued mail uses the existing encrypted outbox.
- Extend the shared API capability mapping and record predicates when adding resources. Unknown API families are owner-only by default. Company-wide financial capabilities must remain incompatible with assigned-only scope.

## Verification

Run `pnpm test:access` for permission policy tests, authenticated PostgreSQL integration tests and browser component tests. The integration runner creates and destroys an owned disposable schema, applies forward migrations, and exercises two partner companies, platform staff, mandatory MFA, checkout without balance visibility, session revocation and concurrent last-owner protection. Browser tests cover both owner workflows, four presets, previews, expiry conversion, recovery after save errors, navigation, keyboard-accessible form controls and desktop/mobile RTL dark layouts.

Also run `pnpm db:validate`, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, `pnpm build` and relevant existing auth, booking, finance and notification regressions. Component browser fixtures complement authenticated API tests; they do not replace deployment smoke tests with the production mail and authentication configuration.

`pnpm test:access:e2e` builds the application and runs the real Next.js/API owner and staff setup workflows in a separate owned schema. The runner removes that schema afterward. Use the supported Node version from `package.json` for the complete release gate.
