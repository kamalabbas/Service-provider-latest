# Backend requests from the mobile app

Two small backend changes the app is waiting on. The app side of the first is already built.

## 1. Return to the app after a Stripe payment

**Problem:** after paying on Stripe's page, the customer lands on a web page and has to close the
browser by hand to get back to the app.

**What the app does now:** every API request carries the header `X-Client-App: mobile`. Stripe's page
opens in a browser that closes itself as soon as it is sent to `service-provider://payment-return`.

**What the backend needs to do:**

1. When creating a Stripe Checkout session for a request with `X-Client-App: mobile`, set:
   - `success_url`: `https://dev-api-sp.auete.store/app-return?operationId={operationId}&checkout=success`
   - `cancel_url`: `https://dev-api-sp.auete.store/app-return?operationId={operationId}&checkout=cancel`

   Requests without the header (the website) keep the current URLs.
2. Add a public page `GET /app-return` that immediately redirects (HTTP 302) to:
   `service-provider://payment-return?operationId={operationId}&checkout={success|cancel}`

   Only pass through an `operationId` that is a UUID and a `checkout` of `success` or `cancel`. A
   tiny HTML page with a "Back to the app" button linking to the same address is a good fallback for
   browsers that block the automatic redirect.

The app never trusts the `checkout` value: it always asks the server for the operation's real
status, so a hand-typed link can't mark a payment as paid.

## 2. Public reviews for a trader

**Problem:** people searching only see a trader's average rating and count. The written comments
are only returned to the trader and the customer of each job.

**What the backend needs to add:**

`GET /api/services/{serviceId}/reviews?page=1&pageSize=10` (or per provider:
`GET /api/providers/{providerUserId}/reviews`), for any signed-in member who can view the service.

Returns the provider's rated inspections, newest first, paged like other lists:

```json
{
  "items": [
    { "id": 123, "score": 5, "note": "Quick and tidy work", "ratedAtUtc": "2026-11-20T03:04:05Z",
      "serviceTitle": "Switchboard upgrades", "reviewerName": "Kamal A." }
  ],
  "hasMore": false
}
```

- `reviewerName` is the first name and last initial only. No phone, address, email or membership ID.
- Leave out reviews whose customer account is deactivated, or reviews an admin has removed, if
  that's a rule you want.

Once this exists, the app adds a Reviews section to the trader's page in Find (average, star
breakdown, latest comments and "See all reviews").
