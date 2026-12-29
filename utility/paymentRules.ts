import type { PaymentAccount, PaymentOperation, PaymentPlan, PaymentSubscription, PaymentTransaction } from "@/interfaces/payment.interface";
import type { AppError } from "@/services/apiError";

/** Integer cents to "AUD 5.00" (guide 28: show the currency code, Australian format on every phone); zero and refunds display too. */
export function formatMinor(amountMinor: number | null | undefined, currency = "AUD", locale = "en-AU"): string {
  if (amountMinor == null || !Number.isSafeInteger(amountMinor)) return "—";
  return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() || "AUD", currencyDisplay: "code" }).format(amountMinor / 100);
}

// Card details are only typed on Stripe's own pages. Anything else is refused, so a tampered
// response can't send someone to a look-alike payment page.
const STRIPE_HOSTS = ["checkout.stripe.com", "invoice.stripe.com", "pay.stripe.com", "billing.stripe.com"];

export function isTrustedPaymentUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && STRIPE_HOSTS.includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const RECEIPT_HOSTS = ["pay.google.com", "payments.google.com", "play.google.com"];

/** Receipts are pages of whoever took the payment: Stripe, Apple or Google Play. */
export function isTrustedReceiptUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && isReceiptHost(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const isReceiptHost = (host: string) => host.endsWith(".stripe.com") || host.endsWith(".apple.com") || RECEIPT_HOSTS.includes(host);

/** Where Stripe's return page sends the customer: back into the app, which closes the browser. */
export const PAYMENT_RETURN_PATH = "payment-return";

export interface PaymentReturn {
  operationId: string | null;
  checkout: "success" | "cancel" | null;
}

const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The app's link scheme (app.json "scheme"). */
export const APP_SCHEME = "service-provider";

/**
 * Guide 27: reads service-provider://payment-return?operationId=…&checkout=success|cancel. Only that
 * scheme and host are accepted, and only a well-formed operation ID is kept. checkout is just what
 * the browser did: the payment's real outcome always comes from the server.
 */
export function parsePaymentReturn(url: string | null | undefined): PaymentReturn | null {
  if (!url) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  const path = `${parsed.host}${parsed.pathname}`.replace(/^\/+|\/+$/g, "");
  if (parsed.protocol !== `${APP_SCHEME}:` || path !== PAYMENT_RETURN_PATH) return null;
  const operationId = parsed.searchParams.get("operationId");
  const checkout = parsed.searchParams.get("checkout");
  return {
    operationId: operationId && OPERATION_ID.test(operationId) ? operationId : null,
    checkout: checkout === "success" || checkout === "cancel" ? checkout : null,
  };
}

export const SETTLED_STATUSES = ["succeeded", "failed", "review_required"];

/** queued/processing/requires_action keep polling; the rest are final. */
export const isOperationSettled = (operation: Pick<PaymentOperation, "status"> | null | undefined) =>
  !!operation && SETTLED_STATUSES.includes(operation.status);

export interface OperationView {
  title: string;
  text: string;
  tone: "info" | "success" | "warning" | "danger";
}

/**
 * How a payment is made: "store" is a plan paid in Google Play or the App Store; "retired" is a
 * plan payment an older version started on Stripe, which phones no longer open.
 */
export type OperationSource = "stripe" | "store" | "retired";

/** What to tell the member about an operation, in plain language. */
export function operationView(operation: Pick<PaymentOperation, "status" | "refundRequired" | "errorCode"> & Partial<Pick<PaymentOperation, "amountMinor" | "accessEndsAtUtc" | "refundStatus">>, source: OperationSource = "stripe"): OperationView {
  // The store takes the money before our server checks it, so never say "nothing was charged".
  if (source === "store" && operation.status === "failed") {
    return { title: "Payment not confirmed", text: `${storePurchaseErrorMessage({ code: operation.errorCode ?? undefined })}${operation.errorCode ? ` (${operation.errorCode})` : ""}`, tone: "warning" };
  }
  if (source === "retired" && operation.status === "requires_action") {
    return { title: "Old payment, not finished", text: "This payment was started in an older version of the app and wasn't paid. Cancel it, then subscribe again below.", tone: "info" };
  }
  // A plan purchase says until when its paid year runs.
  if (operation.status === "succeeded" && !operation.refundRequired && operation.accessEndsAtUtc) {
    const until = new Date(operation.accessEndsAtUtc).toLocaleDateString();
    return { title: "All done", text: `Your payment was confirmed. Your access runs until ${until}.`, tone: "success" };
  }
  if (operation.status === "succeeded" && operation.refundRequired && operation.refundStatus === "succeeded") {
    return { title: "Payment refunded", text: "We couldn't activate this purchase, so the full amount was refunded.", tone: "warning" };
  }
  switch (operation.status) {
    case "queued":
    case "processing":
      return { title: "Processing payment", text: "This usually takes a few seconds. You can leave this screen; we'll keep checking.", tone: "info" };
    case "requires_action":
      return { title: "Finish on Stripe", text: "Complete the payment on Stripe's secure page. Come back here when you're done.", tone: "info" };
    case "succeeded":
      return operation.refundRequired
        ? { title: "Payment refunded", text: "Your payment went through, but we couldn't complete the request, so the full amount is being refunded automatically.", tone: "warning" }
        : { title: "All done", text: "Your payment was confirmed.", tone: "success" };
    case "review_required":
      return { title: "Under review", text: `Our team needs to check this payment. You don't need to pay again; we'll update you. If you contact support, give them the reference below${operation.errorCode ? ` and the code ${operation.errorCode}` : ""}.`, tone: "warning" };
    default:
      return { title: "Payment didn't go through", text: operation.errorCode ? `Nothing was charged for this attempt (${operation.errorCode}).` : "Nothing was charged for this attempt. You can try again.", tone: "danger" };
  }
}

/** The price shown for a plan on a channel; only published prices can be bought. */
export function planPrice(plan: Pick<PaymentPlan, "prices">, channel = "stripe") {
  return plan.prices.find((price) => price.channel === channel && price.isPublished) ?? null;
}

/** Guide 21: plans are sold through the phone's own store. */
export const STORE_CHANNELS: Record<string, string> = { ios: "app_store", android: "google_play" };

export const CHANNEL_NAMES: Record<string, string> = { stripe: "card (Stripe)", app_store: "the App Store", google_play: "Google Play" };

/**
 * How plans are sold here. Apple and Google don't allow another way to pay for in-app plans, so a
 * phone sells them only through its own store, never Stripe: a plan without a store product ID
 * is shown as not available. Stripe is used only off the phone.
 */
export function planSaleChannel(platform: string | undefined): string {
  return (platform && STORE_CHANNELS[platform]) || "stripe";
}

/** True when this phone's store has none of the plans yet (the backend hasn't published them). */
export function storePlansMissing(plans: readonly Pick<PaymentPlan, "prices">[], channel: string): boolean {
  return channel !== "stripe" && plans.length > 0 && !plans.some((plan) => !!planProductId(plan, channel));
}

/** Paid in the store, but our server hasn't confirmed it: it is re-sent automatically. */
export const STORE_RETRY_MESSAGE = "Your payment went through, but we couldn't confirm it yet. Don't buy again: we'll keep trying each time you open the app.";

/** Store purchase refusals, shown in Your plan (the endpoint doesn't toast). */
export function storePurchaseErrorMessage(error: { code?: string }): string {
  switch (error.code) {
    case "STORE_PURCHASE_INVALID":
      return "We couldn't verify this purchase with the store. Don't buy again yet: if you were charged, the store refunds purchases we can't confirm. Contact support if you need help.";
    case "STORE_PURCHASE_USED":
      return "This purchase is already linked to another account. Contact support if you need help.";
    case "PLAN_NOT_ELIGIBLE":
      return "This plan isn't available for your account type. If you were charged, contact support.";
    case "PAYMENTS_UNAVAILABLE":
      return "Payments are unavailable right now. Please try again later.";
    default:
      return STORE_RETRY_MESSAGE;
  }
}

/** Why a store purchase couldn't be opened. Nothing has been charged at this point. */
export function storeCheckoutErrorMessage(error: Pick<AppError, "kind" | "message" | "code" | "status" | "traceId">): string {
  if (error.kind === "timeout" || error.kind === "network") return "We couldn't reach our server, so the store wasn't opened. Please try again: it continues the same purchase, so you won't be charged twice.";
  const text = error.code === "PLAN_NOT_ELIGIBLE" ? "This plan isn't available for your account type."
    : error.code === "PAYMENTS_UNAVAILABLE" ? "Payments are unavailable right now. Please try again later."
    : error.message;
  const details = [error.status ? `error ${error.status}` : null, error.traceId ? `reference ${error.traceId}` : null].filter(Boolean).join(", ");
  return details ? `${text} (${details})` : text;
}

/** The store product to buy for a plan on a store channel, or null. */
export function planProductId(plan: Pick<PaymentPlan, "prices">, channel: string): string | null {
  return channel === "stripe" ? null : planPrice(plan, channel)?.productId ?? null;
}

/** Fallback names when the plan list isn't loaded. */
const PLAN_NAMES: Record<string, string> = { price_list: "Price list", provider: "Provider" };

/**
 * Guide 21 (V046) yearly plans renew automatically until cancelled:
 * - subscribe: no current plan; buy one.
 * - replace: the member type changed and the backend allows buying the other plan now; it
 *   starts a new paid year and the time left on the old plan is lost.
 * - checking: Google Play is being asked whether the plan renewed; don't buy meanwhile.
 * - current / unavailable: nothing to buy. Renewal happens by itself, so there is no renew step.
 */
export type PlanAction = "subscribe" | "replace" | "current" | "checking" | "unavailable";

export function planAction(plan: PaymentPlan, account: Pick<PaymentAccount, "subscription"> | null | undefined, channel = "stripe"): PlanAction {
  const current = activeSubscription(account?.subscription);
  if (current?.planCode === plan.code) return "current";
  if (isCheckingRenewal(account?.subscription)) return "checking";
  if (!plan.isAvailable || !plan.isEligible || !planPrice(plan, channel)) return "unavailable";
  if (channel !== "stripe" && !planProductId(plan, channel)) return "unavailable";
  if (!current) return "subscribe";
  return current.canReplace ? "replace" : "unavailable";
}

/**
 * Handoff 30: a Google Play plan that reached its end date but still renews by itself. The renewal
 * probably just hasn't reached our server yet, which is checking with Google Play.
 */
export const isCheckingRenewal = (subscription: PaymentSubscription | null | undefined) =>
  !!subscription && subscription.channel === "google_play" && subscription.status === "expired" && subscription.autoRenews === true;

/** A term that grants (or held, while suspended) benefits now; a cancelled one lasts until its paid end. */
export function activeSubscription(subscription: PaymentSubscription | null | undefined, now = Date.now()) {
  if (!subscription) return null;
  if (["cancelled", "canceled"].includes(subscription.status)) return Date.parse(subscription.paidUntilUtc ?? "") > now ? subscription : null;
  return ["active", "suspended", "past_due"].includes(subscription.status) ? subscription : null;
}

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  suspended: "Suspended",
  past_due: "Suspended",
  expired: "Expired",
  refunded: "Refunded",
  cancelled: "Cancelled",
  canceled: "Cancelled",
};

export const REFUND_STATUS_LABELS: Record<string, string> = {
  processing: "Refund in progress",
  succeeded: "Refunded",
  failed: "Refund needs review",
  review_required: "Refund needs review",
  rejected: "Refund declined",
  withdrawn: "Refund withdrawn",
};

/** Funding sources on card requests and inspections. */
export const FUNDING_LABELS: Record<string, string> = {
  paid: "Paid",
  allowance: "Free ID card credit",
  admin_waiver: "Free (arranged by our team)",
  legacy: "Before payments",
  complimentary: "Free inspection credit",
};

/** A short sentence about the paid term and whether it renews. */
export function subscriptionSummary(subscription: PaymentSubscription, plans: readonly PaymentPlan[] = []): string {
  const name = (code?: string | null) => plans.find((plan) => plan.code === code)?.name ?? PLAN_NAMES[code ?? ""] ?? code ?? "";
  const until = subscription.paidUntilUtc ? new Date(subscription.paidUntilUtc).toLocaleDateString() : null;
  if (subscription.status === "suspended" || subscription.status === "past_due") {
    return "Your benefits are paused while a payment issue is sorted out. Check your payment method in the store, or contact support.";
  }
  if (isCheckingRenewal(subscription)) return "Checking subscription status… Google Play is confirming your renewal. Please don't subscribe again yet.";
  if (!activeSubscription(subscription)) return "Your plan has ended. Subscribe again to get your benefits back.";
  const store = CHANNEL_NAMES[subscription.channel] ?? "the store";
  const renews = subscription.autoRenews && !["cancelled", "canceled"].includes(subscription.status);
  const parts = [renews
    ? `Renews automatically${until ? ` on ${until}` : ""}. You can cancel any time in ${subscription.channel === "stripe" ? "Your plan" : store}.`
    : `Paid until ${until ?? "the end of your term"}. It won't renew.`];
  if (subscription.upcomingPlanCode) parts.push(`${name(subscription.upcomingPlanCode)} starts when this one ends.`);
  return parts.join(" ");
}

/** One line on the member's plan, for the Account list and Home; null until the account is loaded. */
export function planStatusText(account: Pick<PaymentAccount, "subscription"> | null | undefined): string | null {
  if (!account) return null;
  const { subscription } = account;
  if (!subscription) return "No plan yet";
  if (isCheckingRenewal(subscription)) return "Checking your renewal…";
  const term = activeSubscription(subscription);
  if (!term) return "Your plan has ended";
  const name = `${PLAN_NAMES[term.planCode] ?? term.planCode} plan`;
  if (term.status === "suspended" || term.status === "past_due") return `${name}: paused, payment problem`;
  const until = term.paidUntilUtc ? new Date(term.paidUntilUtc).toLocaleDateString() : null;
  if (!until) return name;
  return `${name}: ${term.autoRenews && term.status === "active" ? "renews" : "ends"} on ${until}`;
}

/** Payment history names channels "apple"/"google", unlike the subscription's "app_store"/"google_play". */
const TRANSACTION_CHANNELS: Record<string, string> = { apple: "App Store", google: "Google Play", stripe: "Stripe" };
const PRODUCT_NAMES: Record<string, string> = { provider_year: "Provider", price_list_year: "Price list" };
const PURPOSE_LABELS: Record<string, string> = {
  subscription: "Subscription payment",
  inspection_confirmation: "Inspection booking fee",
  card_request: "ID card",
};

/** What a payment was for and how it was paid. First purchases and renewals are both "subscription". */
export function transactionLabels(item: Pick<PaymentTransaction, "purpose" | "channel" | "productId">): { title: string; channel: string } {
  const label = PURPOSE_LABELS[item.purpose] ?? item.purpose;
  const product = item.purpose === "subscription" && item.productId ? PRODUCT_NAMES[item.productId] : undefined;
  const channel = item.channel || "stripe";
  return { title: product ? `${product}: ${label.toLowerCase()}` : label, channel: TRANSACTION_CHANNELS[channel] ?? channel };
}

/** A store's billing period as "year" or "3 months", from its unit and count or an ISO period ("P1Y"). */
export function billingPeriodText(period: { unit: string; value: number } | string | null | undefined): string | null {
  const iso = typeof period === "string" ? /^P(\d+)([DWMY])$/.exec(period) : null;
  const parts = iso ? { unit: { D: "day", W: "week", M: "month", Y: "year" }[iso[2]]!, value: Number(iso[1]) } : typeof period === "string" ? null : period;
  if (!parts || !["day", "week", "month", "year"].includes(parts.unit) || !(parts.value > 0)) return null;
  if (parts.unit === "month" && parts.value === 12) return "year";
  return parts.value === 1 ? parts.unit : `${parts.value} ${parts.unit}s`;
}

const RENEWAL_NOTICE_DAYS = 30;

/**
 * Something the member needs to act on about their plan, or null: their member type changed and
 * the plan must change (guide 21), or the plan ends within 30 days and won't renew.
 */
export function renewalReminder(account: Pick<PaymentAccount, "subscription" | "eligiblePlanCode"> | null | undefined, now = Date.now()): string | null {
  const term = activeSubscription(account?.subscription);
  if (!term) return null;
  const until = term.paidUntilUtc ? new Date(term.paidUntilUtc).toLocaleDateString() : null;
  if (term.replacementRequired) {
    const next = PLAN_NAMES[account?.eligiblePlanCode ?? ""] ?? "new";
    if (term.renewalOffRequired && term.channel === "app_store") {
      return `Your member type changed, so you need the ${next} plan. Turn off your current plan's renewal in the App Store, then come back here.`;
    }
    return term.canReplace
      ? `Your member type changed, so you need the ${next} plan. You can buy it now (the time left on your current plan is lost) or when your current plan ends${until ? ` on ${until}` : ""}.`
      : `Your member type changed, so your current plan won't renew. You can buy the ${next} plan when it ends${until ? ` on ${until}` : ""}.`;
  }
  if (term.autoRenews || term.upcomingPlanCode || !term.paidUntilUtc) return null;
  const daysLeft = (new Date(term.paidUntilUtc).getTime() - now) / 86_400_000;
  if (daysLeft > RENEWAL_NOTICE_DAYS) return null;
  return `Your plan ends on ${until} and won't renew. Subscribe again to keep your benefits.`;
}


/**
 * Which plans a member is offered. Tradespeople only ever see Provider ($50, it includes the price
 * guide), even if they once held Price list. Everyone else gets Price list ($1), plus any plan they
 * already hold or prepaid. Until the member type is known nothing is offered, so the screen never
 * shows the wrong plan while it loads.
 */
export function plansForMember(plans: readonly PaymentPlan[], userTypeCode: string | null | undefined, subscription?: PaymentSubscription | null): PaymentPlan[] {
  if (!userTypeCode) return [];
  if (userTypeCode === "tradeperson") return plans.filter((plan) => plan.code === "provider");
  const held = [subscription?.planCode, subscription?.upcomingPlanCode].filter(Boolean);
  return plans.filter((plan) => plan.code === "price_list" || held.includes(plan.code));
}
