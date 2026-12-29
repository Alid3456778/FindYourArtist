# Gallery navigation and password visibility update

Built on the Dec 28 booking confirmation email release. The website's page-specific
HTML, CSS, JS and existing MongoDB schema are retained.

## Install

1. Back up your current project and keep your own `.env` and database.
2. Extract this ZIP. If you already installed the booking email update, you can
   replace only these application files (relative to the project root):
   - `server.js`
   - `public/artist.html`
   - `public/login.html`
   - `public/register.html`
   - `public/admin-partner-form.html`
   - `public/admin-users.html`
   - `public/assets/css/common.css`
   - `public/assets/shared/common.js`
   - `public/assets/js/artist.js`
   - `public/assets/js/admin-partner-form.js`
   If you did not install the previous email release, use the full project,
   including the `lib/` and `templates/` folders, while preserving your
   `.env`, database and any more recent local customizations.
3. Run `npm start` and hard-refresh the browser (Ctrl+F5). No new dependencies,
   environment variables or database migration are required for this update.
   A fresh installation requires `npm ci`.

## What's changed

- Public artist portfolio: open any photo and use left/right arrows or the keyboard
  arrow keys. The viewer cycles through all portfolio photos, even those hidden
  behind View all on mobile. It displays the current image count. A single-photo
  portfolio has no arrows. Close with X, Escape or clicking the backdrop. Existing
  watermarks remain visible and profile photographs stay non-zoomable.
- Password controls: login (all roles), customer registration, admin's partner
  create/edit form and customer password reset dialog each have an accessible
  show/hide eye button. Passwords start masked and are masked again on submit.
- New passwords: 8–10 characters or longer, minimum 8. The server enforces
  this minimum even for requests that bypass HTML validation. The existing
  bcrypt 72-byte maximum is retained to avoid truncation; no 10-character cap.
  Existing passwords work unchanged. Partner editing can leave the password
  blank to retain the existing one. Longer unique passwords are recommended,
  particularly for privileged accounts.

The arrow controls are editable in the artist.html template; the password
labels, hints and eye controls are in their corresponding HTML files. Reusable
interaction and styling are in common.js and common.css.

Design references:
- https://www.w3.org/WAI/tutorials/carousels/controls/
- https://design-system.service.gov.uk/components/password-input/

Tests: npm test, test/api.cjs, test/ui-contract.cjs and
test/portfolio-watermark-ui.cjs. Payment, ImageKit and Gmail integrations
were tested using local fixtures rather than live accounts.
