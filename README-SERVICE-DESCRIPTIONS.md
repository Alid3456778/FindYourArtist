# Find Your Artist — service descriptions & category icons

This cumulative patch contains the evening December 29 UI updates (points 1–6) plus points 7–8. It is based on GitHub main b7f4c08, the previously checked working release. If you already applied the previous UI Refinement ZIP, you can still apply this patch.

## Install

1. Back up your project and database.
2. Stop the running Node.js server (Ctrl+C).
3. Extract the ZIP in the root of your existing project (where server.js and package.json are located). Replace matching files, merging public/ and test/ rather than deleting those folders. Preserve your existing .env, all other files, dependencies and database.
4. Start with `npm start`. Refresh with Ctrl+F5 (clear cached website assets on mobile).
5. Admin → Partners → Add/Edit Partner → Services. Each service now has an optional **Service description** field (up to 240 characters). Enter a short plain-text note and save the partner. Repeat for older services you want to describe.
6. Open that artist’s profile as a customer. The description appears directly under the service name. Empty descriptions do not create blank lines. Service prices and links still work as before.

## Data compatibility

Descriptions are stored in each service object within the existing MongoDB artist document. Existing service tuples without a description continue to work; no migration or new environment variable is required. The updated API supports a fourth tuple field: `[name, unit price in INR, max quantity, description]`. An older API client that omits it preserves the old description when the service name matches. Clearing the field explicitly removes it. Input length and plain text are validated server-side and safely displayed without interpreting markup. Booking calculation, payment logic, and historical booking snapshots remain unchanged.

The four circular Makeup, Mehndi, Nail and Hair icons are exact crops of the supplied reference, without the text underneath. The existing compact WebP asset filenames remain the same, and both the directory filter and service/category icons use them. Unknown custom categories retain the neutral fallback rather than using a mismatched photograph. The evening carousel, pricing, homepage and portfolio ordering updates are retained.

## Checks

- Full API suite against an isolated MongoDB replica set: create, edit, legacy inputs, blank clear, validation and unchanged checkout math.
- Full browser UI contract for backend/admin update; focused combined browser checks for mobile/desktop service descriptions, old/empty rows, exact icon mapping, safe text, category filtering and original service navigation.
- `npm test` passed (all 28 page/asset/shell checks and mocked provider/unit tests).
- No live provider or production data operation performed.
