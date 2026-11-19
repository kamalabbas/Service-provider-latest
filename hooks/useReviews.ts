import { summarizeRatings, toReviews } from "@/utility/reviewRules";
import { useEffect, useMemo } from "react";
import { useMyInspections } from "./useInspections";

/** Enough pages for an accurate summary without loading a provider's whole history. */
const MAX_REVIEWS = 200;

/**
 * Reviews of the signed-in provider: their rated inspections. There is no reviews endpoint, so
 * these come from the provider's own inspection list and are only visible to them.
 */
export function useMyReviews() {
  const query = useMyInspections({ side: "provider", status: "rated", includeHidden: true });
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const loaded = data?.length ?? 0;

  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && loaded < MAX_REVIEWS) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, loaded, fetchNextPage]);

  const reviews = useMemo(() => toReviews(data ?? []), [data]);
  const summary = useMemo(() => summarizeRatings(reviews.map((review) => review.score)), [reviews]);
  return { ...query, reviews, summary, isComplete: !hasNextPage };
}
