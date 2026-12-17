# Backend requests from the mobile app

> **Update 2026-12-01:** requests 1 (return to the app), 2 (public reviews) and 3 (already-saved
> cards) shipped in guide 27 (migration V045, `docs/2026-12-01-brd/`), and the app now uses them.
> **Update 2026-12-08:** requests 4 (yearly price lock) and 5 (draft prices) shipped in guide 28
> (`docs/2026-12-08-brd/`), with some differences: refusals are `400 VALIDATION_FAILED`, drafts are
> confirmed one at a time and can't be deleted, out-of-range drafts are refused, and any latest price
> can be withdrawn. The app follows guide 28. Request 6 (push pop-ups) is open.
> **Update 2026-12-09:** request 7 (yearly plans through Apple and Google) is open and needed for launch.
> **Update 2026-12-14:** request 8 (one card replacement at a time) is open.

Backend changes the app has asked for.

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

## 3. Don't save the same card twice

**Problem:** a customer can add the same card again, and it shows twice under Saved cards.

**What the app does now:** before "Add a card" it lists the cards already saved, and in the list it
flags a card with the same brand, last 4 digits and expiry as another one ("Looks like a copy").
That can't be exact: two different cards can share those details.

**What the backend needs to do:** when a card setup completes (`setup_intent.succeeded` / the new
PaymentMethod is attached), compare its `card.fingerprint` with the customer's other saved cards. If
it matches one:

- detach the new PaymentMethod (keep the original),
- if the new one had been made the default, make the original the default again,
- finish the card-setup operation as succeeded with a code such as `CARD_ALREADY_SAVED` so the app
  can say "This card is already saved".

## 4. A trader can set each price once a year

**Rule:** a trader sets each item's price once per calendar year. After that it's fixed until 1 January.

**What the app does now:** it hides "Change price" and "Restore with a new price", and the price
list sends a trader to the saved price (not the price box) once this year's price is set.

**What the backend needs to do** (so it can't be bypassed):

- `PUT /api/provider-prices/{id}` (change) and the restore call: refuse with `409` and a code such as
  `PRICE_LOCKED_FOR_YEAR` when the row is for the current year. Admin overrides can stay.
- Submitting a price for an item that already has a row this year (set or withdrawn): refuse the
  same way.
- Withdrawal: only for retired items.

## 5. Draft prices

**Problem:** a trader's price goes live as soon as it's sent (`POST /api/provider-prices`). Because
each price is fixed for the year (request 4), traders want to enter prices, look them over, and only
then publish them. Nothing on the server holds a price that isn't live yet.

**What the backend needs to add** (for the signed-in trader's own business; admins can read them):

| Call | What it does |
|---|---|
| `GET /api/provider-prices/drafts?page=1&pageSize=20` | The trader's drafts, newest first, paged like other lists. |
| `PUT /api/provider-prices/drafts/{itemId}` body `{ "price": 120.00 }` | Create or replace the draft for one item (one draft per item). |
| `DELETE /api/provider-prices/drafts/{itemId}` | Discard a draft. |
| `POST /api/provider-prices/drafts/publish` body `{ "itemIds": [12, 15] }` (empty = all) | Publish the chosen drafts as this year's prices, then remove them. |

A draft row:

```json
{ "itemId": 12, "itemCode": "EL-001", "itemName": "Switchboard upgrade", "occupationCode": "electrician",
  "price": 120.00, "currencyCode": "AUD", "minProviderPrice": 90.00, "maxProviderPrice": 180.00,
  "isValid": true, "problem": null, "updatedAtUtc": "2026-12-01T03:04:05Z" }
```

- **Drafts are private.** They never count towards the average, search, quotes or the price guide.
- **Saving a draft** checks the price format and that the item can be priced by this trader, but
  allows a price outside the current range. `isValid`/`problem` (for example `OUT_OF_RANGE`,
  `ITEM_RETIRED`, `ALREADY_SET_THIS_YEAR`) say why it can't be published yet, re-checked on every read.
- **Publishing** applies the normal submit rules to each draft, including the yearly lock in request 4.
  It returns, per item, `published` with the new price row id, or `failed` with the same codes. Drafts
  that publish are deleted; failed ones stay. Each item publishes on its own, so one bad draft
  doesn't block the rest.
- **Year end:** drafts aren't tied to a year; on publish they become the current year's price.
- **Notifications:** none for saving drafts; publishing can send the usual "price saved" event.

Once this exists, the app adds a **Drafts** section to My prices: "Save as draft" next to "Save price"
in the price box, a list of drafts with any problem shown, and "Publish" (one or all).

## 6. Make Android push notifications pop up

**Problem (2026-12-08):** on Android, notifications arrive with sound but don't pop up on screen.
They land in a normal-importance channel, because the Expo push message names no channel.

**What the app does now:** it creates a high-importance channel with the ID `default` and makes it
the Firebase default, so pushes without a channel use it (from the next build).

**What the backend should add to every Expo push message** (belt and braces):

```json
{ "channelId": "default", "priority": "high", "sound": "default" }
```

`priority: "high"` also stops Android from delaying the message while the phone is idle.

## 7. Yearly plans through Apple and Google (needed for launch)

> **Done by the backend (V046), in a different shape.** The updated guide 21 makes both plans
> auto-renewing store subscriptions, opened with `POST /api/payments/store-checkout` (context +
> account token) and confirmed with `POST /api/payments/store-purchases`. The app follows guide 21;
> the one-time-purchase design below is kept only for history.

**Why:** Apple and Google only accept the app if digital plans bought inside it are paid through
their own in-app purchase. Guide 21 says App Store and Google Play verification is still pending;
this is that work. Membership cards and inspection bookings stay on Stripe (physical goods and
real-world services are allowed outside the stores).

**Decisions already made:**

- The app uses the free [`expo-iap`](https://github.com/hyochan/expo-iap) library (StoreKit 2 on
  iPhone, Google Play Billing on Android). No RevenueCat, so the backend verifies purchases itself.
- Both plans stay **one-year purchases with no automatic renewal**, as today: the customer buys again
  when the year ends. There are **no upgrades**: a user (Price list) and a trader (Provider) are
  separate accounts.

### Store products

The client creates the same product IDs in both stores:

| Plan code | Product ID | Price | Apple type | Google type |
|---|---|---|---|---|
| `price_list` | `price_list_year` | about AUD 1 | Non-Renewing Subscription | One-time product (consumable) |
| `provider` | `provider_year` | AUD 50 | Non-Renewing Subscription | One-time product (consumable) |

Apple app: `com.kimzaster.serviceprovider`. Google app: `com.kimzaster.serviceprovider` (the test app
`com.kimzaster.serviceprovider.dev` needs the same products if it should be testable).

### 1. Plans list: add store prices

`GET /api/payments/plans` already returns `prices[]` with `channel: "stripe"`. Please add one price
per store for each plan:

```json
{ "id": 12, "channel": "app_store", "productId": "provider_year", "amountMinor": 5000, "currency": "AUD", "isPublished": true }
{ "id": 13, "channel": "google_play", "productId": "provider_year", "amountMinor": 5000, "currency": "AUD", "isPublished": true }
```

`productId` is new. The app buys the published price for its platform and shows the price the store
returns (stores localise prices), so `amountMinor` is for reference only.

### 2. New endpoint: confirm a store purchase

```
POST /api/payments/store-purchases
Bearer JWT; payments.manage
```

Request:

```json
{
  "requestId": "uuid",
  "platform": "ios" | "android",
  "productId": "provider_year",
  "transactionId": "2000000812345678",
  "purchaseToken": "...",
  "consentAccepted": true
}
```

- **iPhone:** `transactionId` is the StoreKit 2 transaction ID; `purchaseToken` is the transaction's
  signed JWS (`jwsRepresentation`) from expo-iap.
- **Android:** `purchaseToken` is the Google Play purchase token; `transactionId` is the order ID
  (`GPA.…`), for display only.

What the backend does:

1. **Verify with the store**, never trust the app:
   - Apple: verify the JWS signature with Apple's root certificates (Apple's App Store Server
     Library does this), or fetch the transaction with the App Store Server API
     (`GET /inApps/v1/transactions/{transactionId}`). Check the bundle ID, product ID, that it isn't
     revoked, and the environment (Sandbox for testers, Production for real buyers).
   - Google: call the Google Play Developer API
     `purchases.products.get(packageName, productId, purchaseToken)`. Check
     `purchaseState = 0` (purchased) and the product ID. Test purchases have `purchaseType = 0`.
2. **Check the account:** the plan matches the account type (`price_list` for users, `provider` for
   traders), and the purchase isn't already used by another account.
3. **Give one year of access** from the purchase time (or from the end of the current term, if the
   customer buys during the last 30 days), on `channel` `app_store` or `google_play`, exactly as a
   Stripe purchase does today.
4. **Be idempotent:** the same `transactionId` / `purchaseToken` sent again (retry, app restart)
   returns the same result and never adds a second year. The app re-sends any purchase it couldn't
   confirm the next time it opens.

Response: the same `PaymentOperation` shape the app already polls, settled straight away when
possible:

```json
{ "id": "uuid", "status": "succeeded", "planCode": "provider", "accessEndsAtUtc": "2027-12-09T10:00:00Z" }
```

Errors the app shows to the customer: `400 STORE_PURCHASE_INVALID` (verification failed),
`409 STORE_PURCHASE_USED` (already used by another account), `400 PLAN_NOT_ELIGIBLE` (wrong plan
for the account type).

**After a `succeeded` answer** the app finishes the purchase in the store (`finishTransaction`,
which consumes it on Google). Google refunds purchases that aren't acknowledged within 3 days, so
the app only finishes after the backend confirms.

### 3. Refunds

When Apple or Google refunds a purchase, remove that year of access:

- Apple: App Store Server Notifications V2 (`REFUND` notification) to a new webhook URL that the
  client enters in App Store Connect.
- Google: Real-time developer notifications (Pub/Sub, voided purchase) or a daily call to the
  Voided Purchases API.

### 4. Settings the backend needs

- Apple: issuer ID, key ID and the App Store Connect API private key (`.p8`), plus the bundle ID.
- Google: a Google Cloud service account with access to the Play Console app (Play Developer API),
  plus the package name.

The client provides these. Keep them in the server's secret settings, never in the app.

### What the app does (for reference)

1. Billing on a phone shows the store price and a "Buy" button per plan; Stripe stays for cards and
   inspection bookings.
2. Tap Buy → the phone's own payment sheet (Face ID / fingerprint).
3. The app sends the purchase to `POST /api/payments/store-purchases`, shows "Confirming your
   purchase", then "All done" when the plan is active.

## 8. One card replacement at a time

**Problem:** a member with an expired card can request several replacements. When the renewal card is
received, the old card stays `expired` (guide 11-b marks only a *still-valid* predecessor
`replaced`), so it can be used as `previousCardId` again and again.

**What the app does now:** it offers a replacement only for the subject's newest card, with no request
in progress, and only as `lost` (until expiry) or `expired` (from 30 days before expiry).

**What the backend needs to do** in `POST /api/card-requests/checkout`, before any charge:

1. Refuse when the subject has a `pending` request, or an `accepted` one whose card hasn't been
   received yet. A `rejected` or `cancelled` request doesn't block a new one.
2. Refuse when `previousCardId` isn't the subject's newest card, i.e. a newer card is current or
   was received.
3. When a replacement card is received, mark its predecessor `replaced` even if it had expired.

Please return a clear code for each, e.g. `409 CARD_REQUEST_OPEN` and `409 CARD_ALREADY_REPLACED`.
