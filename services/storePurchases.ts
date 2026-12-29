import { toAppError } from "@/services/apiError";
import {
  clearSubmit, findOpenStoreContext, findStoreContext, forgetStoreContext, listOpenStoreContexts, markStoreContext, rememberStoreContext, requestIdFor,
  type StoreContext,
} from "@/services/paymentFlow";
import { confirmStorePurchase, startStoreCheckout } from "@/services/paymentService";
import { billingPeriodText, isOperationSettled, storeCheckoutErrorMessage } from "@/utility/paymentRules";
import { createUuid } from "@/utility/uuid";
import { isAxiosError } from "axios";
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
  restorePurchases,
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

/** Our own code: an earlier purchase attempt has to be resolved before another can start. */
const PURCHASE_IN_PROGRESS = "purchase-in-progress";

/** A store purchase that didn't go through; `cancelled` when the customer closed the store sheet. */
export class StorePurchaseError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = "StorePurchaseError";
  }

  get cancelled() { return this.code === ErrorCode.UserCancelled; }
  get alreadyOwned() { return this.code === ErrorCode.AlreadyOwned; }
  /** Not paid yet: a parent or the bank still has to approve it (e.g. Apple's Ask to Buy). */
  get awaitingApproval() { return this.code === ErrorCode.DeferredPayment || this.code === ErrorCode.Pending; }
  get inProgress() { return this.code === PURCHASE_IN_PROGRESS; }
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

export interface StorePrice {
  /** Localised by the store, e.g. "A$50.00". */
  price: string;
  /** How often it renews, e.g. "year"; null when the store didn't say. */
  period: string | null;
}

function storePeriod(product: ProductSubscription | undefined, offer: ReturnType<typeof googleOffer>) {
  if (product?.platform === "ios") {
    return product.subscriptionPeriodUnitIOS ? billingPeriodText({ unit: product.subscriptionPeriodUnitIOS, value: Number(product.subscriptionPeriodNumberIOS ?? 1) }) : null;
  }
  // The last pricing phase is the regular price, after any trial or introductory one.
  return billingPeriodText(offer?.pricingPhasesAndroid?.pricingPhaseList.at(-1)?.billingPeriod) ?? billingPeriodText(offer?.period);
}

/** The store's own price and renewal period per product ID. */
export async function loadStorePrices(items: readonly StoreProduct[]): Promise<Record<string, StorePrice>> {
  if (!items.length) return {};
  const products = await loadSubscriptions(items.map((item) => item.productId));
  return Object.fromEntries(items.flatMap((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    const offer = googleOffer(product, item.basePlanId);
    const price = offer?.displayPrice ?? product?.displayPrice;
    return price ? [[item.productId, { price, period: storePeriod(product, offer) }]] : [];
  }));
}

const purchaseAccountToken = (purchase: Purchase) =>
  ("appAccountToken" in purchase ? purchase.appAccountToken : null)
  ?? ("obfuscatedAccountIdAndroid" in purchase ? purchase.obfuscatedAccountIdAndroid : null)
  ?? null;

/** After the store answers without a purchase, how long its events may still take. */
const STORE_EVENT_MS = 3000;

/** Opens the store's subscription sheet for an opened context and resolves with the purchase. */
async function requestSubscription(context: StoreContext): Promise<Purchase> {
  const { productId, accountToken, basePlanId } = context;
  let offerToken: string | null = null;
  if (Platform.OS === "android") {
    offerToken = googleOffer((await loadSubscriptions([productId]))[0], basePlanId)?.offerTokenAndroid ?? null;
    if (!offerToken) throw new StorePurchaseError("This plan isn't available in Google Play yet.");
  } else {
    await connect();
  }
  // iPhone also replays older, unfinished transactions while the sheet is open: one with another
  // attempt's account token isn't this purchase.
  const isThis = (purchase: Purchase) => {
    const token = purchaseAccountToken(purchase);
    return purchase.productId === productId && (!token || token.toLowerCase() === accountToken.toLowerCase());
  };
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
      purchaseUpdatedListener((purchase) => { if (isThis(purchase)) settle(() => resolve(purchase)); }),
      purchaseErrorListener((error) => settle(() => reject(toStoreError(error)))),
    );
    requestPurchase({
      type: "subs",
      request: {
        apple: { sku: productId, appAccountToken: accountToken },
        google: { skus: [productId], obfuscatedAccountId: accountToken, subscriptionOffers: offerToken ? [{ sku: productId, offerToken }] : null },
      },
    }).then((result) => {
      if (Platform.OS !== "ios") return;
      const purchases = Array.isArray(result) ? result : result ? [result] : [];
      const mine = purchases.find(isThis);
      if (mine) return settle(() => resolve(mine));
      // The App Store returned the plan it already has, bought in another attempt.
      if (purchases.some((purchase) => purchase.productId === productId)) {
        return settle(() => reject(new StorePurchaseError("The App Store account already has this plan.", ErrorCode.AlreadyOwned)));
      }
      setTimeout(() => settle(() => reject(new StorePurchaseError("This purchase is waiting for approval.", ErrorCode.DeferredPayment))), STORE_EVENT_MS);
    }).catch((error: unknown) => settle(() => reject(toStoreError(error))));
  });
}

const errorText = (error: unknown) => {
  try { return isAxiosError(error) ? JSON.stringify(error.response?.data ?? "") : ""; } catch { return ""; }
};

const clock = (value: string) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The server refuses a second purchase while one is open: say until when. */
async function purchaseInProgress(userId: string) {
  const until = (await listOpenStoreContexts(userId)).pop()?.expiresAtUtc;
  return new StorePurchaseError(`An earlier purchase is still open, so a new one can't start yet. Please try again ${until ? `after ${clock(until)}` : "in about 30 minutes"}.`, PURCHASE_IN_PROGRESS);
}

/**
 * Handoff 30: one purchase attempt has one request ID, saved before the server is called and kept
 * until it answers, so a retry after a lost answer continues the same attempt. An attempt whose
 * store sheet was closed is resumed until it expires (30 minutes).
 */
async function openStoreContext(userId: string, product: StoreProduct, replacementAccepted: boolean): Promise<StoreContext> {
  const platform = storePlatform();
  const { productId } = product;
  const saved = await findOpenStoreContext({ userId, platform, productId, replacementAccepted });
  if (saved?.state === "purchased") {
    throw new StorePurchaseError("Your earlier payment is still being processed. Don't buy again: your plan starts once it's confirmed.", PURCHASE_IN_PROGRESS);
  }
  if (saved) return saved;

  const kind = `store-checkout:${platform}:${productId}`;
  for (;;) {
    let reused = true;
    const requestId = await requestIdFor(kind, String(replacementAccepted), userId, () => { reused = false; return createUuid(); });
    let checkout;
    try {
      checkout = (await startStoreCheckout({ requestId, consentAccepted: true, platform, productId, replacementAccepted })).data;
    } catch (error) {
      const info = toAppError(error);
      // Only a definite refusal ends the attempt; after a lost answer or a server fault the
      // purchase may be open, so the same request ID is sent again.
      if (info.kind === "http" && info.status! < 500 && ![401, 408, 429].includes(info.status!)) await clearSubmit(kind, userId);
      if (/already in progress/i.test(errorText(error))) throw await purchaseInProgress(userId);
      throw new StorePurchaseError(isAxiosError(error) || !(error instanceof Error) ? storeCheckoutErrorMessage(info) : error.message);
    }
    if (!checkout?.contextId || !checkout.accountToken) throw new StorePurchaseError("The purchase couldn't be started. Please try again.");
    // A request ID kept from long ago returns its old, expired purchase: start a fresh one.
    if (reused && Date.parse(checkout.expiresAtUtc) <= Date.now()) {
      await clearSubmit(kind, userId);
      continue;
    }
    const context: StoreContext = {
      contextId: checkout.contextId,
      accountToken: checkout.accountToken,
      productId: checkout.productId || productId,
      basePlanId: checkout.basePlanId ?? product.basePlanId ?? null,
      expiresAtUtc: checkout.expiresAtUtc,
      createdAtUtc: new Date().toISOString(),
      userId,
      platform,
      replacementAccepted,
    };
    await rememberStoreContext(context);
    await clearSubmit(kind, userId);
    return context;
  }
}

/**
 * Buys a yearly plan: opens the purchase with the backend (step 1), remembers the context so the
 * purchase can be re-sent after a crash or reinstall, then opens the store sheet (step 2). A
 * Google purchase can come back "pending" (paid later at a shop): it isn't paid yet.
 */
export async function buyStoreSubscription(userId: string, product: StoreProduct, replacementAccepted: boolean) {
  const context = await openStoreContext(userId, product, replacementAccepted);
  let purchase: Purchase;
  try {
    purchase = await requestSubscription(context);
  } catch (error) {
    // It may still be approved and paid later, so it mustn't be bought a second time.
    if (error instanceof StorePurchaseError && error.awaitingApproval) await markStoreContext(context.contextId, "purchased");
    throw error;
  }
  await markStoreContext(context.contextId, "purchased");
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

/**
 * Paid purchases the backend hasn't confirmed: unfinished on iPhone, unacknowledged on Google.
 * `owned` returns everything this store account owns, for when the store says "already owned".
 */
export async function unfinishedStorePurchases(owned = false): Promise<Purchase[]> {
  await connect();
  const purchases: Purchase[] = owned ? await getAvailablePurchases()
    : Platform.OS === "ios" ? await getPendingTransactionsIOS()
    : (await getAvailablePurchases()).filter((purchase) => "isAcknowledgedAndroid" in purchase && purchase.isAcknowledgedAndroid === false);
  return purchases.filter((purchase) => purchase.purchaseState === "purchased" && !!purchase.purchaseToken);
}

/** iPhone: a yearly renewal, which the store hands to the app like a new purchase. */
const isRenewal = (purchase: Purchase) =>
  "transactionReasonIOS" in purchase && purchase.transactionReasonIOS?.toUpperCase() === "RENEWAL";

export interface StoreRecovery {
  /** How many purchases the backend confirmed. */
  confirmed: number;
  /** A re-sent purchase still being checked, or refused for the first time: follow it by its context ID. */
  open: { purchase: Purchase; contextId: string } | null;
  /** Purchases with no open attempt here: confirmed before, or made for another AUETE account. */
  unmatched: number;
}

const NOTHING_RECOVERED: StoreRecovery = { confirmed: 0, open: null, unmatched: 0 };

let recovering: { accountId: string; run: Promise<StoreRecovery> } | null = null;

async function resendPurchases(accountId: string, owned: boolean): Promise<StoreRecovery> {
  const result: StoreRecovery = { ...NOTHING_RECOVERED };
  try {
    for (const purchase of await unfinishedStorePurchases(owned)) {
      try {
        const context = await findStoreContext(accountId, purchase.productId, purchaseAccountToken(purchase));
        // Without its context the purchase belongs to another account on this phone, or the
        // context was lost; the backend links it through the store's notifications instead.
        if (!context) {
          // The backend learns of renewals from Apple itself; unfinished, they'd be replayed forever.
          if (isRenewal(purchase)) await finishStorePurchase(purchase);
          result.unmatched += 1;
          continue;
        }
        const operation = (await sendStorePurchase(purchase, context.contextId)).data;
        if (!operation) continue;
        if (operation.status === "succeeded") {
          await finishStorePurchase(purchase, context.contextId);
          result.confirmed += 1;
        } else if (!isOperationSettled(operation) || context.state !== "settled") {
          result.open = { purchase, contextId: context.contextId };
        }
      } catch {
        // Rejected or offline: it stays unfinished and is tried again next time.
      }
    }
  } catch {
    // The store isn't reachable right now.
  }
  return result;
}

/**
 * Re-sends paid purchases the backend hasn't confirmed (the app closed, or the network failed),
 * each with its original context, and finishes the confirmed ones. Never throws.
 */
export function recoverStorePurchases(accountId: string, owned = false): Promise<StoreRecovery> {
  if (!storeAvailable()) return Promise.resolve({ ...NOTHING_RECOVERED });
  if (recovering?.accountId === accountId && !owned) return recovering.run;
  const previous = recovering?.run;
  const run = (async () => {
    await previous;
    return resendPurchases(accountId, owned);
  })();
  const entry = { accountId, run };
  recovering = entry;
  void run.then(() => { if (recovering === entry) recovering = null; });
  return run;
}

/** "Restore purchases": the store re-reads what its account owns, then anything unconfirmed is sent. */
export async function restoreStorePurchases(accountId: string): Promise<StoreRecovery> {
  await connect();
  try {
    await restorePurchases();
  } catch (error) {
    throw toStoreError(error);
  }
  return recoverStorePurchases(accountId, true);
}

/** Opens the store's subscription settings (manage or cancel), using the backend's link when given. */
export async function openStoreSubscriptions(manageUrl?: string | null, productId?: string | null) {
  if (manageUrl && /^https:\/\//.test(manageUrl)) {
    await Linking.openURL(manageUrl);
    return;
  }
  await deepLinkToSubscriptions(Platform.OS === "android" ? { packageNameAndroid: Constants.expoConfig?.android?.package ?? null, skuAndroid: productId ?? null } : null);
}
