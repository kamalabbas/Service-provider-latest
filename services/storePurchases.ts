import type { PaymentOperation } from "@/interfaces/payment.interface";
import { clearSubmit, requestIdFor } from "@/services/paymentFlow";
import { confirmStorePurchase } from "@/services/paymentService";
import { createUuid } from "@/utility/uuid";
import {
  ErrorCode,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  getPendingTransactionsIOS,
  getUserFriendlyErrorMessage,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
  type PurchaseError,
} from "expo-iap";
import { Platform } from "react-native";

// Backend request 7: yearly plans are bought through Apple (StoreKit 2) or Google Play Billing
// with expo-iap. The app never grants access itself: it sends the purchase to the backend, which
// verifies it with the store, and finishes the purchase in the store only after the backend
// confirms. Google refunds purchases left unfinished for 3 days; iPhone replays them at launch.

export const STORE_PURCHASE_KIND = "store-purchase";

/** A store purchase that didn't go through; `cancelled` when the customer closed the store sheet. */
export class StorePurchaseError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = "StorePurchaseError";
  }

  get cancelled() { return this.code === ErrorCode.UserCancelled; }
  get alreadyOwned() { return this.code === ErrorCode.AlreadyOwned; }
}

const toStoreError = (error: unknown) => {
  if (error instanceof StorePurchaseError) return error;
  const store = error as Partial<PurchaseError> | null;
  const code = typeof store?.code === "string" ? store.code : null;
  const message = store && code ? getUserFriendlyErrorMessage(store as PurchaseError) : null;
  return new StorePurchaseError(message || (error instanceof Error && error.message) || "The store couldn't complete the purchase.", code);
};

export const storeAvailable = () => Platform.OS === "ios" || Platform.OS === "android";

let connection: Promise<unknown> | null = null;
/** Connects to the store once per app run; a failed attempt is retried next time. */
function connect() {
  if (!storeAvailable()) return Promise.reject(new StorePurchaseError("Purchases are available in the iPhone and Android apps."));
  connection ??= initConnection().catch((error) => {
    connection = null;
    throw toStoreError(error);
  });
  return connection;
}

/** The store's own price text per product ID (localised by the store, e.g. "A$50.00"). */
export async function loadStorePrices(productIds: readonly string[]): Promise<Record<string, string>> {
  if (!productIds.length) return {};
  await connect();
  const products = (await fetchProducts({ skus: [...productIds], type: "in-app" })) ?? [];
  return Object.fromEntries(products.map((product) => [product.id, product.displayPrice]));
}

/**
 * Opens the store's purchase sheet and resolves with the purchase. A Google purchase can come
 * back "pending" (e.g. paid in cash at a shop): it isn't paid yet and must not be confirmed.
 */
export async function buyStoreProduct(productId: string): Promise<Purchase> {
  await connect();
  return new Promise<Purchase>((resolve, reject) => {
    let settled = false;
    const subscriptions: { remove: () => void }[] = [];
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      subscriptions.forEach((subscription) => subscription.remove());
      finish();
    };
    subscriptions.push(
      purchaseUpdatedListener((purchase) => { if (purchase.productId === productId) settle(() => resolve(purchase)); }),
      purchaseErrorListener((error) => settle(() => reject(toStoreError(error)))),
    );
    requestPurchase({ request: { apple: { sku: productId }, google: { skus: [productId] } }, type: "in-app" })
      .catch((error: unknown) => settle(() => reject(toStoreError(error))));
  });
}

/** What the backend needs to verify a purchase with the store. */
export function storePurchaseDetails(purchase: Purchase) {
  const transactionId = ("transactionId" in purchase ? purchase.transactionId : null) || purchase.id || null;
  return {
    platform: Platform.OS === "ios" ? "ios" as const : "android" as const,
    productId: purchase.productId,
    transactionId,
    purchaseToken: purchase.purchaseToken ?? "",
  };
}

/**
 * Sends a purchase to the backend. The request ID is reused for the same purchase until the
 * backend answers, and the backend is idempotent per purchase, so retries never add a year.
 */
export async function sendStorePurchase(purchase: Purchase, accountId: string, requestId?: string) {
  const id = requestId ?? await requestIdFor(STORE_PURCHASE_KIND, purchase.purchaseToken ?? purchase.id, accountId, createUuid);
  const response = await confirmStorePurchase({ requestId: id, consentAccepted: true, ...storePurchaseDetails(purchase) });
  await clearSubmit(STORE_PURCHASE_KIND, accountId);
  return response;
}

/** Finishes a purchase in the store once the backend has confirmed it (consumed on Google, so next year can be bought). */
export async function finishStorePurchase(purchase: Purchase) {
  try {
    await finishTransaction({ purchase, isConsumable: true });
  } catch {
    // Already finished, or the store is busy: recovery tries again on the next launch.
  }
}

/** Paid purchases the store still holds unfinished (not yet confirmed by the backend). */
export async function unfinishedStorePurchases(): Promise<Purchase[]> {
  await connect();
  const purchases: Purchase[] = Platform.OS === "ios" ? await getPendingTransactionsIOS() : await getAvailablePurchases();
  return purchases.filter((purchase) => purchase.purchaseState === "purchased" && !!purchase.purchaseToken);
}

let recovering: Promise<number> | null = null;

/**
 * Re-sends paid purchases the backend hasn't confirmed (the app closed, or the network failed)
 * and finishes the confirmed ones. Returns how many were confirmed. Never throws.
 */
export function recoverStorePurchases(accountId: string, onConfirmed?: (operation: PaymentOperation) => void): Promise<number> {
  if (!storeAvailable()) return Promise.resolve(0);
  recovering ??= (async () => {
    let confirmed = 0;
    try {
      for (const purchase of await unfinishedStorePurchases()) {
        try {
          const operation = (await sendStorePurchase(purchase, accountId)).data;
          if (operation?.status !== "succeeded") continue;
          await finishStorePurchase(purchase);
          confirmed += 1;
          onConfirmed?.(operation);
        } catch {
          // Rejected or offline: it stays unfinished and is tried again next time.
        }
      }
    } catch {
      // The store isn't reachable right now.
    } finally {
      recovering = null;
    }
    return confirmed;
  })();
  return recovering;
}
