import type { ApiPage, ApiResponse } from "./serviceProviderApi.interface";

/**
 * Guide 21 (BRD 18): Stripe payments and subscriptions. Every `…Minor` amount is integer
 * AUD cents (500 is AUD 5.00). Card details are only ever entered on Stripe's hosted page.
 */
export type PlanCode = "price_list" | "provider";

export interface PaymentPlanPrice {
  id?: number | null;
  /** "stripe", "app_store" or "google_play". */
  channel: string;
  /** The store's subscription product ID for app_store / google_play prices, e.g. "provider_year". */
  productId?: string | null;
  /** Google Play only: the subscription's base plan to buy. */
  basePlanId?: string | null;
  /** Stripe prices only; the stores show their own localised price. */
  amountMinor?: number | null;
  currency: string;
  isPublished: boolean;
  createdAtUtc?: string | null;
}

export interface PaymentPlan {
  code: PlanCode | string;
  name: string;
  description: string;
  isAvailable: boolean;
  isEligible: boolean;
  prices: PaymentPlanPrice[];
}

/**
 * Guide 23: an application-managed annual access term, bought with a one-off payment (no
 * automatic renewal). Renewal and upgrade actions follow canRenew / canUpgrade.
 */
export interface PaymentSubscription {
  termId?: number | null;
  channel: string;
  planCode: PlanCode | string;
  /** e.g. active, suspended (disputed), expired; display text comes from paymentRules. */
  status: string;
  paidFromUtc?: string | null;
  paidUntilUtc?: string | null;
  /** Older one-off yearly terms: manual renewal is open. */
  canRenew?: boolean;
  canUpgrade?: boolean;
  /** Guide 21 (V046): the plan renews by itself each year until cancelled. */
  autoRenews?: boolean;
  /** The member type changed and this plan no longer fits: the other plan is needed. */
  replacementRequired?: boolean;
  /** The member must turn off renewal themselves (Apple; the backend cancels Google and Stripe). */
  renewalOffRequired?: boolean;
  /** The other plan can be bought now; it starts a new paid year and the time left is lost. */
  canReplace?: boolean;
  /** The store's own subscription settings page (Apple / Google). */
  manageUrl?: string | null;
  upcomingPlanCode?: string | null;
  upcomingStartsAtUtc?: string | null;
  upcomingPaidUntilUtc?: string | null;
}

export interface PaymentBalance {
  /** Legacy compatibility only: never offer it as booking credit. */
  availablePaid: number;
  /** Spendable free inspection confirmations. */
  availableComplimentary: number;
  /** Paid funding held for outstanding refunds. */
  refundReserved: number;
}

/** GET /api/payments/me: verified benefits drive paid-feature visibility. */
export interface PaymentAccount {
  userId: number;
  /** The plan this member type should hold now (guide 21). */
  eligiblePlanCode?: string | null;
  hasStripeCustomer: boolean;
  hasPriceListAccess: boolean;
  hasProviderVisibility: boolean;
  confirmationFeeMinor?: number | null;
  informativeInspectionPriceMinor?: number | null;
  inspectionRequestsEnabled: boolean;
  subscription?: PaymentSubscription | null;
  balance: PaymentBalance;
}

export type PaymentOperationStatus = "queued" | "processing" | "requires_action" | "succeeded" | "failed" | "review_required";

/** One logical purchase/setup/cancellation, polled until it settles. */
export interface PaymentOperation {
  id: string;
  kind: string;
  status: PaymentOperationStatus | string;
  /** Stripe-hosted HTTPS page to open when status is requires_action. */
  checkoutUrl?: string | null;
  inspectionId?: number | null;
  cardRequestId?: number | null;
  /** Paid but the resource couldn't be created: an automatic full refund follows. */
  refundRequired: boolean;
  errorCode?: string | null;
  /** Guide 27: an outcome detail on success, e.g. CARD_ALREADY_SAVED for a card setup. */
  resultCode?: string | null;
  /** Guide 23: what the operation charged (cents; 0 for a free upgrade) and the access it bought. */
  amountMinor?: number | null;
  planCode?: string | null;
  accessStartsAtUtc?: string | null;
  accessEndsAtUtc?: string | null;
  refundStatus?: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** The base of every charging/setup request. Reuse the same requestId on retries. */
export interface PaymentOperationRequest {
  requestId: string;
  consentAccepted: boolean;
}

/** Backend request 7: a plan bought through Apple or Google, verified by the backend with the store. */
/** Guide 21: opens a store purchase; the context links the store purchase to this account. */
export interface StoreCheckoutRequest extends PaymentOperationRequest {
  platform: "ios" | "android";
  productId: string;
  /** The member agreed that the new plan starts a new paid year and the time left is lost. */
  replacementAccepted: boolean;
}

export interface StoreCheckout {
  /** Also the ID of the operation that confirms the purchase. */
  contextId: string;
  /** Sent to the store as Apple's appAccountToken / Google's obfuscated account ID. */
  accountToken: string;
  productId: string;
  /** Google Play only. */
  basePlanId?: string | null;
  /** Open the store sheet before this time. */
  expiresAtUtc: string;
}

export interface StorePurchaseRequest {
  contextId: string;
  platform: "ios" | "android";
  productId: string;
  /** StoreKit transaction ID on iPhone; the Google order ID (GPA.…) on Android, for display only. */
  transactionId: string | null;
  /** The signed StoreKit transaction (JWS) on iPhone; the Google Play purchase token on Android. */
  purchaseToken: string;
}

export interface SubscriptionPaymentRequest extends PaymentOperationRequest {
  planCode: PlanCode;
  replacementAccepted?: boolean;
}

export interface InspectionPaymentRequest extends PaymentOperationRequest {
  serviceId: number;
  streetAddress: string;
  suburb: string;
  regionCode: string;
  postalCode: string;
  note?: string | null;
}

export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
}

export interface PaymentTransaction {
  id: number;
  userId: number;
  purpose: string;
  amountMinor: number;
  refundedMinor: number;
  isDisputed: boolean;
  currency: string;
  /** "stripe", "apple" or "google"; missing from older responses, which means Stripe. */
  channel?: string | null;
  /** The store product for a plan bought through Apple or Google, e.g. "provider_year". */
  productId?: string | null;
  /** A receipt page; usually missing for App Store and Google Play payments. */
  receiptUrl?: string | null;
  createdAtUtc: string;
}

/** A free or paid inspection confirmation (funding unit). */
export interface PaymentConfirmation {
  id: number;
  userId: number;
  source: string;
  status: string;
  originalAmountMinor?: number | null;
  currency: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** Inspection refunds are automatic; there is no member refund request any more. */
export interface InspectionRefund {
  id: number;
  userId: number;
  confirmationId: number;
  isAutomatic: boolean;
  operationId?: string | null;
  status: string;
  reason: string;
  decisionReason?: string | null;
  originalAmountMinor: number;
  currency: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export type PaymentAccountResponse = ApiResponse<PaymentAccount>;
export type PaymentPlanListResponse = ApiResponse<PaymentPlan[]>;
export type StoreCheckoutResponse = ApiResponse<StoreCheckout>;
export type PaymentOperationResponse = ApiResponse<PaymentOperation>;
export type SavedCardListResponse = ApiResponse<SavedCard[]>;
export type PaymentTransactionPageResponse = ApiResponse<ApiPage<PaymentTransaction>>;
export type PaymentConfirmationPageResponse = ApiResponse<ApiPage<PaymentConfirmation>>;
export type InspectionRefundPageResponse = ApiResponse<ApiPage<InspectionRefund>>;
