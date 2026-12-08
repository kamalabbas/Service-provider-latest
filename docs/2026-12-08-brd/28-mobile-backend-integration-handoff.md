# Mobile backend integration handoff

This is the standalone implementation guide for the five mobile backend requests. It covers Stripe Checkout return, provider reviews, duplicate saved cards, the annual price lock, and editable price drafts. The pricing contract is from **V044**. The other three changes are from **V045**.

## DEV connection and shared conventions

| Setting | Value |
|---|---|
| DEV API origin | `https://dev-api-sp.auete.store` |
| API reference | [DEV Swagger](https://dev-api-sp.auete.store/swagger/index.html) |
| Mobile Checkout callback | `service-provider://payment-return` |
| DEV web app | The admin dashboard at `https://dev-admin-sp.auete.store` |

Use the existing member session and send `Authorization: Bearer <accessToken>` for authenticated routes. Send `Content-Type: application/json` on JSON requests. The public Checkout return URL uses redirects. Member JSON endpoints in this guide return HTTP 200 with `{ "traceId": "…", "code": "Success", "data": … }` on success.

Business rule errors return HTTP 400 with `code: "VALIDATION_FAILED"`, `detail` and `traceId`. Keep the trace ID for support. Use the normal sign-in flow for 401, permission handling for 403, and refresh the relevant screen when a resource becomes unavailable and returns 404. Respect 429 when polling.

Dates with a `Utc` suffix are UTC. Display times in the user's local zone. The yearly price lock follows the **UTC year boundary**, regardless of local time. Display Australian money with the code **AUD**. Payment fields ending in `Minor` use cents. Catalogue prices, provider prices, and price drafts use dollar amounts with up to two decimal places.

## 1. Return from Stripe Checkout to the mobile app

Send `X-Client-App: mobile` on each Checkout start below. The DEV return address is on the API origin.

| Start action | Endpoint | Additional body fields and access |
|---|---|---|
| Add a saved card | `POST /api/payments/cards/setup` | `payments.manage`. |
| Buy or manually renew annual access | `POST /api/payments/subscriptions/checkout` | `planCode` is `price_list` or `provider`. Requires `payments.manage`. |
| Upgrade annual access | `POST /api/payments/subscriptions/change` | Send `planCode: "provider"` for an eligible Tradeperson upgrade. Requires `payments.manage`. |
| Request an inspection | `POST /api/payments/inspections/checkout` | `serviceId`, `streetAddress`, `suburb`, `regionCode`, `postalCode`, and optional `note`. Requires `payments.manage` and `inspections.manage`. |
| Request or replace a membership card | `POST /api/card-requests/checkout` | `streetAddress`, `suburb`, `regionCode`, `postalCode`. Add `employeeId` for an eligible employee. For a replacement, send `previousCardId` and `replacementReason` (`expired`, `damaged`, or `lost`). Requires `card-requests.manage` and `employees.manage` for employee cards. |

Every start takes a nonempty `requestId` UUID. Send `consentAccepted: true` after the user agrees to the applicable terms for the action. The API calculates the amount charged and any refund. A complimentary booking, a card allowance, or a free upgrade can succeed without opening Stripe. Keep existing eligibility checks and use the creation result to decide what the UI does next.

Example card setup request body.

```json
{
  "requestId": "0a873a98-5219-4fa7-918f-44f3c9357d11",
  "consentAccepted": true
}
```

### Start, hand off, and resume

1. Create one UUID for each new logical action. For an uncertain network result, reuse that UUID with the same body and the mobile header. Keep the returned `data.id` as the account's pending operation ID.
2. Read `GET /api/payments/operations/{id}` with `payments.view` as the account that started it. With `requires_action`, open the API's returned `checkoutUrl` in the Checkout browser session. With a verified immediate success, update the screen from the action's result.
3. Register `service-provider://payment-return` on iOS and Android. Close the Checkout browser when it reaches that callback. Validate the scheme, callback host, UUID and outcome, and match the UUID to the pending operation.
4. Read the operation again on callback and when the app resumes. Restore the member session if needed. Keep the pending ID if the browser closes without sending a callback or if Stripe is still processing.

Stripe uses these HTTPS return URLs on DEV.

```text
https://dev-api-sp.auete.store/app-return?operationId=<uuid>&checkout=success
https://dev-api-sp.auete.store/app-return?operationId=<uuid>&checkout=cancel
```

The API checks the UUID and outcome, then sends HTTP 302 to the matching mobile URL. Invalid query parameters return HTTP 400. If the browser blocks the redirect, the HTTPS URL with `&fallback=1` shows a **Back to the app** button.

```text
service-provider://payment-return?operationId=<uuid>&checkout=success
service-provider://payment-return?operationId=<uuid>&checkout=cancel
```

The callback outcome describes browser navigation. The authenticated operation state determines the financial result. A `success` callback can arrive before processing finishes, and a `cancel` callback can leave Checkout open for the user to resume.

| Verified `data.status` | Screen behavior |
|---|---|
| `queued` or `processing` | Show progress. Poll with backoff and resume on foreground. |
| `requires_action` | Offer to open or resume `checkoutUrl`. |
| `succeeded` | Check the fields for the action and refresh its resource or account. |
| `failed` | Show the failure and retain the optional `errorCode` for diagnostics. |
| `review_required` | Show that the operation is under review and retain its ID for support. |

Check `fundingBlocked`, `refundAlreadySucceeded`, `refundRequired` and `refundStatus` before showing payment, booking or access success. Use `inspectionId` or `cardRequestId` to open a created record. After a verified annual purchase, refresh `GET /api/payments/me`. For an unpaid session the user explicitly wants to abandon, use `POST /api/payments/operations/{id}/cancel` with a fresh cancellation `requestId` and `payments.delete`, then poll the cancellation operation and refresh the original. A created inspection or card uses its existing cancellation flow.

## 2. Show written provider reviews in Find a service

Use the selected discovery result's service ID. `GET /api/services/{serviceId}/reviews?page=1&pageSize=10` requires a signed-in member with full access and `services.view`. The listing must be discoverable to that member. The endpoint returns the provider's reviews across their listings, newest first. Each row's `serviceTitle` identifies the service actually reviewed.

Example response with one review.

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

- Use `providerAverageRating`, `providerRatingCount` and `ratingCounts` for the provider summary. These totals cover all visible reviews, including later pages. Use `items` for the feed and `hasMore` to load the next page. Offer **See all reviews** when the total exceeds the size of the preview.
- Display `reviewerName` as returned. It normally contains the first name and last initial. Reviewer contact details and membership identifiers are private. Reviews from deactivated accounts are omitted from the list and totals.
- Show the score and timestamp even when `note` is null. Render the comment as plain text. Show **No reviews yet** for an empty first page with zero reviews and a null average.
- `page` accepts 1–1000 and `pageSize` accepts 1–100. The defaults are 1 and 10. Handle 404 by refreshing discovery if the listing is unavailable.

## 3. Handle a card that is already saved

Use the add-card Checkout from section 1. Stripe identifies duplicate cards for the same customer using their fingerprint. Brand, last four digits and expiry are display fields and can match across different cards.

This verified operation outcome means **This card is already saved**.

```json
{
  "kind": "setup_checkout",
  "status": "succeeded",
  "resultCode": "CARD_ALREADY_SAVED"
}
```

Read `resultCode` inside `data`. The outer `code` remains `Success`. The original payment method stays saved. If the duplicate had become the default, the backend restores the original as default. Refresh the saved-card list after any successful setup. Use the regular **Card saved** message for successful setups without a duplicate code.

| Card action | Endpoint and access |
|---|---|
| List saved cards | `GET /api/payments/cards` with `payments.view`. The list fields are `id`, `brand`, `last4`, `expMonth`, `expYear` and `isDefault`. |
| Make a card default | `PUT /api/payments/cards/{id}/default` with `payments.manage`. The body is empty. |
| Remove a saved card | `DELETE /api/payments/cards/{id}` with `payments.delete`. |

Use the returned card `id` for actions and `isDefault` for the default badge.

## 4. Enforce one confirmed price per UTC year in My Prices

My Prices is for Tradepeople. Use `prices.view` for price reads, `prices.manage` for saving and confirming drafts or restoring a price, and `prices.delete` for withdrawing a price. Saving and confirming require an eligible active business, a published catalogue item and a matching active service. A paid plan is unnecessary for managing the provider's own prices. Active **Provider Visibility** is required for the business to contribute to the Global guide.

The yearly allowance belongs to the active **business and catalogue item**. It is used when a price is confirmed. Existing confirmed prices for the UTC year count, including withdrawn ones. A confirmed amount is locked. From 1 January UTC, the Tradeperson can confirm a new price for the new year. The latest eligible confirmed price can remain effective across years, until replaced or withdrawn.

| Screen or action | Endpoint | Key fields or behavior |
|---|---|---|
| My current prices | `GET /api/provider-prices/current?page=1&pageSize=20` | `id` is the catalogue item ID. Show `effectivePrice` and `priceSource` (`custom` or `guide`). Use `submissionId`, `calendarYear`, and `withdrawnAtUtc` to decide which action to offer. Optional `search` matches name, code, or current and previous SKUs. |
| Eligible item picker | `GET /api/provider-prices/available-items?page=1&pageSize=20` | Use `id`, `name`, `sku`, `guidePrice`, `minProviderPrice`, and `maxProviderPrice`. |
| Confirmed submissions | `GET /api/provider-prices/me?year=2026&includeArchived=false&includeWithdrawn=true&page=1&pageSize=20` | Use the actual UTC year. Optionally filter by `itemId` or `businessId`. Each row's `id` identifies a confirmed submission. |
| Confirmed price detail or history | `GET /api/provider-prices/{id}` or `GET /api/provider-prices/{id}/history` | Use the confirmed submission ID. Show `price`, `calendarYear`, and `withdrawnAtUtc`. |
| Withdraw latest confirmed price | `POST /api/provider-prices/{id}/withdraw` | Empty body. The latest price can be withdrawn, including a prior-year latest price or one for a retired item. The provider uses the Guide default where the item is still shown. The confirmed record and its annual slot are retained. |
| Restore a withdrawn price | `POST /api/provider-prices/{id}/restore` | Send `{ "price": <original confirmed amount> }`. Requires a current-year withdrawn submission, a still-published item, and current eligibility and range checks. |

When `calendarYear` matches the current UTC year and `submissionId` is present, open that submission and show its annual lock. This also applies if the effective price falls back to Guide after withdrawal. In that case, read the submission to get the original price for an eligible restore. If there is no current-year submission, allow entry through the draft workflow below. The backend makes the final decision on eligibility, the year, and the lock.

The member API exposes no `PUT /api/provider-prices/{id}` for editing a confirmed amount. Year-lock conflicts and changed-amount restores return HTTP `400` with `VALIDATION_FAILED`. SuperAdmin's separate price management routes handle audited overrides.

## 5. Save, edit, and confirm a price draft

Present **Save as draft**, **Edit draft**, and **Confirm price**. Save or edit the draft as many times as needed before confirmation. The draft is private and has no effect on the current price, public price guide, or Global average until confirmed.

| Action | Endpoint | Body or result |
|---|---|---|
| Save or update a draft | `POST /api/provider-prices` | `{ "itemId": 12, "price": 120.00 }`. `itemId` is the catalogue item ID. Repeating the save updates the unconfirmed draft for that business, item and UTC year. |
| List open drafts | `GET /api/provider-prices/drafts?page=1&pageSize=20` | Current UTC year, active business, open drafts only. Use `data.items`, `page`, `pageSize` and `hasMore`. The server sorts by catalogue code and draft ID. |
| Confirm one draft | `POST /api/provider-prices/drafts/{id}/confirm` | `{ "price": 120.00 }`. Use the **draft ID** in the path and send the exact amount the user just reviewed. Returns the confirmed price submission. |

A successful save returns a draft row in `data`.

```json
{
  "id": 31,
  "itemId": 12,
  "itemName": "Switchboard upgrade",
  "sku": "EL-001",
  "calendarYear": 2026,
  "currencyCode": "AUD",
  "price": 120.00
}
```

Read pricing bounds from the current price or available-item response. Saving and confirmation both require a positive amount within the item's current range with at most two decimal places. If the price changed after the user opened the confirmation screen, the server rejects the stale amount. On a rule error, show `detail`, refetch the draft and current item, and let the user review the updated amount before trying again.

After successful confirmation, refresh drafts, current prices, and submissions. The draft drops out of the open list. A successful confirmation can be retried with the same draft ID and amount to recover the existing submission. Drafts from the previous UTC year expire from the open list. Enter a new draft for a new year.

### Differences from the frontend proposal

| Proposal detail | Current API contract |
|---|---|
| Return `409 PRICE_LOCKED_FOR_YEAR` | Handle `400 VALIDATION_FAILED` and refresh the pricing state. |
| Allow withdrawal only after retirement | The eligible latest submission can be withdrawn for a published or retired item. |
| `PUT` or `DELETE` an individual draft by item ID | Save or edit through `POST /api/provider-prices`. Draft deletion is outside this release. |
| Publish all drafts or a selection in one call | Confirm one draft at a time with its draft ID and reviewed amount. |
| Save out-of-range drafts and return `isValid` or `problem` | Apply the item bounds at save time. Validation failures use the normal HTTP error response. |
| Carry drafts over to a later year, or let admins list them | Drafts are private to the provider and tied to the current UTC year. |

Refresh over HTTP after saving and confirming. The flow requires no notification event to show its outcome.

## Acceptance checks

| Scenario | Expected result |
|---|---|
| Complete and cancel fresh Stripe Sandbox sessions on iOS and Android | App resumes the original operation. The UI uses the verified API outcome. Test foreground recovery after closing the browser manually. |
| Open a return link with `checkout=success` for an unpaid operation | The app displays the current operation state. Benefits are granted only after backend verification. |
| Read a discoverable provider's reviews across multiple listings | Feed is newest first, reviewer names use the returned display label, and the summary stays consistent across pages. |
| Add the same sandbox test card twice for one member with a fresh setup UUID each time | The second setup returns `succeeded` and `CARD_ALREADY_SAVED`. The original saved-card ID remains in the refreshed list. |
| Save a draft, edit its amount, and reload My Prices | The saved draft reappears with the edit. The current effective price has its previous value. |
| Confirm the earlier amount after the draft was edited | The API rejects the stale confirmation. Reload and confirm the latest saved amount. |
| Confirm a valid draft, then try to change the confirmed amount or save another draft for the same item this UTC year | The confirmed price appears in My Prices. The additional price attempt returns a validation error. |
| Withdraw this year's confirmed price and try to enter a different amount | The annual slot stays taken. An eligible restore uses only the original confirmed amount. |
