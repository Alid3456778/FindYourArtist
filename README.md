# Find Your Artist

One Node/Express app. Start at `server.js`; all 28 UI pages, the current branding and the styles are in `public/`. Each page has its own HTML, `assets/css/<page>.css` and `assets/js/<page>.js`. Page-specific API requests, rendering, state and event handlers live in the matching `assets/js/<page>.js` file. The obsolete monolithic `assets/ui.js` and `assets/ui.css` have been removed. Shared code under `assets/shared/` contains only reusable request transport, state binding, header/footer, notifications, and map/location helpers. The app serves them and `/api` from the same origin. It uses MongoDB Atlas through Mongoose's connection and MongoDB transactions for booking integrity, Razorpay Standard Checkout for the advance, Nodemailer/Gmail for booking emails and the Contact form, ImageKit for partner photos and OpenFreeMap and Leaflet-compatible map providers for service-address pins.

## Start on Windows

Extract the whole ZIP. When upgrading, back up and replace the entire `public/` directory instead of merging it, so retired asset files cannot linger. Keep your existing private `.env` and database. Open PowerShell in the folder with `server.js` and use Node.js 22.12+ (22 or 24 LTS).

```powershell
npm ci --omit=dev
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

For basic account and admin functions, fill in `MONGODB_URI` (an Atlas database user's URI), keep or set `MONGODB_DB`, and set a one-time `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, and `ADMIN_PASSWORD` (at least 8 characters; use a longer, strong unique password). Allow your current IP in Atlas for local testing. MongoDB must be Atlas or a **replica set** for transactions; a standalone local server will not support booking writes.

```powershell
npm run create-admin
npm start
```

Open **http://localhost:3000/login.html**. Remove the admin bootstrap variables from `.env` after creating the account. Customer registration is on `public/register.html`; the sign-in page links to it. A normal sign-in opens the account’s profile. Admins create partner accounts from the existing Partners screen. Do not copy an earlier UI folder over `public/`; it does not contain the API integration.

## Configure integrations

| Integration | Environment / setup |
| --- | --- |
| App | `PORT`, `APP_ORIGIN`, `NODE_ENV`. `APP_ORIGIN` must exactly match the address used in the browser. For public access set `NODE_ENV=production` and an HTTPS origin. Set `TRUST_PROXY_HOPS` only to match the real trusted proxy count. |
| MongoDB | `MONGODB_URI`, `MONGODB_DB`. Use a least-privilege database user and a restricted IP access list. Retain database backups before taking money. |
| Razorpay | `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Start with matching test-mode keys and enable automatic capture. On your public HTTPS test deployment configure `POST /api/razorpay/webhook` for `payment.captured`, `refund.created`, `refund.processed`, and `refund.failed`. The webhook secret is set separately in Razorpay. Never put the key secret or webhook secret in JavaScript under `public/`. |
| Gmail | `GMAIL_USER`, `GMAIL_APP_PASSWORD`. Optional. Test-mode confirmations are redirected to the configured Gmail inbox by default; live confirmations go to the booking customer. Optional GMAIL_TEST_CUSTOMER_EMAIL lets one matching registered test customer receive their own test confirmations. See the Gmail setup below. |
| ImageKit | `IMAGEKIT_PRIVATE_KEY` for uploading profile/portfolio photos. Only asset URLs and file IDs are stored in MongoDB. The server validates and re-encodes images before upload. |
| Customer-facing support | Add the two approved public numbers as `tel:` links in the `booking-support` template in `public/book.html` and `public/booking.html`. Keep the numbers in sync. The same booking markup appears in the downloadable receipt. No placeholder numbers are published. |
| Map tiles | `MAP_PROVIDER=openfreemap` (default) uses a key-free OpenFreeMap map with attribution. `MAP_PROVIDER=osm` uses attributed OpenStreetMap tiles with a browser referrer. If your origin is denied or the service is unavailable, configure `MAP_PROVIDER=maptiler` and an origin-restricted `MAPTILER_PUBLIC_KEY` on a plan that permits your website and raster tile usage. Map keys published to the browser must be intended for public use. `MAP_PROVIDER=off` disables maps; customers can use their device location, and new partner locations require an enabled map provider. |

[Razorpay webhook setup](https://razorpay.com/docs/webhooks) documents delivery and retry behaviour.

Without payment keys the booking request fails closed, with no charge. With test keys, verify captures, duplicate webhook delivery, expiry, late capture and refunds before switching to live keys. Without an ImageKit key the profile still works without photos, but upload is disabled at the server.

## Razorpay test → live checklist

1. Use `RAZORPAY_MODE=test`, keys starting with `rzp_test_`, and a **separate test database**. On a hosted HTTPS test origin, run a full test booking, check the captured payment and webhook success in the Dashboard, then run a test refund. Test card details come from Razorpay's test-mode docs.
2. Complete merchant activation/KYC and verify the website domain with Razorpay as required. In **Live Mode**, enable **automatic capture** and create the live webhook `https://YOUR-DOMAIN/api/razorpay/webhook`. Select `payment.captured`, `refund.created`, `refund.processed`, and `refund.failed`, and configure a distinct live webhook secret. Do not reuse the test webhook credentials.
3. In the deployed environment set `NODE_ENV=production`, `APP_ORIGIN=https://YOUR-DOMAIN`, `RAZORPAY_MODE=live`, the matching `rzp_live_` key ID and corresponding secret, and the live webhook secret. Use a clean production `MONGODB_DB`, bootstrap its admin and add real partner data. Test bookings must not be copied into production; the app refuses live startup if it detects test payment orders. Restart. Run `npm run payments:verify` from the deployed app environment. It checks API authentication without creating an order or charge. Verify webhook delivery separately from the Razorpay Dashboard.
4. Do an authorized live booking and verify its capture, confirmation and webhook delivery in both the website and the Dashboard before opening to customers. When checkout is still pending, the booking page checks the provider through the backend; browser messages alone cannot mark it paid. A logged-in customer must own the booking to request reconciliation. No live payment has been run as part of this package.

Official references: [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/), [webhook signature and secret rotation](https://razorpay.com/docs/webhooks/validate-test/), [Razorpay test/live guidance](https://razorpay.com/docs/payments/route/faqs).

### If checkout returns HTTP 502

`POST /api/bookings` creates the Razorpay order before the payment window opens. The booking page shows a safe error code and reference now, and the server log shows the provider HTTP status when available. Keep your key secret and webhook secret private; do not paste your `.env` file or raw provider response.

- **RAZORPAY_AUTH:** In the same folder where you start the app, run `npm run payments:verify`. Use a matching key ID and key secret for `RAZORPAY_MODE` and restart the app after changing them.
- **RAZORPAY_ACCESS:** Check that the Razorpay account can create orders in the selected mode. On localhost, use Test Mode; live mode requires the deployed HTTPS origin.
- **RAZORPAY_RECEIPT / RAZORPAY_ORDER_MISMATCH:** Share the code and error reference with support. Razorpay gets a separate unique receipt reference so restoring a database or resetting test booking numbers cannot reuse the provider reference.
- **RAZORPAY_REQUEST_REJECTED** during **check_credentials**: Razorpay rejected the read-only Orders request, so no booking data or amount was involved. Check that both values come from the same mode and account; if the error persists with a matching pair, give Razorpay support the command, HTTP status, and approximate time (never your key secret).
- If `payments:verify` passes but checkout still fails, send the error code/reference and the matching console line, not secrets. The read-only check does not create an order or verify webhook delivery.

## Set up a personal Gmail sender

1. Turn on **2-Step Verification** for the intended Gmail account in Google Account security. Open [Google App Passwords](https://myaccount.google.com/apppasswords), create one named **Find Your Artist**, and copy the 16-character App Password into `.env`. Do not use your normal Google password or put credentials in the public folder. If App Passwords are unavailable on the account, follow [Google's account eligibility guidance](https://support.google.com/accounts/answer/185833); do not disable account protection just to enable SMTP.
2. Set `GMAIL_USER` to the Gmail address and `GMAIL_APP_PASSWORD` to the generated password (spaces are accepted and stripped). Restart the server after changing either value. The authenticated Gmail address is the sender and reply-to address.
3. Run `npm run mail:verify` to check SMTP login without sending. Run `npm run mail:test` if you want to send a test email **only to your own configured inbox**. Neither command needs MongoDB or Razorpay. Check port 465 egress on the actual deployment if local SMTP works but hosted SMTP does not.
4. Test another payment in Razorpay Test Mode. The confirmed booking queues a `[TEST]` email to your own inbox by default. To test the actual customer-address flow, set the optional `GMAIL_TEST_CUSTOMER_EMAIL` to your own controlled test-customer address, register/sign in with that address and restart. Only that exact registered address can receive a Test Mode confirmation; all other Test Mode confirmations still go to the configured Gmail inbox. In Live Mode, customer booking emails are queued after verified capture and confirmation. No email goes out merely for starting checkout. A mail failure never reverses a payment or booking.

The MongoDB outbox stores the send state and retries transient failures with a delay. The server automatically processes queued and due retry messages at startup and every minute, and nudges the queue immediately after verified payment. No dedicated worker, scheduler or cron job is required. Run `npm run mail:retry` to process due messages manually. Pending/failed checkout attempts never queue confirmations; the unique outbox job and MongoDB leases protect against repeated callback/webhook sends. SMTP delivery itself is not exactly-once if a process dies after acceptance but before recording success. The email has both HTML and plain text versions; edit the presentation in `templates/booking-confirmation.html` (outside public). Gmail acceptance does not guarantee inbox placement; if delivery stalls, check spam, the hosting mail policy, and the SMTP result. For a customer-facing launch I recommend a dedicated business inbox, because customers see and can reply to the sender address. See [Nodemailer's Gmail notes](https://nodemailer.com/usage/using-gmail).

## Maps and slot troubleshooting

- Restart after upgrading. The supplied screenshot showed the tile provider returning HTTP 403. The prior app response suppressed the browser referrer. The default now uses the separate [OpenFreeMap service](https://openfreemap.org/quick_start/) without a key. If you prefer the optional OpenStreetMap raster layer, the code sends the origin on tile requests and does not render blocked error tiles. If your site still receives a 403, do not proxy or retry around it; use an authorized map provider. Follow the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/) and [MapTiler public-key origin controls](https://docs.maptiler.com/guides/developer/credentials/api-key/).
- On Find Artists, browse Pune artists or click **Find artists near you** and allow location access. The directory shows artists who cover the device location, closest first, with no map or PIN required. If access is denied, browse by artist name, service, or area. Use your location only if the appointment will take place there. A successful nearby search carries the location in the same tab to booking, where the customer can adjust the service location and enter the required six-digit PIN. On Admin → Partners → Add/Edit, clicking the map fills the partner’s base coordinates. Both forms use map selection (or device location in customer checkout) and never show manual coordinates. Existing selected locations are retained if the map is unavailable; new partner locations must be selected on a working map.
- Checkout opens the next day with a bookable slot for the selected address, even when today is closed or too close to the appointment. A manually selected unavailable day explains whether the issue is working days, time off, the minimum notice, or occupied times. The start/end range and optional time-of-day label are preserved. Radius, minimum 3-hour notice, 30-day horizon, existing holds and travel buffers still apply.
- All customer, partner and admin order views use only **Confirmed**, **Completed**, and **Cancelled**. Unpaid checkout attempts are not orders; they remain internal until payment is verified.

## How it fits the latest SRS

- Launch service area: Pune. A pin and address PIN code are required. Coverage is enforced against the artist's own radius before holds. GeoJSON is longitude first. Dates and phone visibility use Asia/Kolkata.
- Latest owner update: customers may choose **multiple services in one booking**, all for the same artist and explicit slot. Admin sets the maximum selectable quantity for each service. Existing service definitions and bookings without quantity use 1; existing order prices are not recomputed. The backend validates quantities and calculates line totals, one slot surcharge, and the 20% advance in paise. No service-duration or exact/window fields were reintroduced.
- **Booking statuses:** only Confirmed, Completed and Cancelled are displayed in booking/order history. Confirmed requires verified online capture. The assigned artist marks Completed after the work is done, explicitly confirming completion and receipt of the offline balance in a confirmation prompt. Admin can override the status on a paid order; status management is distinct from payment/refund management. Reopening a mistaken partner completion clears its attached offline balance claim, not a separately recorded admin balance or verified online payment. Admin may reject an unrefunded cancellation with a reason; the order remains Confirmed and the partner may complete it. Earlier unpaid attempts are never shown as bookings.
- On failure or closed checkout, the API checks the same Razorpay order before releasing its hold. An authorized or captured transaction is not released as a failed attempt. If the app loses connectivity or the browser closes outright, the hold has an expiry fallback. Only booked times from confirmed orders are shown as disabled **Booked** slots; the server still prevents overlapping in-flight checkouts. A late capture after release follows the verified late-capture refund path.
- Only one unexpired unpaid checkout is allowed per customer, including across concurrent devices and different artists. The 10-minute hold and neighbor travel checks are transactional and serialized per artist by a MongoDB document write. Exact slot ranges can be arbitrary minutes, so the app checks overlap instead of rounding to 30-minute blocks. Eligibility stops at the hold deadline even though the payment record remains available for late webhooks. If a late payment cannot secure the slot, the app requests a provider refund through a durable intent.
- The site collects the 20% advance only. The remaining balance is paid directly to the partner and recorded after completion. There are no platform payouts or commission calculations. The downloadable receipt is not a GST tax invoice.
- Customer cancellation is a request for admin review. A captured advance on a customer-cancelled order is flagged for review. Admins can request a refund through Razorpay. Changing an order status manually does not initiate a refund or alter the verified payment record. Customer/partner invoice and contact access is checked server-side.
- Admins edit slots from the partner form; partners save their own days off. The previous reassign/reschedule controls and dashboard phone-number form are intentionally absent. The home banner uses the supplied logo and Browse artists CTA from the delivered UI.
- Monthly totals use the appointment month. Partner earnings are gross captured/recorded amounts on completed orders less recorded refunds; they are not payouts.

## Verification and launch checks
Install development dependencies with `npm ci` before running the full test suite.

```powershell
npm test
npm run test:api
```

The API suite starts a temporary local MongoDB replica set and uses an isolated database with mocked Razorpay and SMTP. Its first use downloads a MongoDB binary. Alternatively set **TEST_MONGODB_URI** to a disposable replica-set URI if that download is unavailable. Never point the test script at a live database. The payment unit tests do not contact Razorpay.

### Homepage, mobile and cancellations

- In **Admin → Categories**, use Add category, Hide/Show, or Delete. Deletion removes the category from the catalog and new partner assignments, but preserves existing partners and bookings. Artists in it cannot receive new bookings until reassigned or the category is added again. Re-adding the same name (case-insensitive) restores it. New and restored categories appear last across the admin and public catalog; Hide/Show does not change their position.
- In **Admin → Partners**, use **Feature on home** to toggle the homepage section. Existing artists default to unfeatured. A featured artist still needs a visible category and cannot be banned. The public directory is separate.
- Mobile artist portfolios show four photos in a two-column preview, with **View all** for the rest. The portrait is unchanged. The mobile bottom navigation uses **Sign in** or the signed-in role’s **Profile** link. Admin slot controls show AM/PM; stored times stay in 24-hour `HH:mm` for compatibility.
- After confirmation, partners see only the customer's name and service address. Customer phone and email are not sent to partners.
- For new customer cancellation requests, the refund entitlement is snapshotted on the captured online advance using time remaining until the scheduled appointment start when the customer submits: 48 hours or less = none; more than 48 hours through seven days = 50%; more than seven days = 100%. Admin must issue the recorded policy amount (less any already-refunded amount); exactly 48 hours has no refund, exactly seven days has 50%. Existing recorded requests without an appointment-policy snapshot retain their previous confirmation-based terms; existing refund intents and processed refund evidence are not changed. A customer request does not move money or free a confirmed slot. Admin reviews it. A refund-due booking becomes Cancelled when Razorpay accepts the refund (processing or processed); if no refund is due, use **Approve cancellation without refund**. For older cancellation requests without recorded timestamps or with invalid snapshots, check the booking records manually before deciding how to resolve them. Provider-requested late-capture handling is separate.
- The customer Artists directory shuffles its public listings on every page load, independently of the server catalog cache. Search and category filters preserve that order until the next reload; nearby results retain closest-first order.
- Public home and directory catalog data is cached in memory for up to 15 seconds and invalidated by site admin updates. This does not cache bookings, accounts, or live availability. Images are lazy-loaded where possible, and local static images may be reused for one hour. Page-specific responses avoid loading unrelated database records. Network or provider delays can still occur.

Before accepting real bookings: run a Razorpay test checkout and refund from the hosted site; verify the webhook and HTTPS/geolocation; upload an ImageKit test photo; confirm your Pune coverage, public support numbers and client-approved legal/policy text; make a database backup; then obtain client sign-off and complete provider setup. A successful local test does not verify those external accounts. Sign-off, live deployment and final legal policy are outside this package.

The default `npm test` includes the page-structure and asset-reference checks as well as mock payment checks. They verify that all 28 pages own their stylesheet, script and scoped API request, and that the current bundled image assets exist with valid WebP headers.

The optional `test/ui-contract.cjs` browser check uses Playwright with intercepted
API and payment calls. To rerun it locally, install Playwright without saving it
as an app dependency (`npm install --no-save playwright`), install Chromium
(`npx playwright install chromium`), and run `node test/ui-contract.cjs`.

### Contact and site footer

- **About** and **Contact** are separate pages. Contact is available to guests and signed-in visitors.
- The form uses the existing server-side `GMAIL_USER` and `GMAIL_APP_PASSWORD`. The configured Gmail is the sender; mail is delivered to `findyourartist.in@gmail.com`. Replying uses the visitor’s reply address. No password is exposed to the browser, and the form never sends an automatic reply to the visitor.
- After replacing the files and restarting, run `npm run mail:verify` to check SMTP login. Then submit a message from `/contact.html` and check the business Gmail inbox (and Spam). The browser shows success only when the SMTP server accepted the message, not when it arrives in the inbox. If SMTP is unavailable, visitors can use the listed phone or email link instead.
- Contact details appear in every shared footer. The mobile footer uses icons with accessible names; desktop shows both icons and details. The footer layout follows the grouping in the [USWDS footer pattern](https://designsystem.digital.gov/components/footer/).
- Artist photos in public profiles and checkout use bounded frames. Portfolio photos open a keyboard-accessible modal and close by tapping outside, clicking the close button, or pressing Escape. Artist profile photos on checkout and booking details are static and cannot zoom. The homepage uses the original category artwork in uniformly sized tiles.

### Latest order management, quantities, notifications and photos

- **Partner:** open Orders or an individual order. After the appointment has started, choose **Complete order** when the work and offline balance are finished. The confirmation dialog requires an explicit check; Keep confirmed (or Escape) leaves the order unchanged. Partners cannot cancel or change an order to any other status, including via a direct API call. Customer cancellation requests remain for admin review.
- **Admin:** open Orders → Details → Order status. Select one of the three statuses, enter a reason, and confirm. This is an audited order override, not a refund or balance-payment action. Unpaid attempts cannot be changed into paid orders. Restoring a cancelled order is blocked if it conflicts with another booking, no longer fits the future schedule, or has a refund in flight or recorded. The existing refund/approval controls remain separate.
- **Service quantities:** open Admin → Partners → Add/Edit Partner → Services. Enter the unit price and maximum quantity (1–100). The customer selects one or more services within one artist's slot and adjusts each selected quantity. Existing orders retain their historical unit prices and quantities (default 1). All booking histories show quantities, and order details/receipts show itemized totals.
- **Private partner identity proof:** Admin → Partners → Add/Edit Partner has an optional identity document upload (one JPG, PNG, WebP or PDF, up to 5 MB). Choose the document type; use masked Aadhaar or an alternative ID with the partner's consent. Upload/replacement/removal is applied only when Save partner succeeds. Only a signed-in administrator can open the saved image or download the PDF. The proof is never part of the public profile, portfolio, partner dashboard or customer API response.
  - Keep the existing `IMAGEKIT_PRIVATE_KEY`. Generate one persistent encryption key: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Put its output in the existing private `.env` as `PARTNER_ID_DOCUMENT_KEY=<64 hex characters>`. Keep a secure backup; do not delete or rotate it without a migration. Restart with `npm start`.
  - The server encrypts each document with AES-256-GCM before ImageKit upload, marks the ciphertext private, and stores only restricted metadata in MongoDB. It uses short-lived signed ImageKit URLs **server-side** for retrieval and decrypts only after checking the admin session. PDFs download rather than execute inside the admin page; images open in a protected view. Replaced/removed ciphertext is queued for deletion (with retries). ImageKit needs Media read/write permission; do not send or expose secrets. Test with synthetic, non-personal documents before production; configure an approved retention policy and HTTPS. The files in ImageKit are encrypted text, intentionally not directly viewable there. [ImageKit private files and signed URLs](https://imagekit.io/docs/media-delivery-basic-security).
- **Notifications:** customer and partner alerts appear in the top-right and are claimed once per account; unread booking/order counts persist across browsers and sessions. Opening a booking or order list acknowledges the displayed records; opening a detail acknowledges that order only. Customer badges appear only on Bookings; partners have Profile and Orders badges, and admins have Profile, Dashboard and Orders badges plus a live dashboard activity panel (no automatic new-order popup). The system derives recent lifecycle events from paid orders for up to 90 days, starting when the upgraded server first runs; it does not flood users with historic bookings or retain every intermediate status override. MongoDB automatically creates the compact `bookingNotificationIndex` and its indexes. On first demand/restart and periodically for repair it streams recent booking changes; ordinary polls only catch up indexed recent updates with overlap. Exact unread counts are aggregated by booking ID in MongoDB; responses contain bounded recent events and unread/claim pages, rather than loading every 90-day booking into Node.js. A short per-account cache coalesces concurrent requests and hidden tabs pause polling. Existing read/claim receipts keep their IDs.
- **Partner ID:** visible on the partner's own profile and to admins in the partner list/edit form. Search Admin → Partners by the code or name. Short codes such as `FYAP-0001` are issued atomically and are permanent (the numeric part grows beyond four digits if necessary). Startup automatically backfills existing partners without changing booking or routing IDs. Admin search also accepts previous `FYA-P-...` codes, which remain private to admin; neither identifier is exposed in public customer artist responses.
- **Portfolio watermark:** new uploads and migrated older portfolio photos have the supplied artwork embedded into the actual stored image bytes. The public API does not return legacy unmarked portfolio URLs; the original remains visible to authorized staff/own partner until migrated. Profile portraits and private identity proofs are untouched.

### Migrate existing portfolio photos (one-time maintenance)

Before installing the new server on a live site, test with synthetic photos on a staging database and back up the database and originals. Stop website processes/admin edits throughout the migration, using your existing private environment file. The dry-run verifies ImageKit ownership, file size, format and watermark generation without writing to either system. Standard ImageKit `?updatedAt=...` cache timestamps are accepted and ignored for identity comparison; the authenticated current file URL is downloaded:

```sh
node --env-file-if-exists=.env scripts/watermark-portfolios.cjs --dry-run
node --env-file-if-exists=.env scripts/watermark-portfolios.cjs --apply
```

Only run the second command after reviewing the dry-run and confirming the target database; it uploads new watermarked WebP files to your existing ImageKit account and atomically replaces only successfully verified portfolio URLs in MongoDB. Rerun safely after correcting failures; already marked photos are skipped. Unsupported or mismatched files are left unchanged for staff to re-upload manually. Successful migration does not delete or alter originals. If a migration reports a failed copy with an upload ID, review that asset in your Media Library before cleaning it up.

Open several migrated galleries as a signed-out visitor and open a photo directly to verify the watermark is in the image bytes. Old URLs previously copied or cached may still deliver the original; neither embedding nor hiding them can recall existing copies. To review old URLs and check if any remain referenced in partner portfolio/profile/ID-proof fields, with the application still stopped or during a later maintenance window:
```sh
node --env-file-if-exists=.env scripts/watermark-portfolios.cjs --review-originals
```
Retain any still-referenced asset. For other originals, verify there is no use outside this application and keep a private backup if needed; then explicitly delete or privatize the chosen original in ImageKit Media Library and purge its old delivery URL from ImageKit's CDN. Do not delete a profile or ID proof. Cached copies outside ImageKit cannot be revoked. The migration never automatically deletes original assets. See [ImageKit cache purging](https://imagekit.io/docs/cdn-caching-and-purging).

Normal API JSON is limited to 32 KiB with compressed bodies rejected. Only a signed-in admin with valid CSRF may submit the bounded 10 MiB partner form (needed for a 5 MiB identity proof and compressed portfolio). The signed Razorpay webhook retains its own 128 KiB raw-body limit. A production Nginx configuration may add rate/request limits without breaking that admin upload path.

Sharp is now pinned to 0.35.6; run `npm ci --omit=dev` to install the updated lockfile before starting. Keep your existing `.env`, including the private identity-proof encryption key if already configured, and database. Back up the application and data before upgrading, replace the application files (including the new `lib/` directory), restart with `npm start`. New fields have backward-compatible defaults.

Additional local tests (use the same isolated MongoDB/browser setup above):
```sh
node test/notifications.cjs
node test/request-security.cjs
node test/partner-code.cjs
node --test test/portfolio-watermark.cjs test/partner-id-proof.cjs test/portfolio-migration.cjs test/raster-format.cjs
node test/portfolio-watermark-ui.cjs
```

### Partner interest
The login and registration pages link to `become-partner.html`. Submissions (name, phone, email and address) become private leads in MongoDB's `partnerInterests` collection, not artist accounts. The admin sidebar's Interested partners page lists leads with status filters, paging and New / Contacted / Closed dispositions. No message is sent automatically. Guests require a CSRF session, schema validation and a five-attempt per fifteen-minute IP rate limit; the honeypot silently drops bot submissions. Deduplication uses a hash of normalized email and phone: repeat submissions preserve the original contact details and disposition, with the same public success response. No new environment keys or migration required.
