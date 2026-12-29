# Find Your Artist – discovery, cancellation and partner interest update

This is the cumulative website release, based on the previous gallery/password and booking-email updates. It includes the requested code changes in points 4–10. The separate proposed artist profile redesign (point 11) is a visual concept awaiting approval, not included in this production code.

## Installation

1. Back up your project and MongoDB database. Keep your existing `.env` and all real provider credentials; the archive does not contain them.
2. Extract the full ZIP into a staging directory. Use the included project files as a cumulative replacement, including `server.js`, `lib/`, `templates/`, `public/`, and `scripts/`. If you made further local edits, review/merge those edits first. Do not overwrite your `.env`, live database, or environment credentials.
3. For an existing installation with the prior dependencies, restart the server (`npm start`). For a fresh folder, run `npm ci` first. Hard-refresh your browser (Ctrl+F5).
4. No new dependency, environment variable, or manual migration is required for this release. Startup automatically creates the new partner-interest collection/indexes. Existing partner/service prices are kept.

## Cancellation terms (new requests)

Eligibility is calculated server-side at the instant the customer requests cancellation, based on the time until the scheduled appointment start, rather than the time since booking:
- 48 hours or less before the appointment: 0% of the captured advance.
- More than 48 hours, up to and including 7 days: 50% of the captured advance.
- More than 7 days: 100% of the captured advance.

The estimate is displayed to the customer and the entitlement is recorded on the order. The admin must review cancellation and, when owed, issue the recorded refund through the existing Razorpay workflow. A request does not itself release the confirmed slot or send money. Existing already-recorded cancellation requests are kept under their previous terms; previously initiated and processed refunds are not recalculated. The remaining offline amount is not a payment the website can return.

## Artist discovery

- The mobile directory uses single-column portfolio-first cards inspired by the supplied card reference. Desktop uses a responsive grid. The homepage featured artists use the same card design.
- Each card uses actual approved public portfolio photos (not the profile picture). Swipe or use arrows/dots; only the selected image is loaded. Clicking the card body opens the artist profile. A missing public portfolio displays a placeholder, not a fabricated image.
- Artist cards and the existing profile show category, rating, experience and displayed pricing. Hair is labelled Hair Designer; the beauty categories use Artist. The public-facing base area is removed from cards/profile details; the base location and radius still power matching.
- Admin → Partners → Add/Edit partner → Display price range, immediately after Services. Use automatic service-based pricing, Starting from only, or Starting and ending. Starting/ending values are display-only; the existing service prices, quantities, slot surcharges and computed advance remain the source of actual booking totals.
- The full service row on the artist profile opens its corresponding service booking; it cannot be booked if the artist is unavailable.
- Existing photos without permanent embedded watermarks still need the approved watermark migration or re-upload before they appear publicly.

## Nearby artists

On the Artists page, the customer grants location permission. MongoDB `$geoNear` finds artist bases and calculates spherical straight-line distance. An artist is shown if the customer's coordinates are in their service radius and the artist/category is active and has working days/slots. Up to 100 matching artists are returned nearest-first. The visible result number reflects current search/category filters. This is location coverage, not a guarantee of appointment-time availability; the booking backend checks actual date, travel buffer, days off, slots and overlaps again. The normal browse list still shuffles on refresh. This requires HTTPS or localhost for browser geolocation.

## Partner interest

Login and registration both link to **Interested in becoming a partner?**. Visitors submit name, phone, email and address. This creates a private lead, not a partner account, and sends no automatic message. In Admin → Partner interests, review details and mark the lead New, Contacted or Closed. The guest submission uses input validation, per-IP throttling, CSRF protection, a honeypot and same-contact de-duplication; listing/status APIs are admin-only. Review leads manually and create an official partner account through the normal admin flow when ready.

## Other mobile updates

All three homepage benefits appear at mobile widths. Partner Orders and Partner Order detail show disclosure arrows for service addresses on mobile, with full addresses visible on desktop. Prior gallery zoom navigation and password eye controls are retained.

## Verification

Use `npm test` and the supplied isolated integration/browser tests: `test/api.cjs`, `test/discovery-api.cjs`, `test/discovery-ui.cjs`, `test/partner-interests.cjs`, `test/mobile-benefits-address.cjs`, `test/ui-contract.cjs` and `test/static-html-ui.cjs`. These use test fixtures; actual Razorpay, Gmail and ImageKit accounts require your own deployment-side test.
