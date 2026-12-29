# Gallery arrow and mobile profile update

For the December 29 Find-Your-Artist-New-Artist-UI version.

## Install

1. Back up the project and extract the update ZIP into its root (the folder that contains server.js).
2. Allow the seven files inside public/ to replace the matching files. Do not delete the rest of public/.
3. Keep .env, MongoDB, server.js, and dependencies unchanged.
4. Restart npm start if needed and use Ctrl+F5 (or refresh/clear the page cache on mobile).

## Changes

- Consistent blush-white circular carousel buttons with centered burgundy SVG chevrons, 44px touch targets, focus and hover states, no icon-font or new dependency.
- Artist directory buttons remain below the compact watermarked photos so neither button covers the photo; featured galleries and the expanded portfolio use vertically centered navigation.
- Touch arrows advance one photo per tap, even immediately after swiping. Keyboard and mouse navigation still work.
- Mobile artist profile (650px and narrower): Profile, Services, Portfolio, Reviews. Desktop retains Portfolio above Services and Reviews. Section reading and focus order follow the layout when the viewport changes.
- Existing portfolio images, watermarks, booking URLs and prices are unchanged.

The update contains only frontend files; no database or payment changes.

Design reference: https://lucide.dev/icons/chevron-right (clean outline chevron style). The buttons use small inline SVG paths and the existing FYA theme.
