# Partner live chat

Chat is available from the bottom-right button and the Chat navigation item in both authenticated workspaces. Each active partner company shares one conversation with the platform team. The expanded inbox is `/chat` for platform users and `/partner/chat` for partners.

## Access and behavior

Owners have access automatically. Grant staff `chat.view` to read, and `chat.send` to send text and files. Sending depends on viewing. Chat grants company-wide access, so assigned-booking-only staff cannot receive these permissions. Existing roles and role presets receive no automatic chat grants. Pending, suspended, rejected, and archived companies cannot chat; their history remains stored.

Unread counts and notification read states belong to the individual user. Counts include messages from every other participant, including teammates. A message shows Seen after an opposite-side participant views it in a focused, visible conversation. Dismissing a notification never changes the conversation's read position. There are no email alerts for chat.

Messages allow 5,000 plain-text characters and one PDF, JPEG, PNG or WebP attachment of at most 5 MB. The API validates file signatures and stores files in the private `chat-attachments` namespace. Production supports encrypted persistent filesystem storage or private S3. Files are served only through authenticated, company-scoped download endpoints. Development uses private local storage. Selecting, pasting or dropping a file prepares it before Send. An optional smaller-photo preview requires explicit selection. File drafts survive minimization and workspace navigation in memory until the browser reloads.

Drafts and failed-send retry identities survive minimizing and client-side workspace navigation. They remain in browser memory and are cleared by a reload or logout. Sent messages and read positions are durable. Editing, deletion, assignment, and automatic history expiry are not supported.

## Deployment

Apply database migrations before restarting the API and deploying the web build:

```sh
pnpm --filter @fourth-piramida/database db:migrate:deploy
pnpm build
```

No new messaging service or environment variables are required. Live invalidations use PostgreSQL LISTEN/NOTIFY and the existing `/api/notifications/stream?chat=1` SSE connection. Events carry no message bodies. The browser fetches authoritative state on reconnect and reconciles every 15 seconds while visible. REST requests keep working if the live connection is unavailable.

Visible workspace tabs heartbeat every 20 seconds, with a 60-second online lease. Typing expires five seconds after the last update. Closing one tab does not clear another tab's presence. Current access is checked for every API request and stream delivery.

## Verification

Run `pnpm test:chat`. The runner creates an owned, isolated local PostgreSQL schema, applies migrations, builds the API and web app, runs chat and notification-stream integration tests, then runs Chromium tests on ports 3113 and 4113. The schema is dropped in cleanup. Logs, screenshots, and failure traces are saved under `test-results/chat-*`.

Coverage includes concurrent starts and retries, per-user unread state, tenant and permission isolation, file validation and storage failures, live delivery, missed-message recovery, presence and typing expiry, desktop and mobile layouts, Arabic RTL, drafts, retry UI, read-only staff, and chat accessibility.
