# Automatic booking confirmation email

## Install the update

1. Stop the Find Your Artist Node server. Back up your existing project.
2. Replace `server.js` with the updated file. Copy the **two new files** in
   `lib/` into your existing `lib/` directory (do not replace that entire directory).
   Copy the `templates/` directory into the project root alongside server.js.
3. Keep your current `public/`, `.env`, database and existing dependencies.
   Nodemailer is already in the app's package.json. If needed run `npm ci`.
4. Start the application with `npm start` (or restart the existing PM2 process).

No database migration or new dependency is needed.

## Existing Gmail settings

Use your already-configured Gmail account and Google App Password in `.env`:

```env
GMAIL_USER=findyourartist.in@gmail.com
GMAIL_APP_PASSWORD=YOUR_EXISTING_GOOGLE_APP_PASSWORD
```

Do not paste a real password into source code or share it in chat. If the Gmail
settings have already been filled, leave them exactly as they are. To test login
without sending an email, run:

```bash
npm run mail:verify
```

To send a diagnostic email to the configured Gmail inbox only:

```bash
npm run mail:test
```

## Test Mode versus Live Mode

- In **Live Mode**, a confirmed paid booking sends its email to the registered
  customer's email address saved on the booking.
- In **Test Mode**, the safe default sends the confirmation to GMAIL_USER and marks
  it [TEST], so a developer cannot accidentally email real customers.
- If you want to test the customer email delivery, add this **optional** line to
  your existing .env (replace the example with your own controlled test address):
  `GMAIL_TEST_CUSTOMER_EMAIL=your_test_email@example.com`
  Restart the server, sign in as a customer registered with that exact email,
  then complete a Razorpay Test Mode booking. Only that matching test customer's
  confirmation is sent to that address. Other Test Mode bookings remain redirected
  to GMAIL_USER.

A successfully captured payment creates a single durable email job in MongoDB.
The email is sent outside the checkout request; callbacks/webhooks can repeat
without creating a second job. Failed/unpaid checkout does not create an email.
The worker retries due queue entries automatically on server startup and every
minute. It also wakes immediately when payment is verified. An SMTP failure does
not cancel a confirmed appointment. Normal queue retries are lease-protected,
but SMTP cannot promise exactly-once delivery after a process dies following
provider acceptance. Use `npm run mail:retry` to process due queue entries manually.

The email includes the booking ID, artist, selected services/quantities, appointment
in IST, total, advance, balance and a signed-in booking/receipt link. It is branded
HTML with a plain-text fallback. Edit fixed wording and styling in
`templates/booking-confirmation.html`; leave the `{{...}}` keys intact.
This template is server-only and does not belong in public/.

Verified with local simulated Gmail/Razorpay tests, not a real transaction or
live email. Run the above diagnostics on your own configured account before launch.
