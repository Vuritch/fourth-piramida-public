# Desktop and mobile performance and responsive UX audit

23 November 2026 · Fourth Piramida · Local production build of the current Omar working tree

**Desktop was fast in the local run. Mobile was fast on most pages, with several noticeable waits and a handful of layout defects.** All 52 recorded desktop LCP samples were under 1 second, with a 344 ms median. On the throttled phone, 43 of 51 recorded samples met the 2.5 second LCP threshold. The median was 1.58 seconds, and four routes exceeded four seconds.

The pages fit the document width in the sweep. Several controls still clipped inside cards, header actions or table layouts. Fix the Reports navigation and clipped controls first, then improve the slow mobile entry points. This audit changed project documentation only.

## Test setup

- Built the current working tree with `pnpm build` and served the Next.js production output against a separately migrated PostgreSQL fixture on loopback. The existing websites, development database, Docker services and DigitalOcean deployment were outside the run. All people, bookings and finance rows used for testing were synthetic.
- Opened all 52 App Router page entries as the applicable Admin, Partner, account-setup staff member or signed-out visitor. Also opened the signed-out landing page served at `/`. The catalog had a mix of tours and the booking pages included populated data. The matching known alias and preview destinations are called out below.
- Took a cold 1440 × 900 Chromium sample and checked reflow across 320 × 692, 390 × 844, 430 × 932, 768 × 1024, 844 × 390 landscape, 1024 × 768, 1440 × 900 and 1920 × 1080 for each entry. The geometry sweep resized the loaded page. A separate cold 390 × 844 pass used a touch context, 150 ms network latency, about 1.6 Mbps down, 0.75 Mbps up and 4× CPU slowdown. Selected Arabic, dark and short-viewport checks are listed below.
- Blocked third-party assets in the timed runs to keep comparisons repeatable. This particularly affects the external landing-hero video. Browser timings therefore describe this build and test profile. Real Safari, physical phone keyboard behavior, production traffic, shared-host capacity and third-party asset availability need their own measurements.
- Logged Largest Contentful Paint (LCP), Cumulative Layout Shift (CLS), JavaScript transferred, long tasks, browser exceptions, hydration warnings, and API responses observed in the load window. Browser JavaScript transferred excludes server work. Tap-to-observation includes test waits and is a harness measurement. Event Timing samples have limited interaction coverage. The local thresholds used here are 2.5 seconds for good LCP, 0.10 for good CLS, and 200 ms as the good field INP reference. Field scores depend on the 75th percentile of actual visits. [Core Web Vitals](https://web.dev/articles/vitals)
- Checked document overflow separately from clip boundaries and intentional scroll containers. At 320 CSS pixels, WCAG reflow allows exceptions for content that needs a two-dimensional layout, including qualifying data tables. A 24 × 24 CSS pixel target is the WCAG 2.2 AA minimum subject to spacing and other exceptions. The small-target measurements are candidate usability findings. [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)

## Findings and fixes

| Priority | Finding | Effect and proposed fix |
| --- | --- | --- |
| High | **Report actions are clipped on phones.** The Admin and Partner Reports headers cut off the Full Booking Manifest link at 320, 390 and 430 px. The follow-up measured about 78 px of the 170 px link visible at 390 px. The action wrapper is a non-wrapping flex row inside the clipped header. | Put Print, CSV and Manifest in a wrapping or stacked action group at phone widths. Keep the controls visible with longer localized labels. [Report actions](../apps/web/components/report-workspace.tsx#L287) |
| High | **Full Booking Manifest takes Partners back to their dashboard.** A signed-in Partner opened the unobscured link on desktop. It requested Admin `/bookings`, then redirected to `/partner` without showing a manifest. | Build the link for the active workspace. Use `/partner/bookings` for Partners and preserve the selected dates. Keep Admin-only filters scoped to Admin. Verify the filters on arrival for both roles. [Manifest link](../apps/web/components/report-workspace.tsx#L314) · [Platform access gate](../apps/web/app/(workspace)/layout.tsx#L24) |
| High | **The editor deep link and public tours were consistently slow on the phone profile.** Three-run median LCP was 6.36 s on the Admin tour editor deep link and 4.50 s on a public tour detail. Public tour browse exceeded 4 s in two of three runs. Partner Catalog measured about 2.56 s, while Partner Wallet's 4.78 s first run was followed by 1.33 s and 1.35 s samples. The first editor probe recorded about 1.63 s of main-thread time above the long-task threshold. | Load the first editor panel before secondary tools. Profile public catalog hydration and the tour detail's LCP image separately. Prioritize the first image, use responsive sizes and keep below-the-fold media lazy. Trace the intermittent Wallet wait before changing its initial data flow. [Product deep link](../apps/web/app/(workspace)/products/[productId]/page.tsx) · [Wallet workspace](../apps/web/components/wallet-workspace.tsx) · [Public catalog](../apps/web/components/public-trips-catalog.tsx) |
| High for Arabic | **RTL geometry passed the sampled initial screens, while Arabic still adds mobile loading cost.** The 17 matched routes carried about 58–88 KiB of HTML in Arabic and 13–24 KiB in English. The Arabic Admin home, Partner Catalog and Partner Wallet each exceeded 5 s on their single phone runs. Both Arabic Finance screens crossed CLS 0.10. | Keep the existing route-scoped bootstrap. Profile the route's localized payload, fonts and client work together. If the shared dictionary dominates the initial document, defer secondary tabs and dialogs while preserving the translated first render and language switching. [Root provider](../apps/web/app/layout.tsx#L54) · [Localization server](../apps/web/lib/localization-server.ts) |
| Medium | **Other controls are clipped in specific layouts.** The sweep flagged Partner dashboard segment controls and Email Center's send action at 320 px, the Admin Partner directory's onboarding action at 320 px, password-reset row actions at tablet and laptop widths, and the Admin Disputes details action in 844 × 390 landscape. | Let action groups wrap or stack. At intermediate widths, keep the last row action inside the card, use a deliberately scrollable table with a clear cue, or show mobile cards until the full desktop layout fits. [Workspace clipping](../apps/web/components/workspace-shell.tsx#L555) · [Partner directory](../apps/web/components/partner-management.tsx#L2004) · [Disputes view](../apps/web/components/dispute-workspace.tsx#L2328) · [Email header](../apps/web/components/email-center-workspace.tsx#L647) |
| Medium | **Some pages move after initial paint.** Email Center and Readiness recorded CLS around 0.125 and 0.153 on all three mobile runs. Partner Finance reached 0.114 once and was lower on the repeats. Desktop Partner Notifications reached 0.124 in its primary sample. | Preserve filter, summary and list dimensions across loading and settled states. Use a layout-shift trace to identify the moving element before changing skeleton or warning-banner heights. [Loading components](../apps/web/components/ui/page-skeletons.tsx) |
| Medium | **Dense Booking cards and some forms need larger touch targets.** The 390 px sweep measured Booking reference buttons around 16 px high, WhatsApp links around 15 px and the primary View booking control around 18 px high in the populated card layout. Login inputs and the Booking search field computed at 14 px. | Increase effective tap areas on phone cards and use 16 px editable-field text on small screens to reduce the risk of focus zoom on Safari. Retain accessible names and spacing. Actual Safari zoom and WCAG spacing exceptions require a device or dedicated accessibility check. [Booking card actions](../apps/web/components/booking-table.tsx#L2021) · [Shared input](../apps/web/components/ui/input.tsx#L14) |
| Medium | **The public hero's third-party video adds an unmeasured production dependency.** The desktop `/explore` sample produced no LCP while Chromium was blocking the external video host. The code requests the first slide's video with `preload="auto"`. | Confirm the poster is available and visible immediately. Measure the real video on cellular and prefer loading it after the initial content when bandwidth or reduced motion calls for it. [Hero media](../apps/web/components/hero-video.tsx#L282) |
| Low | **Closing a newly opened tour editor asks for discard confirmation before any typing.** The same sequence reproduced at 320 and 390 px. Keep editing returned to the editor and Close form dismissed it. | Confirm which initialized field sets the dirty flag. Treat initialized values as the baseline and reserve the discard prompt for user edits. [Editor close handling](../apps/web/components/editor-dialog.tsx#L26) |
| Low | **Login's visible title is a level-two heading.** The phone probe found no level-one heading in the main sign-in content. | Render the localized Welcome back title as the page's level-one heading. [Login title](../apps/web/app/(auth)/login/page.tsx#L87) |

## Performance totals

| Profile | Visits | LCP samples | Median LCP | Within 2.5 s | Above 4 s | CLS above 0.10 | Max long task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1440 × 900 desktop | 53 | 52 | 344 ms | 52 | 0 | 1 | 203 ms |
| 390 × 844 throttled phone | 53 | 51 | 1,584 ms | 43 | 4 | 3 | 741 ms |

Across the 106 primary visits, 105 final documents returned HTTP 200. Chromium reported 0 uncaught page exceptions and 0 hydration warnings in the observation windows.

- The redirect-aware phone retest for `/pickups` reached `/bookings` with HTTP 200 and recorded LCP of 2,172 ms.

- The redirect-aware phone retest for `/forgot-password` reached `/login` with HTTP 200 and recorded LCP of 1,396 ms.

HTTP responses of 400 or higher on observed API reads

- `/staff-invitation` observed `400` from `/api/staff-invitations` on the intentional invalid-token branch.

- `/verify/voucher` observed `404` from `/api/public/catalog/verify-voucher` on the intentional invalid-token branch.

A missing LCP sample is shown as a dash. In particular, the public Explore hero requested third-party video during the desktop pass. The supplied fixtures and isolated API do not reproduce simultaneous production usage.

### Repeated throttled phone runs

The primary phone sample and the repeat samples are shown in order. A median describes the observed run set.

| Route | LCP samples (ms) | Median LCP (ms) | CLS samples |
| --- | --- | ---: | --- |
| `/products/[productId]` | 6,236, 6,432, 6,364 | 6,364 | 0.000, 0.000, 0.000 |
| `/partner/wallet` | 4,780, 1,328, 1,348 | 1,348 | 0.001, 0.001, 0.001 |
| `/explore/trips/[code]` | 4,680, 4,504, 4,472 | 4,504 | 0.000, 0.000, 0.000 |
| `/explore/trips` | 4,288, 1,792, 4,392 | 4,288 | 0.000, 0.000, 0.000 |
| `/staff-invitation` | 3,596, 3,692, 3,656 | 3,656 | 0.057, 0.057, 0.057 |
| `/verify/voucher` | 3,484, 3,040, 3,132 | 3,132 | 0.001, 0.001, 0.001 |
| `/photo-credits` | 3,188, 3,348, 3,348 | 3,348 | 0.000, 0.000, 0.000 |
| `/partner/products` | 2,544, 2,568, 2,556 | 2,556 | 0.001, 0.001, 0.001 |
| `/partner/finance` | 1,936, 1,852, 1,860 | 1,860 | 0.114, 0.007, 0.007 |
| `/email-center` | 1,856, 1,956, 1,856 | 1,856 | 0.125, 0.125, 0.125 |
| `/readiness` | 1,740, 2,140, 1,764 | 1,764 | 0.153, 0.153, 0.153 |
| `/bookings` | 1,816, 1,816, 1,820 | 1,816 | 0.013, 0.013, 0.013 |
| `/disputes` | 1,496, 1,488, 1,756 | 1,496 | 0.076, 0.076, 0.076 |

## Route-by-route results

Each row had a cold desktop and cold throttled-phone visit plus the eight-size layout sweep. The last column lists the affected viewport widths from the geometry sweep and cold phone screen. A dash means the probe did not report document overflow or a partially clipped control. A separate horizontally scrolling data table is recorded separately and can be expected. An empty or short fixture can hide issues that only appear with different records or permissions.

### Admin workspace

| Route | Desktop LCP ms / CLS | Phone LCP ms / CLS | Phone JS KiB | Reflow flags in CSS px | Visit note |
| --- | ---: | ---: | ---: | --- | --- |
| `/` | 464 / 0.000 | 1,328 / 0.000 | 325 | — | — |
| `/approvals` | 740 / 0.000 | 1,472 / 0.001 | 420 | — | — |
| `/audit` | 380 / 0.001 | 1,960 / 0.001 | 351 | — | — |
| `/booking-tags` | 236 / 0.004 | 1,476 / 0.011 | 331 | — | — |
| `/bookings` | 436 / 0.000 | 1,816 / 0.013 | 449 | — | — |
| `/chat` | 176 / 0.014 | 1,452 / 0.029 | 310 | — | — |
| `/disputes` | 544 / 0.000 | 1,496 / 0.076 | 358 | 844 clipped | — |
| `/email-center` | 920 / 0.062 | 1,856 / 0.125 | 339 | 320 clipped | — |
| `/finance` | 344 / 0.004 | 1,440 / 0.000 | 393 | — | — |
| `/notifications` | 780 / 0.000 | 1,752 / 0.000 | 337 | — | — |
| `/partner-groups` | 880 / 0.000 | 1,824 / 0.000 | 358 | — | — |
| `/partners` | 204 / 0.001 | 1,352 / 0.003 | 363 | 320 clipped, 768 clipped, 844 clipped, 1024 clipped | — |
| `/partners/[partnerId]` | 536 / 0.000 | 1,340 / 0.001 | 353 | — | — |
| `/pickups` | 324 / 0.000 | — / — | — | — | Redirect to Bookings pickups tab. Primary phone probe was interrupted during redirect |
| `/products` | 816 / 0.000 | 1,564 / 0.000 | 352 | — | — |
| `/products/[productId]` | 420 / 0.000 | 6,236 / 0.000 | 468 | — | Redirect to Products and open editor |
| `/readiness` | 324 / 0.043 | 1,740 / 0.153 | 336 | — | — |
| `/reports` | 208 / 0.000 | 1,756 / 0.001 | 342 | 320 clipped, 390 clipped, 430 clipped | — |
| `/search` | 324 / 0.001 | 1,544 / 0.000 | 313 | — | — |
| `/settings` | 236 / 0.000 | 1,516 / 0.000 | 335 | — | — |
| `/statements` | 200 / 0.001 | 1,384 / 0.000 | 420 | — | — |
| `/team` | 596 / 0.000 | 1,600 / 0.000 | 362 | — | — |
| `/wallets` | 308 / 0.000 | 1,584 / 0.001 | 396 | — | — |

### Partner workspace

| Route | Desktop LCP ms / CLS | Phone LCP ms / CLS | Phone JS KiB | Reflow flags in CSS px | Visit note |
| --- | ---: | ---: | ---: | --- | --- |
| `/partner` | 232 / 0.000 | 1,372 / 0.001 | 332 | 320 clipped | — |
| `/partner/bookings` | 460 / 0.001 | 1,876 / 0.013 | 455 | — | — |
| `/partner/chat` | 264 / 0.017 | 1,396 / 0.030 | 320 | — | — |
| `/partner/disputes` | 756 / 0.000 | 1,864 / 0.001 | 363 | — | — |
| `/partner/finance` | 952 / 0.013 | 1,936 / 0.114 | 398 | — | — |
| `/partner/notifications` | 748 / 0.124 | 1,612 / 0.001 | 341 | — | — |
| `/partner/products` | 216 / 0.000 | 2,544 / 0.001 | 350 | — | — |
| `/partner/reports` | 332 / 0.001 | 1,828 / 0.001 | 347 | 320 clipped, 390 clipped, 430 clipped | — |
| `/partner/search` | 748 / 0.000 | 1,536 / 0.001 | 317 | — | — |
| `/partner/settings` | 812 / 0.000 | 1,836 / 0.077 | 425 | — | — |
| `/partner/statements` | 352 / 0.001 | 1,624 / 0.001 | 425 | — | — |
| `/partner/team` | 616 / 0.000 | 1,524 / 0.011 | 367 | — | — |
| `/partner/wallet` | 748 / 0.000 | 4,780 / 0.001 | 398 | — | — |

### Sign-in and account

| Route | Desktop LCP ms / CLS | Phone LCP ms / CLS | Phone JS KiB | Reflow flags in CSS px | Visit note |
| --- | ---: | ---: | ---: | --- | --- |
| `/accept-invitation` | 196 / 0.004 | 1,404 / 0.019 | 273 | — | Missing-token branch |
| `/access-denied` | 128 / 0.000 | 1,416 / 0.000 | 255 | — | — |
| `/account-setup` | 120 / 0.001 | 1,352 / 0.000 | 271 | — | Synthetic staff password setup |
| `/complete-profile` | 532 / 0.003 | 1,436 / 0.001 | 284 | — | — |
| `/forgot-password` | 348 / 0.000 | — / 0.000 | 0 | — | Redirect to Login recovery dialog |
| `/login` | 344 / 0.000 | 1,424 / 0.000 | 280 | — | — |
| `/register` | 312 / 0.000 | 1,520 / 0.010 | 283 | — | — |
| `/reset-password` | 304 / 0.001 | 1,436 / 0.007 | 274 | — | Missing-token branch |
| `/security-setup` | 168 / 0.007 | 1,404 / 0.034 | 338 | — | Synthetic Admin setup |
| `/staff-invitation` | 284 / 0.013 | 3,596 / 0.057 | 272 | — | Missing-token branch |
| `/two-factor` | 268 / 0.000 | 1,584 / 0.000 | 318 | — | Preview mode |

### Public website

| Route | Desktop LCP ms / CLS | Phone LCP ms / CLS | Phone JS KiB | Reflow flags in CSS px | Visit note |
| --- | ---: | ---: | ---: | --- | --- |
| `/explore` | — / 0.000 | 2,180 / 0.000 | 288 | — | — |
| `/explore/trips` | 704 / 0.000 | 4,288 / 0.000 | 312 | — | — |
| `/explore/trips/[code]` | 344 / 0.001 | 4,680 / 0.000 | 295 | — | — |
| `/photo-credits` | 292 / 0.000 | 3,188 / 0.000 | 288 | — | — |
| `/verify/voucher` | 152 / 0.016 | 3,484 / 0.001 | 248 | — | Synthetic unknown reference |
| `/[public landing]` | 308 / 0.000 | 2,144 / 0.000 | 288 | — | Signed-out `/` rewrite |

## Arabic RTL

| Route | Rendered language / direction | Arabic LCP ms / CLS | English / Arabic HTML KiB | 390 px edge check |
| --- | --- | ---: | ---: | --- |
| `/` | ar / rtl | 5,324 / 0.000 | 18 / 74 | — |
| `/bookings` | ar / rtl | 1,960 / 0.013 | 22 / 88 | — |
| `/products` | ar / rtl | 1,680 / 0.000 | 20 / 81 | — |
| `/approvals` | ar / rtl | 1,676 / 0.002 | 23 / 84 | — |
| `/finance` | ar / rtl | 1,712 / 0.171 | 22 / 86 | — |
| `/statements` | ar / rtl | 1,552 / 0.000 | 21 / 83 | — |
| `/disputes` | ar / rtl | 1,580 / 0.002 | 22 / 85 | — |
| `/team` | ar / rtl | 1,624 / 0.005 | 21 / 78 | — |
| `/partner/bookings` | ar / rtl | 2,276 / 0.014 | 22 / 87 | — |
| `/partner/products` | ar / rtl | 5,412 / 0.001 | 22 / 80 | — |
| `/partner/wallet` | ar / rtl | 5,312 / 0.001 | 18 / 83 | — |
| `/partner/finance` | ar / rtl | 2,200 / 0.131 | 23 / 87 | — |
| `/partner/statements` | ar / rtl | 1,684 / 0.002 | 22 / 84 | — |
| `/partner/disputes` | ar / rtl | 1,944 / 0.002 | 24 / 86 | — |
| `/partner/chat` | ar / rtl | 1,480 / 0.031 | 18 / 75 | — |
| `/explore/trips` | ar / rtl | 4,332 / 0.001 | 21 / 68 | — |
| `/login` | ar / rtl | 1,492 / 0.000 | 13 / 58 | — |

## Touch flows and overlays

The primary touch pass ran 29 probes and opened 21 overlays or navigation drawers. It used unthrottled loopback to isolate layout and operability. The shorter 390 × 470 viewport mimicked reduced vertical space.

| Workflow | Profile | Observed outcome | Tap-to-observation (ms) |
| --- | --- | --- | ---: |
| Platform mobile drawer | 390 × 844 | Platform Navigation opened within viewport | 374 |
| Partner mobile drawer | 390 × 844 | Partner Portal Navigation opened within viewport | 448 |
| Create reservation | 320 × 844 | New Reservation opened within viewport, dismissed | 696 |
| Create reservation | 390 × 844 | New Reservation opened within viewport, dismissed | 595 |
| Admin booking details | 320 × 844 | Audit Ready Tour opened within viewport, immediate dismissal check inconclusive | 437 |
| Admin booking details | 390 × 844 | Audit Ready Tour opened within viewport, immediate dismissal check inconclusive | 456 |
| Partner booking details | 320 × 844 | Audit Ready Tour opened within viewport, immediate dismissal check inconclusive | 378 |
| Partner booking details | 390 × 844 | Audit Ready Tour opened within viewport, immediate dismissal check inconclusive | 353 |
| Create tour | 320 × 844 | Create new tour opened within viewport, immediate dismissal check inconclusive | 495 |
| Create tour | 390 × 844 | Create new tour opened within viewport, immediate dismissal check inconclusive | 597 |
| Partner tour detail | 390 × 844 | Alexandria coastline guided walk 12 opened within viewport, dismissed | 646 |
| Top-up Wallet | 320 × 844 | Top up Wallet opened within viewport, dismissed | 467 |
| Top-up Wallet | 390 × 844 | Top up Wallet opened within viewport, dismissed | 448 |
| Wallet review | 390 × 844 | Tap registered | 282 |
| Admin Payment Terms | 390 × 844 | Tap registered | 443 |
| Partner Payment Terms | 390 × 844 | Tap registered | 402 |
| Prepare statement | 320 × 844 | Generate Monthly Statement opened within viewport, immediate dismissal check inconclusive | 314 |
| Prepare statement | 390 × 844 | Generate Monthly Statement opened within viewport, immediate dismissal check inconclusive | 358 |
| New dispute | 390 × 844 | New Dispute Case opened within viewport, immediate dismissal check inconclusive | 323 |
| New partner inquiry | 390 × 844 | New Inquiry opened within viewport, immediate dismissal check inconclusive | 297 |
| Add Admin teammate | 320 × 844 | Add staff account opened within viewport, immediate dismissal check inconclusive | 473 |
| Add Admin teammate | 390 × 844 | Add staff account opened within viewport, immediate dismissal check inconclusive | 568 |
| Add Partner teammate | 390 × 844 | Add staff account opened within viewport, immediate dismissal check inconclusive | 576 |
| Start a Chat | 390 × 844 | Tap registered | 288 |
| Search from phone | 390 × 844 | Tap registered | 335 |
| Public catalog search | 390 × 844 | Tap registered | 470 |
| Login form | 390 × 844 | Tap registered | 250 |
| Partner booking details | 844 × 390 | Primary selector did not match. See landscape retest below | — |
| Top-up Wallet | 390 × 470 | Top up Wallet opened within viewport, dismissed | 575 |

At 844 × 390 the Booking row button is labelled **View**. The corrected probe opened the Admin and Partner dialogs, confirmed focus inside, scrolled-body geometry and both WhatsApp links, then dismissed each dialog.

The selected Booking's approval detail loaded at 390 px with the expected booking reference and without document overflow.

The animation-aware close retest passed for `/statements`, `/disputes`, `/partner/disputes`, `/team`, `/partner/team`.

The tour-create overlay closed after confirmation at 320 and 390 px. Its first close tap shows the discard prompt even on an untouched form.

The sampled Event Timing durations above 200 ms were Create reservation (208 ms), Add Admin teammate (304 ms), Add Partner teammate (216 ms). These single interaction observations can indicate a momentary pause and do not establish field INP.

The follow-up opened 22 core pages at phone width. Dark mode was confirmed on 22 pages, and 22 of those fit the document width. Follow-up interactions used the control's actual accessible name where the main tap probe was inconclusive.

- `/bookings` opened **Audit Ready Tour**, and focus entered the overlay.

- `/partner/bookings` opened **Audit Ready Tour**, and focus entered the overlay.

- `/partner/products` opened **Audit Ready Tour**, and focus entered the overlay.

- `/disputes` opened **New Dispute Case**, and focus entered the overlay.

- `/partner/disputes` opened **New Inquiry**, and focus entered the overlay.

- `/team` opened **Add staff account**, and focus entered the overlay.

- `/partner/team` opened **Add staff account**, and focus entered the overlay.

### Warm workspace navigation

| Route | Profile | URL changed (ms) | Destination heading visible (ms) |
| --- | --- | ---: | ---: |
| `/bookings` | Desktop | 117 | 491 |
| `/bookings` | Throttled phone | 565 | 2,146 |
| `/partner/products` | Desktop | 77 | — |
| `/partner/products` | Throttled phone | 1,123 | — |

Each sample starts after the workspace has loaded. The phone sample starts from the open navigation drawer. A dash means that the test did not record the milestone.

## Verification before deployment

1. Fix the clipped actions and Partner Manifest navigation. Recheck both roles at 320, 390 and 430 CSS px and at the sidebar breakpoint, with populated records and longer Arabic text.
2. Fix recurring mobile paint or layout-shift problems and reduce the cost of the first visible tab on the heaviest workspace pages. Repeat the same cold profile and compare several runs on each priority route.
3. Verify on a physical iPhone with Safari and a mid-range Android Chrome device. Cover software keyboard, landscape modal scrolling, focus return, large text and slow network. Check the public video with its real network path and reduced-motion settings.
4. After staging matches the shared host, run a production-like traffic rehearsal while monitoring CPU, memory, database and disk across the existing sites. After rollout, gather field Web Vitals per route and device before making a production performance claim. [Prior performance and shared-host audit](performance-scalability-loading-audit-2026-11-23.md)

## Verification after the responsive fixes

The preceding measurements are the baseline. The updated production build was served against an isolated synthetic database. The timed browser runs used fresh Chromium contexts, loopback API traffic and the same mobile throttle as the baseline. Third-party video and remote assets were blocked in both builds. Timing varies by run. The largest visible element can come from a loading or empty state.

### Performance and layout changes

The table compares the medians of the identified phone samples before and after the fixes. The Admin editor row uses its final-build rerun after the mobile header and validation changes.

| Route | Before | After | Observed change | Samples per build |
| --- | ---: | ---: | ---: | ---: |
| Admin tour editor deep link | 6.36 s | 5.08 s | −1.28 s | 3 / 3 |
| Public tour catalog | 4.29 s | 1.60 s | −2.69 s | 3 / 3 |
| Public tour detail | 4.50 s | 1.95 s | −2.56 s | 3 / 3 |
| Partner Catalog | 2.56 s | 1.94 s | −0.62 s | 3 / 3 |
| Partner Wallet | 1.35 s | 1.43 s | +0.08 s | 3 / 3 |
| Photo Credits | 3.35 s | 3.04 s | −0.30 s | 3 / 3 |
| Missing staff invitation | 3.66 s | 1.32 s | −2.33 s | 3 / 3 |
| Unknown voucher | 3.13 s | 1.26 s | −1.88 s | 3 / 3 |

| Profile | Median LCP before → after | After within 2.5 s | After CLS over 0.10 |
| --- | ---: | ---: | ---: |
| Desktop | 0.34 s → 0.28 s | 53 of 53 measured | 0 |
| Throttled phone | 1.58 s → 1.52 s | 51 of 53 measured | 0 |

The next table shows one matched trace before and after per row. Repeated timing can vary on individual routes. Home, Finance, Partners and Disputes were rechecked after the final layout adjustments.

| Matched rerun | LCP before → after | CLS before → after |
| --- | ---: | ---: |
| Email Center · English | 1.76 s → 1.77 s | 0.125 → 0.000 |
| Readiness · English | 1.73 s → 1.74 s | 0.153 → 0.000 |
| Partner Notifications · English | 1.54 s → 1.56 s | 0.001 → 0.001 |
| Partner Finance · English | 4.82 s → 1.69 s | 0.479 → 0.013 |
| Admin Finance · Arabic | 1.65 s → 1.81 s | 0.171 → 0.066 |
| Partner Finance · Arabic | 5.65 s → 2.00 s | 0.489 → 0.004 |
| Admin home · Arabic | 5.31 s → 1.80 s | 0.000 → 0.000 |
| Partner Catalog · Arabic | 5.60 s → 2.12 s | 0.001 → 0.001 |
| Partner Wallet · Arabic | 5.15 s → 1.67 s | 0.001 → 0.004 |

Valid staff invitation rendered and measured 3.61 s → 3.59 s. Valid voucher rendered and measured 1.35 s → 1.32 s.

### Changes to test in the UI

| Screen | What changed | How to verify it |
| --- | --- | --- |
| Admin and Partner Reports | Print, CSV and Manifest actions wrap. The Manifest opens the correct workspace and uses the report's applied service dates. An Admin's applied Partner selection scopes the Bookings list and status counts. The Partner view uses account-derived scope. | At 320, 390 and 430 px, choose a date range containing a known booking and apply it. For Admin, select a Partner. Edit one report date without applying it again, then tap Full Booking Manifest. Verify the original applied dates and matching booking appear. Tap the clear button on the Admin Partner chip to remove only that company filter. |
| Partner dashboard and Email Center | Booking tabs wrap on narrow phones. Email Center keeps its SMTP status, delivery percentage and local mail link in stable positions as the status loads. The header actions can wrap. | At 320 px, tap each Partner dashboard booking filter. In Admin Email Center, reload while throttled, wait for the SMTP information, and open and dismiss Send Scenario Email. Check that the queue retains its place. |
| Admin Partners and Disputes | Wide tables have their own keyboard-accessible horizontal scroll area. The action column stays at the trailing edge. The onboarding header can wrap at 320 px. | At 844 px landscape and 1024 px, open a populated Partners or Disputes list. Scroll the table horizontally. Verify Manage, Password Link and View details can be reached. At 320 px, open and dismiss Onboard New Partner. |
| Admin and Partner Bookings | Mobile booking references, WhatsApp links and View booking have larger tap areas. Search text uses 16 px on phones. Report deep links apply the date range before the first list request. | At 390 px, tap a reference, open View booking, check the WhatsApp link in the header and manifest, and close the dialog. Find a booking using the search field. Try a booking with a long name and repeat the flow in Arabic and in landscape. |
| Login and Staff Invitation | Login presents Welcome back as the main page heading. Phone email and password inputs use 16 px text. A missing or malformed invitation shows an immediate error and uses no validation request. | At 320 px on a phone, focus Login's email and password. Open a valid invitation from a staging user and verify the role and form appear. Open an incomplete invitation and verify the error appears immediately. |
| Admin Products | A deep-linked editor starts with a server-read product and its categories when available. The product list waits behind the editor. Pricing, media, schedule and other secondary modules load on demand. Publish checks load when Review & publish opens and have an inline Retry. A newly opened tour closes directly until the user edits it. On narrow phones the top tabs wrap, and the preview button uses a compact icon with an accessible name so the dialog title has room. Delayed validation focus respects a user who has already moved to another field. | Open a tour with a long name at 320 and 390 px, reach each tab, and open the preview using the eye icon. Open Review & publish, then return to Details & media. Create a tour, submit an invalid cutoff, correct it and move to Location. Verify focus follows the current error and stays with your edits. Close a new untouched tour, reopen and edit its name, then test both Keep editing and Close form. |
| Public tours, landing and Photo Credits | Touch screens use native scrolling. The public page tree stays mounted after hydration. The tour detail image uses device-sized variants when its source supports optimization. The public tour dialog loads when opened. The landing poster paints ahead of video, and data-saving or reduced-motion profiles can stay on the poster. Photo Credits prioritizes its first image and sizes thumbnails for the grid. | On a phone, reload the public catalog, search, open tour details, and scroll the detail. On the landing page, test reduced motion and a slow connection. Scroll Photo Credits and open its source links. Verify a voucher using a valid staging link and a separate unknown reference. |
| Partner Catalog, Partner Wallet, Admin home and Partner Finance | The first authenticated data read runs on the server for the Catalog list, Wallet account, Admin dashboard and default Partner Finance month. The browser can recover when the read fails. The Catalog avoids a duplicate initial browser list read. | Reload each page cold. On Catalog, search, paginate, and open a tour. On Partner Wallet, open Top Up, switch tabs and cancel. Use Refresh on the Admin dashboard. In Finance, switch periods and open Payment Terms. Use a staff account to check its own home and use Admin Wallets to check the review queue. |
| Readiness, Finance, Notifications and Arabic | Readiness keeps summary cards mounted while counters load. Finance reserves space across loading, settled and empty states. Notifications starts with loading feedback and shows an error when loading fails. The first Arabic document carries route-relevant message templates, with lower-priority loading for the remaining catalog. | Throttle and reload each page. Watch that filters and tab controls stay in place. Change a filter and confirm the correct values appear. Switch to Arabic on Admin home, Catalog, Wallet and Finance, then reload and repeat the main action in RTL. |

### Automated verification

- Production build passed, including the final editor adjustments. Type checking passed. Lint passed. Localization checks passed.
- API unit run reported 342 passing tests. The owned-schema API integration run reported 22 passing tests and exited successfully.
- The first full Bookings, Readiness and Tour Editor Playwright run reported 34 passed and 7 failed. Six of those failures also occurred on the original web build. The create form's validation focus fix then passed nine repeated checks covering draft creation, invalid cutoff and close behavior.
- The final focused retest passed 6 tests, including both phone Manifest paths, the tour close guard, cutoff validation, draft creation and the mobile editor tab inventory. The editor accessibility scan reported zero violations in the tested dialog state.
- The final broad rerun had 36 passes and 5 failures.
- The remaining baseline failures covered the old Upload File control and withdrawal dialog labels, the expected pickup time in the compact Booking row, field-specific detail in a simulated partial price failure, and the expected document-readiness warning. The failing assertions were not counted as verified flows.
- The final editor touch run reached all five tabs at 320 px in English and Arabic, at 390 px in English, and at 844 × 390 px in landscape. Each of those checks had zero dialog or page horizontal overflow.
- 53 desktop and 53 throttled-phone visits completed, plus 424 viewport scans, 17 Arabic visits and 29 touch probes. The primary visits recorded 0 uncaught page errors and 0 hydration warnings. The viewport scans found 0 cases of document-wide horizontal overflow.
- Reports header actions fit the card on 8 of 8 checks across phone widths, dark mode and Arabic. The focused booking tests checked date and role handoff. The Android-size touch harness observed the following row-action results.
- /disputes at 844 × 390 px was reachable.
- /partners at 1024 × 390 px was reachable.
- /partners at 320 × 390 px was reachable.
- /email-center at 320 × 390 px was reachable.
- The initial Partner Catalog logged 1 upstream list read and 0 browser list reads.
- The editor deep link opened Basic Details with 0 table requests and 0 publish-check requests. Opening Review & publish started its check.

### Deployment follow-up

These are local production-build measurements. Check keyboard focus and text entry on physical iPhone Safari and Android Chrome. Measure the real public video and repeat the staging smoke on the shared DigitalOcean host under its existing traffic.
