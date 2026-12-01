# Mobile Checkout, provider reviews and saved cards

This handoff covers the mobile Checkout return, written provider reviews in **Find a service**, and the message shown when someone adds a card they already saved. Test against the API release that includes migration **V045**.

| Connection | Value |
|---|---|
| DEV API | `https://dev-api-sp.auete.store` |
| DEV admin dashboard | `https://dev-admin-sp.auete.store` |
| Mobile Checkout callback | `service-provider://payment-return` |

The DEV web app is the admin dashboard. Mobile Checkout returns through the API origin. The local demo uses its own `/billing` page for browser testing.

Send `Authorization: Bearer <accessToken>` on member API requests. Successful JSON responses use HTTP 200 and return their payload in `data`. The public `/app-return` route uses an HTTP redirect.

## 1. Return to the mobile app after Stripe Checkout

Set `X-Client-App: mobile` on these requests. Continue using each endpoint’s existing request body, permissions and eligibility rules.

| Action | Endpoint |
|---|---|
| Save a payment card | `POST /api/payments/cards/setup` |
| Buy or manually renew annual access | `POST /api/payments/subscriptions/checkout` |
| Upgrade annual access | `POST /api/payments/subscriptions/change` |
| Request an inspection | `POST /api/payments/inspections/checkout` |
| Request or replace a membership card | `POST /api/card-requests/checkout` |

### Start Checkout and resume the operation

1. Generate a nonempty `requestId` UUID for each new action. Persist it with its input. For a network retry of that action, reuse the UUID, the same body and `X-Client-App: mobile`.
2. Save the returned `data.id` as the pending operation ID for the signed-in account. Read `GET /api/payments/operations/{id}` until the operation needs user input or reaches an outcome.
3. At `requires_action`, open the returned HTTPS `checkoutUrl` in the browser session. Configure the app on Android and iOS to handle `service-provider://payment-return` and close the browser session when the callback arrives. Some operations, such as those covered by a complimentary allowance, can succeed without opening Checkout.
4. On callback or foreground resume, read the operation again as the original signed-in account. Use the operation’s verified status to update the UI. Keep the pending operation if the browser closes without a link, or if the app must refresh its sign-in first.

Stripe uses these DEV URLs for success and cancellation.

```text
https://dev-api-sp.auete.store/app-return?operationId=<uuid>&checkout=success
https://dev-api-sp.auete.store/app-return?operationId=<uuid>&checkout=cancel
```

The API validates the UUID and the `checkout` value before sending an HTTP 302 to the matching app URL.

```text
service-provider://payment-return?operationId=<uuid>&checkout=success
service-provider://payment-return?operationId=<uuid>&checkout=cancel
```

Accept only the expected scheme, host, UUID, and `success` or `cancel` value. Match the callback to the locally stored pending operation. Invalid query values on the HTTPS return endpoint produce HTTP 400. If the browser blocks the redirect, append `&fallback=1` to the HTTPS return URL to show a **Back to the app** button.

Treat `checkout=success` and `checkout=cancel` as browser outcomes. A successful browser return may arrive before the server finishes verifying payment. Closing the browser or returning with `checkout=cancel` can leave the operation in `requires_action`.

| Verified `data.status` | UI behavior |
|---|---|
| `queued` or `processing` | Show progress and retry the operation read with backoff. |
| `requires_action` | Offer to resume the existing Checkout. Use the existing cancellation flow if the user explicitly chooses to abandon an unpaid session. |
| `succeeded` | Check the expected result fields for this action, including `inspectionId`, `cardRequestId`, `refundRequired`, or `resultCode`, then refresh the affected screen. |
| `failed` | Show the failure and preserve the `errorCode` for diagnostics when supplied. |
| `review_required` | Show that the payment is under review and retain the operation ID for support. |

[Full payment contract and cancellation flow](21-payments.md#shared-checkout-and-operation-lifecycle)

## 2. Display written provider reviews

On the existing **Find a service → Service details** screen, add a **Reviews** section near the provider summary. Use the selected service ID from the discovery response.

```http
GET /api/services/{serviceId}/reviews?page=1&pageSize=10
Authorization: Bearer <accessToken>
```

This requires a signed-in member with full access and `services.view`. The service must be discoverable to that member. The API returns the provider’s submitted ratings and comments across their listings, newest first. Use each review’s `serviceTitle` to identify the listing associated with that inspection.

This example shows one five-star review.

```json
{
  "traceId": "example-trace-id",
  "code": "Success",
  "data": {
    "items": [
      {
        "id": 123,
        "score": 5,
        "note": "Quick and tidy work",
        "ratedAtUtc": "2026-11-20T03:04:05Z",
        "serviceTitle": "Switchboard upgrades",
        "reviewerName": "Kamal A."
      }
    ],
    "page": 1,
    "pageSize": 10,
    "hasMore": false,
    "providerAverageRating": 5.0,
    "providerRatingCount": 1,
    "ratingCounts": { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 }
  }
}
```

- Use `providerAverageRating`, `providerRatingCount` and the counts keyed by `"1"` through `"5"` for the summary. They describe all visible provider reviews, including those on later pages.
- Show each score, display name, date and available comment. Render `note` as plain text. Show score-only reviews when `note` is null. Format `ratedAtUtc` for the device locale and time zone.
- Use `reviewerName` as returned. The label normally contains the first name and last initial. Reviews from deactivated accounts are omitted from the feed and totals.
- Load subsequent pages only when `hasMore` is true. The default is page 1 with 10 rows. Accepted ranges are `page` 1–1000 and `pageSize` 1–100.
- For an empty first page, show **No reviews yet**. The API returns a null average and zero counts for a provider with no visible reviews. If the service has become unavailable, handle `404` and refresh discovery. Handle `401` and `403` through the existing sign-in and permission flows.

[Service discovery and review contract](07-service-discovery.md#provider-reviews)

## 3. Handle a card that is already saved

Keep the existing **Saved cards → Add a card** action. Start a new `POST /api/payments/cards/setup` operation with `consentAccepted: true` and follow the Checkout flow above. The server checks exact card identity for the same Stripe customer. A card’s brand, last four digits and expiry are for display and may be shared by different cards.

Show **This card is already saved** when `GET /api/payments/operations/{id}` returns these values in `data`.

```json
{
  "kind": "setup_checkout",
  "status": "succeeded",
  "resultCode": "CARD_ALREADY_SAVED"
}
```

The original card stays saved. If the duplicate had become the default, the server restores the original as default. Refresh `GET /api/payments/cards` after any successful setup. Use the returned `id` for card actions and `isDefault` for the badge. A successful setup with no duplicate code uses the normal **Card saved** message.

`resultCode` is a field inside `data`. The response still uses the outer `code: "Success"`. The saved card response contains `id`, `brand`, `last4`, `expMonth`, `expYear` and `isDefault`.

[Saved cards contract](21-payments.md#saved-cards-and-purchase-requests)

## Acceptance checks

| Test | Expected result |
|---|---|
| Complete a fresh sandbox Checkout on Android and iOS | The browser returns to the app. The UI waits for the verified operation before showing success. |
| Cancel Checkout or close the browser | The app recovers the operation. It can resume the existing session if the API reports `requires_action`. |
| Open a handoff link with `checkout=success` for an unpaid operation | The app displays the verified operation state and grants benefits only after the API confirms them. |
| Open a discoverable provider with reviews from multiple listings | Summary and star counts match the provider totals. Comments are shown newest first and later pages load only when available. |
| Open a discoverable provider with no reviews | Show **No reviews yet**. |
| Save the same Stripe sandbox card twice for one test member, with a fresh setup UUID each time | The second setup succeeds with `CARD_ALREADY_SAVED`. The refreshed list shows one copy with the original ID. |
