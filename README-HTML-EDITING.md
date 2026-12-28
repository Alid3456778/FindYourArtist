# Edit Find Your Artist without changing JavaScript

All 26 pages are normal, editable HTML files. Each uses its own stylesheet in
`public/assets/css/` and JavaScript file in `public/assets/js/`.
The server and its payment, database, booking and authentication code are unchanged.

## Where to make changes

| What to edit | File |
| --- | --- |
| Homepage hero, search, Explore services title, How It Works and links | `public/index.html` |
| About, contact form, policy, login, registration | matching `public/<page>.html` |
| Artist search/filter controls, static labels, profile layout | `public/artists.html`, `public/artist.html` |
| Checkout labels, service/address form, calendar, summary and Pay button | `public/book.html` |
| Receipt/booking details and customer bookings | `public/booking.html`, `public/bookings.html` |
| Admin forms, dashboard metrics, filters, fixed labels | matching `public/admin-*.html` |
| Partner profile, order and calendar layouts | matching `public/partner-*.html` |
| Header, navigation, footer and contact links for all pages | `public/assets/shared/shell.html` |
| Page-specific styling | `public/assets/css/<page>.css` |
| Shared colors, typography and controls | `public/assets/css/common.css` |

### Example

In `public/book.html`, change the visible button copy:

```html
<button class="btn primary full" type="button" data-action="pay" id="payAdvance" disabled>Pay advance →</button>
```

You can change **Pay advance →** to another label or move the button within the
page content. Keep the data-action, id, input names and other identifiers used
by the matching JavaScript. No AI or JavaScript change is needed.

### Dynamic data (do not delete the binding markers)

Names, prices, status, services, booking history and other database information
cannot be hardcoded. In the live HTML, these are marked with comments such as:

```html
<h1><!-- bind:artist-name --></h1>
```

The matching page script fills that position once its scoped API request returns.
You can wrap it with your own fixed text or styling and move it, but keep the
marker. Inputs use readable `data-bind-value` attributes. Lists may use
`data-bind-html`. These are populated by the matching page JS.

Repeated rows/cards, or conditional sections such as reviews, errors and the
cancellation form, remain editable HTML `<template>` elements near the bottom of
the page. There, `{{key}}` marks a dynamic value. Keep those keys and IDs intact.
Some templates use `<script type="text/html">` to avoid premature browser parsing;
they are HTML, not executable JavaScript. Edit their markup and fixed labels.

### Common header/footer

Edit `public/assets/shared/shell.html` once and run this from the project root:

```bash
npm run sync:html
```

This copies common static HTML to the 26 pages at build time. There is no extra
runtime request for the shared layout. Account-specific visibility, profile routes,
unread counts and the copyright year remain dynamic. The footer contact details
are also copied to Contact. Don't separately edit the generated shared-shell
blocks unless you intend the next sync to overwrite those edits.

### Run and test

Keep the existing `.env` and database, and back up your working tree.
Run `npm ci --omit=dev` and `npm start` from the project root. Do not open
HTML via file:// because API routes and maps require the Node server.

The latest security fixes and corrected watermark script are included. Keep
the existing PARTNER_ID_DOCUMENT_KEY if identity documents have been stored.
No new environment variables are required by this HTML update.
Use `npm test` to check the source, and the browser/API tests in `test/` for
end-to-end changes. Live provider accounts were not used in local tests.
