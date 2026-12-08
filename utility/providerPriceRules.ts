import type { PriceItemRequestStatus, PriceRange, ProviderPrice } from "@/interfaces/providerPrice.interface";
import type { User } from "@/interfaces/user.interface";
import { PROVIDER_USER_TYPES, can } from "@/utility/access";
import { audToCents } from "@/utility/apiValues";
import * as yup from "yup";

/** The server picks the UTC calendar year for new and editable rows. */
export const currentUtcYear = (now = Date.now()) => new Date(now).getUTCFullYear();

export const PRICE_REQUEST_STATUS_LABELS: Record<PriceItemRequestStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

/** Writes need a provider type plus the operation's permission; history visibility isn't eligibility. */
export const canWriteProviderPrices = (user: User | null | undefined, userTypeCode?: string | null) =>
  !!userTypeCode && PROVIDER_USER_TYPES.includes(userTypeCode) && can(user, ["prices.manage"]);

/** The latest year for its business and item among the rows loaded (the server confirms). */
export const isLatestRow = (row: Pick<ProviderPrice, "id" | "businessId" | "itemId" | "calendarYear">, rows: readonly Pick<ProviderPrice, "id" | "businessId" | "itemId" | "calendarYear">[]) =>
  !rows.some((other) => other.id !== row.id && other.businessId === row.businessId && other.itemId === row.itemId && other.calendarYear > row.calendarYear);

export interface ProviderPriceActions {
  /** A confirmed amount is never edited by the trader (guide 28 has no member PUT). */
  edit: boolean;
  withdraw: boolean;
  /** Only with the original confirmed amount. */
  restore: boolean;
}

/**
 * Guide 28: one confirmed price per business, item and UTC year. A confirmed amount is locked.
 * The latest confirmed price can be withdrawn (published or retired item); it keeps the yearly
 * slot. This year's withdrawn price of a still-published item can be restored at its original
 * amount. The server makes the final call.
 */
export function providerPriceActions(
  row: ProviderPrice,
  rows: readonly ProviderPrice[],
  user: User | null | undefined,
  userTypeCode?: string | null,
  now = Date.now(),
): ProviderPriceActions {
  const owner = !!user?.id && String(row.providerUserId) === user.id;
  const eligible = owner && !row.businessArchivedAtUtc && !!userTypeCode && PROVIDER_USER_TYPES.includes(userTypeCode);
  const current = row.calendarYear === currentUtcYear(now);
  const withdrawn = !!row.withdrawnAtUtc;
  return {
    edit: false,
    withdraw: eligible && !withdrawn && isLatestRow(row, rows) && can(user, ["prices.delete"]),
    restore: eligible && withdrawn && current && row.itemStatus === "published" && can(user, ["prices.manage"]),
  };
}

/** The open draft for an item, if any (one per business, item and year). */
export const draftForItem = <T extends { itemId: number }>(drafts: readonly T[], itemId: number) =>
  drafts.find((draft) => draft.itemId === itemId) ?? null;

/** True when this item has a confirmed price (live or withdrawn) for the current UTC year: it's locked. */
export const isSetThisYear = (row: { submissionId?: number | null; calendarYear?: number | null }, now = Date.now()) =>
  !!row.submissionId && row.calendarYear === currentUtcYear(now);

/** "1 January 2027": when a locked price can next be set. */
export const nextPriceChangeDate = (now = Date.now()) => `1 January ${currentUtcYear(now) + 1}`;

/** Positive AUD with at most 2 decimals, inside the item's current min–max range. */
export function priceRangeError(value: string, item: PriceRange): string | null {
  let cents: number;
  try { cents = audToCents(value.trim()); } catch { return "Enter a positive amount with at most 2 decimal places."; }
  if (cents < audToCents(item.minProviderPrice) || cents > audToCents(item.maxProviderPrice)) return "Enter a price within the allowed range.";
  return null;
}

export interface PriceItemRequestFormValues {
  occupationCode: string;
  proposedName: string;
  proposedDescription: string;
  suggestedPrice: string;
}

export const PRICE_ITEM_REQUEST_FIELDS = ["occupationCode", "proposedName", "proposedDescription", "suggestedPrice"] as const satisfies readonly (keyof PriceItemRequestFormValues)[];

const isOptionalAmount = (value: string | undefined) => {
  if (!value?.trim()) return true;
  try { return audToCents(value.trim()) > 0; } catch { return false; }
};

export const priceItemRequestSchema: yup.ObjectSchema<PriceItemRequestFormValues> = yup.object({
  occupationCode: yup.string().trim().required("Choose an occupation"),
  proposedName: yup.string().trim().required("Enter a name for the item").max(150, "Use at most 150 characters"),
  proposedDescription: yup.string().trim().max(2000, "Use at most 2000 characters").defined(),
  suggestedPrice: yup.string().trim().defined().test("aud", "Enter a positive amount with at most 2 decimal places", isOptionalAmount),
});
