import type { PaymentOperation } from "@/interfaces/payment.interface";
import { findStoreContext, forgetStoreContext, rememberStoreContext, type StoreContext } from "@/services/paymentFlow";
import { confirmStorePurchase, startStoreCheckout } from "@/services/paymentService";
import { createUuid } from "@/utility/uuid";
import Constants from "expo-constants";
import {
  deepLinkToSubscriptions,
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
  type ProductSubscription,
  type Purchase,
  type PurchaseError,
} from "expo-iap";
import { Linking, Platform } from "react-native";

// Guide 21 (V046): yearly plans are auto-renewing subscriptions bought through Apple (StoreKit 2)
// or Google Play Billing with expo-iap. Each purchase is opened with the backend first
// (store-checkout), which returns a context and an account token for the store. The app never
// grants access itself: it sends the store's proof with that context, the backend verifies it,
// and only then is the iPhone transaction finished. The backend acknowledges Google purchases;
// a Google subscription is never consumed.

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
const storePlatform = () => (Platform.OS === "ios" ? "ios" as const : "android" as const);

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

/** A plan's store product: the product ID, and on Google Play its base plan. */
export interface StoreProduct {
  productId: string;
  basePlanId?: string | null;
}

async function loadSubscriptions(productIds: readonly string[]): Promise<ProductSubscription[]> {
  await connect();
  const products = (await fetchProducts({ skus: [...productIds], type: "subs" })) ?? [];
  return products.filter((product): product is ProductSubscription => product.type === "subs");
}

/** The Google offer for a base plan: the base plan itself rather than a promotional offer on it. */
function googleOffer(product: ProductSubscription | undefined, basePlanId?: string | null) {
  if (!product || product.platform !== "android") return null;
  const offers = product.subscriptionOffers.filter((offer) => !basePlanId || offer.basePlanIdAndroid === basePlanId);
  return offers.find((offer) => !offer.id || offer.id === offer.basePlanIdAndroid) ?? offers[0] ?? null;
}

/** The store's own price text per product ID (localised by the store, e.g. "A$50.00"). */
export async function loadStorePrices(items: readonly StoreProduct[]): Promise<Record<string, string>> {
  if (!items.length) return {};
  const products = await loadSubscriptions(items.map((item) => item.productId));
  return Object.fromEntries(items.flatMap((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    const price = googleOffer(product, item.basePlanId)?.displayPrice ?? product?.displayPrice;
    return price ? [[item.productId, price]] : [];
  }));
}

/** Opens the store's subscription sheet for an opened context and resolves with the purchase. */
async function requestSubscription(context: StoreContext, basePlanId?: string | null): Promise<Purchase> {
  const { productId, accountToken } = context;
  let offerToken: string | null = null;
  if (Platform.OS === "android") {
    offerToken = googleOffer((await loadSubscriptions([productId]))[0], basePlanId)?.offerTokenAndroid ?? null;
    if (!offerToken) throw new StorePurchaseError("This plan isn't available in Google Play yet.");
  } else {
    await connect();
  }
  return new Promise<Purchase>((resolve, reject) => {
    let settled = false;
    const listeners: { remove: () => void }[] = [];
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      listeners.forEach((listener) => listener.remove());
      finish();
    };
    listeners.push(
      purchaseUpdatedListener((purchase) => { if (purchase.productId === productId) settle(() => resolve(purchase)); }),
      purchaseErrorListener((error) => settle(() => reject(toStoreError(error)))),
    );
    requestPurchase({
      type: "subs",
      request: {
        apple: { sku: productId, appAccountToken: accountToken },
        google: { skus: [productId], obfuscatedAccountId: accountToken, subscriptionOffers: offerToken ? [{ sku: productId, offerToken }] : null },
      },
    }).catch((error: unknown) => settle(() => reject(toStoreError(error))));
  });
}

/**
 * Buys a yearly plan: opens the purchase with the backend (step 1), remembers the context so the
 * purchase can be re-sent after a crash or reinstall, then opens the store sheet (step 2). A
 * Google purchase can come back "pending" (paid later at a shop): it isn't paid yet.
 */
export async function buyStoreSubscription(userId: string, product: StoreProduct, replacementAccepted: boolean) {
  const checkout = (await startStoreCheckout({
    requestId: createUuid(),
    consentAccepted: true,
    platform: storePlatform(),
    productId: product.productId,
    replacementAccepted,
  })).data;
  if (!checkout?.contextId || !checkout.accountToken) throw new StorePurchaseError("The purchase couldn't be started. Please try again.");
  const context: StoreContext = {
    contextId: checkout.contextId,
    accountToken: checkout.accountToken,
    productId: checkout.productId || product.productId,
    userId,
    createdAtUtc: new Date().toISOString(),
  };
  await rememberStoreContext(context);
  const purchase = await requestSubscription(context, checkout.basePlanId ?? product.basePlanId);
  return { purchase, context };
}

/** What the backend needs to verify a purchase with the store (step 3). */
export function storePurchaseDetails(purchase: Purchase) {
  const ios = Platform.OS === "ios";
  return {
    platform: storePlatform(),
    productId: purchase.productId,
    // iPhone: the StoreKit transaction ID, with the signed transaction (JWS) as the token.
    // Android: the Play purchase token; the order ID is optional, so it isn't sent.
    transactionId: ios ? (("transactionId" in purchase ? purchase.transactionId : null) || purchase.id || null) : null,
    purchaseToken: purchase.purchaseToken ?? "",
  };
}

/** Sends the store's proof with its context. Re-sending the same pair is safe; it never charges again. */
export const sendStorePurchase = (purchase: Purchase, contextId: string) =>
  confirmStorePurchase({ contextId, ...storePurchaseDetails(purchase) });

/**
 * After the backend confirms: finishes the iPhone transaction and forgets the context. Google
 * subscriptions are acknowledged by the backend and must never be consumed, so Android does nothing.
 */
export async function finishStorePurchase(purchase: Purchase | null, contextId?: string | null) {
  if (contextId) await forgetStoreContext(contextId);
  if (!purchase || Platform.OS !== "ios") return;
  try {
    await finishTransaction({ purchase, isConsumable: false });
  } catch {
    // Already finished, or the store is busy: recovery tries again on the next launch.
  }
}

/** Paid purchases the backend hasn't confirmed: unfinished on iPhone, unacknowledged on Google. */
export async function unfinishedStorePurchases(): Promise<Purchase[]> {
  await connect();
  const purchases: Purchase[] = Platform.OS === "ios"
    ? await getPendingTransactionsIOS()
    : (await getAvailablePurchases()).filter((purchase) => "isAcknowledgedAndroid" in purchase && purchase.isAcknowledgedAndroid === false);
  return purchases.filter((purchase) => purchase.purchaseState === "purchased" && !!purchase.purchaseToken);
}

const purchaseAccountToken = (purchase: Purchase) =>
  ("appAccountToken" in purchase ? purchase.appAccountToken : null)
  ?? ("obfuscatedAccountIdAndroid" in purchase ? purchase.obfuscatedAccountIdAndroid : null)
  ?? null;

let recovering: Promise<number> | null = null;

/**
 * Re-sends paid purchases the backend hasn't confirmed (the app closed, or the network failed),
 * each with its original context, and finishes the confirmed ones. Returns how many were
 * confirmed. Never throws.
 */
export function recoverStorePurchases(accountId: string, onConfirmed?: (operation: PaymentOperation) => void): Promise<number> {
  if (!storeAvailable()) return Promise.resolve(0);
  recovering ??= (async () => {
    let confirmed = 0;
    try {
      for (const purchase of await unfinishedStorePurchases()) {
        try {
          const context = await findStoreContext(accountId, purchase.productId, purchaseAccountToken(purchase));
          // Without its context the purchase belongs to another account on this phone, or the
          // context was lost; the backend links it through the store's notifications instead.
          if (!context) continue;
          const operation = (await sendStorePurchase(purchase, context.contextId)).data;
          if (operation?.status !== "succeeded") continue;
          await finishStorePurchase(purchase, context.contextId);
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

/** Opens the store's subscription settings (manage or cancel), using the backend's link when given. */
export async function openStoreSubscriptions(manageUrl?: string | null, productId?: string | null) {
  if (manageUrl && /^https:\/\//.test(manageUrl)) {
    await Linking.openURL(manageUrl);
    return;
  }
  await deepLinkToSubscriptions(Platform.OS === "android" ? { packageNameAndroid: Constants.expoConfig?.android?.package ?? null, skuAndroid: productId ?? null } : null);
}
