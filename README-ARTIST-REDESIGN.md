# Find Your Artist – updated public artist pages

This update implements the two mobile design references supplied on December 29, including a coordinated responsive desktop layout. It builds on the existing discovery, cancellation, interest-form, password, gallery, and booking-email features.

## Updating an existing website

Keep your `.env`, MongoDB database, credentials, and any local customizations. Back up before replacing files. If you installed the immediately preceding discovery/partner update, the relevant application files for this UI update are:

- `public/artists.html`, `public/artist.html`
- `public/assets/css/artists.css`, `public/assets/css/artist.css`
- `public/assets/js/artists.js`, `public/assets/js/artist.js`
- `public/assets/shared/artist-cards.js`, `public/assets/shared/common.js`
- `public/assets/images/artist-discovery-brush.webp`

The full project is included for a fresh install or cumulative upgrade. Use `npm ci` for a fresh install, keep your existing settings, start with `npm start`, and hard-refresh with Ctrl+F5. No new dependencies, environment variables, or database migration are needed specifically for this redesign.

## What remains functional

- Discover artists using search, category chips, and location permission. Results are still matched by the real service radius and sorted by distance after location search. The general directory still shuffles on refresh.
- Mobile artist cards use real, publicly approved portfolio images, not profile photos. Swipe or browse photos, and tap the artist card to navigate to the full profile.
- Existing admin-configured displayed starting/range prices and actual service prices remain separate. Service rows continue to link to booking the corresponding service; the server still checks availability and calculates payment.
- The profile uses the artist's actual profile photo, category, rating, experience, biography, pricing, portfolio, and reviews. Portfolio photos are zoomable and navigable; profile photos are not.
- The site does not invent verified badges, exact next available appointments, response times, or review data. The booking page validates availability for the selected service location. Existing mobile bottom navigation, customer Booking notifications, and account roles are preserved.

The makeup-brush decorative image was generated for the discovery header and compressed to a 720×540 WebP (about 41 KB); it is used only on the directory page.
