# AUETE mobile handoff

This document covers the mobile changes from account deletion through the Google Play checkout retest. It applies to the Android and iOS apps. The Android-specific testing instructions are at the end.

## Account deletion

Add **Settings → Account → Delete account and data** for every signed-in member, including members who are still completing profile setup. Open the public page in the device browser. Use the build's environment to choose the URL.

| Build | URL |
| --- | --- |
| DEV | `https://dev-admin-sp.auete.store/delete-account` |
| PROD | `https://<production-public-web-domain>/delete-account` |

The page asks for the member's email and verifies it with an emailed code. The app opens the URL without an access token, user ID, email address or query parameters. The page confirms that the request was received. A SuperAdmin reviews the verified request and the team handles deletion. Keep the member signed in after they return to the app unless their session or account status changes. If the app offers **Deactivate account**, give **Delete account and data** its own entry and use the public deletion page for it.

## Subscription screen

Refresh `GET /api/payments/plans` and `GET /api/payments/me` when the subscription screen opens, when the app returns from the store and on pull to refresh. Display the applicable native plan and its localized price and renewal terms from the store SDK. Give members a **Manage subscription** action using `subscription.manageUrl` when present.

| Eligible member | Plan code | Store product ID |
| --- | --- | --- |
| Tradeperson | `provider` | `provider_year` |
| Other members | `price_list` | `price_list_year` |

On Android, use the Google Play base plan returned by the API. The current base plan is `annual`. Use `hasPriceListAccess` and `hasProviderVisibility` to show which benefits are available.

| Account state | Mobile behaviour |
| --- | --- |
| The existing subscription is active, or its current paid period continues after cancellation | Show the current plan and when the period ends. Offer **Manage subscription**. |
| Google Play returns `status: expired` and `autoRenews: true` in `/api/payments/me` | Show **Checking subscription status…** and refresh the account. With V049 the backend brings forward the Google Play check. |
| The account returns `status: expired` and `autoRenews: false` | Allow the member to start a fresh checkout for their eligible plan once an earlier checkout or purchase has been resolved. The legacy `canRenew` flag can still be `false` in this state. |
| The account returns `canReplace: true` after a member type change | Use the existing replacement flow and collect explicit consent to forfeit the remaining period. Send `replacementAccepted: true` with the checkout request after consent. |

## Native checkout and recovery

1. Create one UUID `requestId` for a new purchase attempt. Persist it before `POST /api/payments/store-checkout`, scoped to the current AUETE account, platform and product. Disable the subscribe button while checkout starts so a double tap cannot create a second attempt.
2. Send `requestId`, `platform` (`android` or `ios`), `productId` and `consentAccepted: true`. Include `replacementAccepted` for the applicable replacement flow. Persist the returned `contextId`, `accountToken`, `productId`, `basePlanId` and `expiresAtUtc`. The context is open for 30 minutes.
3. Pass `accountToken` to the native store billing sheet as the obfuscated account ID on Google Play or `appAccountToken` on Apple. Use the product and base plan from the checkout response.
4. On a completed purchase, send `contextId`, `platform`, `productId` and the store proof to `POST /api/payments/store-purchases`. Android sends the Play `purchaseToken`. iOS sends the signed StoreKit transaction JWS as `purchaseToken` and the StoreKit transaction ID as `transactionId`.
5. Poll `GET /api/payments/operations/{id}` using the original `contextId` until the operation reaches a terminal state. After `succeeded`, refresh the account and Payment History. Finish the StoreKit transaction on iOS. The backend acknowledges Google Play subscriptions.

### What to do on retry

| Situation | Mobile behaviour |
| --- | --- |
| The request timed out or the user tapped twice | Retry `POST /api/payments/store-checkout` with the original UUID and the same inputs. |
| The member dismissed the store sheet without buying | Keep the open context. If they retry before `expiresAtUtc`, resume the same attempt. Create a fresh UUID after the abandoned context expires. |
| The app closed after the member paid | Recover the store purchase and submit its proof using the original `contextId`, even if the payment sheet could no longer be reopened with that context. Reuse the same context and proof on network retries. |
| The API returns `Another subscription purchase is already in progress` | Restore the saved context or poll the existing operation. If an earlier context was abandoned and cannot be recovered, wait for it to expire. |
| Google Play returns `ITEM_ALREADY_OWNED` (`7`) after the API opened checkout | Refresh Play ownership with `queryPurchasesAsync(SUBS)`. Check the Google account on the device and resume the purchase tied to the correct AUETE account. |
| Verification returns `review_required` | Show that the purchase needs review. Give support the operation ID and the error code. |

Record the failing endpoint, HTTP status and server trace ID when reporting a backend error. For a native store error, record the billing response code and whether the store sheet opened. Keep purchase tokens, signed proofs and access tokens out of logs and support messages.

## Payment History

Use the existing paginated endpoint `GET /api/payments/transactions?page=1&pageSize=20`. With V048 it includes verified AUD payments from Apple and Google Play. Initial purchases and renewals appear as individual rows. Use `id` for row identity, `hasMore` for pagination and `createdAtUtc` for the payment date.

| Field | Display |
| --- | --- |
| `channel` | `apple` → **App Store**, `google` → **Google Play**, `stripe` → **Stripe**. Treat a missing channel in an older API response as `stripe`. Subscription account responses use `app_store` and `google_play`, so keep those mappings for `/api/payments/me`. |
| `purpose` | `subscription` for both the first purchase and renewals. Label it as a subscription payment. |
| `productId` | Use the product names in the plan table above. If absent, display **Subscription payment** for subscription rows. |
| `amountMinor`, `currency` | Format the verified amount with its currency code. `5000` with `aud` displays as `AUD 50.00`. |
| `receiptUrl` | Show a receipt button when the API returns a URL. Native store rows can have a null URL. Members can find their receipts through their store account. |

Refresh history after a successful purchase, when the app comes to the foreground and on pull to refresh. Google Play order lookup can finish after the member gets access. Keep `/api/payments/me` as the source for subscription status. Older receipts are not bulk imported.

## DEV testing and release checklist

- Open **Delete account and data** while signed into a DEV member account. Verify the browser page works without an AUETE session. Submit an email code using an inbox you control, then verify that the request appears once in the SuperAdmin queue.
- For Android, use the same Google account for the internal testing track and **License testing**. Install AUETE from the Play test link, sign in with a dedicated DEV member account and select **Test instrument, always approves**. If the payment sheet offers only real payment methods, check which Google account Play is using before proceeding.
- Test one eligible purchase and one renewal. Verify the benefit turns on and Payment History shows two distinct rows. Refresh again and confirm the rows keep the same IDs. Repeat in the Apple sandbox with the iOS build when enabled.
- Dismiss the payment sheet, tap subscribe again and confirm the app reuses the open context. Repeat with an app restart and a completed store purchase to verify the app can submit the original proof.
- Cancel in the store. Confirm auto-renewal switches off and benefits remain until the paid period ends. Once `/api/payments/me` shows `expired` with `autoRenews: false`, verify a new checkout can start. Also verify that `expired` with `autoRenews: true` shows the refresh state while the backend reconciles.
- Before a public release, configure the PROD deletion URL in the mobile build. Give the release owner that same public URL for **Play Console → App content → Data safety → Data deletion**. Confirm the final Android build's actual data collection and SDK behaviour with the release owner so the store declaration matches the shipped app.
