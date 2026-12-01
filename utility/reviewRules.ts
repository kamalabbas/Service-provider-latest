import type { Inspection } from "@/interfaces/inspection.interface";
import type { ServiceReview, ServiceReviewPage } from "@/interfaces/service.interface";

/** A rated inspection, as a review. */
export interface Review {
  id: number;
  score: number;
  note: string | null;
  reviewer: string;
  serviceTitle: string;
  ratedAtUtc: string | null;
}

export interface RatingSummary {
  average: number | null;
  count: number;
  /** How many reviews gave 5, 4, 3, 2 and 1 stars, in that order. */
  breakdown: [number, number, number, number, number];
}

/** First name and last initial: "Kamal Abbas" → "Kamal A.". Reviews never show full names. */
export function reviewerName(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "A customer";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export const isValidScore = (score: unknown): score is number => Number.isInteger(score) && (score as number) >= 1 && (score as number) <= 5;

/** Rated inspections become reviews, newest first. */
export function toReviews(inspections: readonly Inspection[]): Review[] {
  return inspections
    .filter((inspection) => isValidScore(inspection.ratingScore))
    .map((inspection) => ({
      id: inspection.id,
      score: inspection.ratingScore!,
      note: inspection.ratingNote?.trim() || null,
      reviewer: reviewerName(inspection.requesterName),
      serviceTitle: inspection.serviceTitle,
      ratedAtUtc: inspection.ratedAtUtc ?? inspection.completedAtUtc ?? null,
    }))
    .sort((a, b) => (b.ratedAtUtc ?? "").localeCompare(a.ratedAtUtc ?? ""));
}

export function summarizeRatings(scores: readonly number[]): RatingSummary {
  const valid = scores.filter(isValidScore);
  const breakdown: RatingSummary["breakdown"] = [0, 0, 0, 0, 0];
  for (const score of valid) breakdown[5 - score] += 1;
  const average = valid.length ? Math.round((valid.reduce((sum, score) => sum + score, 0) / valid.length) * 10) / 10 : null;
  return { average, count: valid.length, breakdown };
}

/** Star icons for a score, rounded to the nearest half: "star", "star-half" or "star-outline". */
export function starIcons(score: number | null | undefined): ("star" | "star-half" | "star-outline")[] {
  const halves = Math.round(Math.min(5, Math.max(0, score ?? 0)) * 2);
  return [1, 2, 3, 4, 5].map((position) => (halves >= position * 2 ? "star" : halves === position * 2 - 1 ? "star-half" : "star-outline"));
}

/** "Today", "Yesterday", "3 days ago", or the date. */
export function reviewDate(value: string | null | undefined, now = Date.now()): string {
  if (!value) return "";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "";
  const days = Math.floor((now - time) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(time).toLocaleDateString();
}

/** Guide 27: a provider review from the public reviews feed, as a review card. */
export const fromServiceReview = (review: ServiceReview): Review => ({
  id: review.id,
  score: review.score,
  note: review.note?.trim() || null,
  reviewer: review.reviewerName?.trim() || "A customer",
  serviceTitle: review.serviceTitle,
  ratedAtUtc: review.ratedAtUtc,
});

/** The feed's totals (all visible reviews, not just the loaded page) as a summary card. */
export function feedSummary(page: Pick<ServiceReviewPage, "providerAverageRating" | "providerRatingCount" | "ratingCounts"> | null | undefined): RatingSummary {
  const count = (score: number) => Math.max(0, Math.trunc(Number(page?.ratingCounts?.[String(score)] ?? 0)) || 0);
  return {
    average: page?.providerAverageRating ?? null,
    count: page?.providerRatingCount ?? 0,
    breakdown: [count(5), count(4), count(3), count(2), count(1)],
  };
}
