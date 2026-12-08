import type { PriceCatalogueItem, PriceCatalogueStatus } from "./priceCatalogue.interface";
import type { ApiPage, ApiResponse } from "./serviceProviderApi.interface";

/** Guide 14. One row per business, catalogue item and UTC calendar year (chosen by the server). */
export interface ProviderPrice {
  id: number;
  businessId: number;
  businessName: string;
  businessArchivedAtUtc?: string | null;
  providerUserId: number;
  itemId: number;
  itemCode: string;
  itemName: string;
  itemStatus: PriceCatalogueStatus;
  occupationCode: string;
  currencyCode: string;
  calendarYear: number;
  price: number;
  /** Withdrawn rows are kept; they contribute nothing to the average. */
  withdrawnAtUtc?: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ProviderPriceEvent {
  id: number;
  submissionId: number;
  actorUserId: number;
  action: string;
  before?: Record<string, unknown> | null;
  after: Record<string, unknown>;
  createdAtUtc: string;
}

/** No year field: the server uses the current UTC year. */
export interface SubmitProviderPriceRequest {
  itemId: number;
  /** Positive AUD, 2 decimals, within the item's current range. */
  price: number;
}

/** Admin edit, or a member restore (current-year withdrawn row, with its original confirmed amount). */
export interface ChangeProviderPriceRequest {
  price: number;
}

export interface ProviderPriceFilters {
  businessId?: number;
  itemId?: number;
  /** 2020–9999. */
  year?: number;
  /** Both default to true on the server. */
  includeArchived?: boolean;
  includeWithdrawn?: boolean;
}

export type PriceItemRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface PriceItemRequest {
  id: number;
  businessId: number;
  businessName: string;
  businessArchivedAtUtc?: string | null;
  providerUserId: number;
  occupationCode: string;
  occupationName: string;
  proposedName: string;
  proposedDescription?: string | null;
  suggestedPrice?: number | null;
  status: PriceItemRequestStatus;
  /** Set on approval: a pending catalogue item that still needs publishing. */
  catalogueItemId?: number | null;
  decisionReason?: string | null;
  decidedByUserId?: number | null;
  decidedAtUtc?: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** One pending request per business, occupation and name (trimmed, case-insensitive). */
export interface CreatePriceItemRequest {
  occupationCode: string;
  proposedName: string;
  proposedDescription?: string | null;
  suggestedPrice?: number | null;
}

export interface PriceItemRequestEvent {
  id: number;
  requestId: number;
  actorUserId?: number | null;
  action: string;
  previousStatus?: string | null;
  status: string;
  reason?: string | null;
  createdAtUtc: string;
}

export interface PriceItemRequestFilters {
  status?: PriceItemRequestStatus;
  businessId?: number;
}

/** Approval creates a pending catalogue item; it doesn't publish it or submit a price. */
export interface ApprovePriceItemRequest {
  code: string;
  name: string;
  description?: string | null;
  guidePrice: number;
  minProviderPrice: number;
  maxProviderPrice: number;
}

export interface RejectPriceItemRequest {
  reason: string;
}

export interface AdminPriceItemRequestFilters extends PriceItemRequestFilters {
  providerUserId?: number;
}

export type ProviderPriceResponse = ApiResponse<ProviderPrice>;
export type ProviderPricePageResponse = ApiResponse<ApiPage<ProviderPrice>>;
export type ProviderPriceEventPageResponse = ApiResponse<ApiPage<ProviderPriceEvent>>;
/** The provider's pricing inputs for an item: the current range and Guide (private/admin views only). */
export interface PriceRange {
  guidePrice?: number | null;
  minProviderPrice: number;
  maxProviderPrice: number;
}

/** Items this business can price; unlike the Global list, these include Guide and Min/Max. */
export type AvailablePriceItem = PriceCatalogueItem & PriceRange & { guidePrice: number; sku?: string | null };

/**
 * Guide 28: a private, unconfirmed price for one item this UTC year. Saving again replaces the
 * amount; it doesn't change the current price, the guide or the average until it's confirmed.
 */
export interface ProviderPriceDraft {
  id: number;
  itemId: number;
  itemName: string;
  sku?: string | null;
  calendarYear: number;
  currencyCode: string;
  price: number;
}

/** The exact amount the trader just reviewed; a stale amount is refused. */
export interface ConfirmPriceDraftRequest {
  price: number;
}

export type ProviderPriceDraftResponse = ApiResponse<ProviderPriceDraft>;
export type ProviderPriceDraftPageResponse = ApiResponse<ApiPage<ProviderPriceDraft>>;

/**
 * Guide 22: one row per published item matching the business's active services. `id` is the
 * catalogue item; `submissionId` is the annual custom record (if any). The effective price is
 * the latest custom price, or Guide when there is none or it was withdrawn.
 */
export interface ProviderCurrentPrice extends PriceRange {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  occupationCode: string;
  occupationName: string;
  currencyCode: string;
  guidePrice: number;
  effectivePrice: number;
  /** "guide" or "custom". */
  priceSource: string;
  submissionId?: number | null;
  calendarYear?: number | null;
  withdrawnAtUtc?: string | null;
}

export type AvailablePriceItemPageResponse = ApiResponse<ApiPage<AvailablePriceItem>>;
export type ProviderCurrentPricePageResponse = ApiResponse<ApiPage<ProviderCurrentPrice>>;
export type PriceItemRequestResponse = ApiResponse<PriceItemRequest>;
export type PriceItemRequestPageResponse = ApiResponse<ApiPage<PriceItemRequest>>;
export type PriceItemRequestEventPageResponse = ApiResponse<ApiPage<PriceItemRequestEvent>>;
