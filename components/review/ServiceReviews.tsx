import { ThemedText } from "@/components/ThemedText";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Spacing } from "@/constants/Theme";
import { useServiceReviews } from "@/hooks/useServices";
import { toAppError } from "@/services/apiError";
import { useAuthStore } from "@/stores/authStore";
import { feedSummary, fromServiceReview } from "@/utility/reviewRules";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { RatingSummaryCard } from "./RatingSummaryCard";
import { ReviewCard } from "./ReviewCard";

/**
 * Guide 27: what customers wrote about this provider, across all their listings, newest first.
 * The summary uses the feed's totals, so it covers reviews on pages not loaded yet.
 */
export function ServiceReviews({ serviceId }: { serviceId: number }) {
  const queryClient = useQueryClient();
  const accountId = useAuthStore((state) => state.user?.id ?? null);
  const reviews = useServiceReviews(serviceId);
  const pages = reviews.data?.pages ?? [];
  const first = pages[0]?.data ?? null;
  const items = pages.flatMap((page) => page.data?.items ?? []).map(fromServiceReview);
  const gone = reviews.isError && toAppError(reviews.error).status === 404;

  // The listing stopped being discoverable: refresh search so it drops out of the results.
  useEffect(() => {
    if (gone) void queryClient.invalidateQueries({ queryKey: ["services", accountId] });
  }, [gone, accountId, queryClient]);

  return (
    <View style={styles.section}>
      <ThemedText type="footnote" tone="muted" style={styles.title}>REVIEWS</ThemedText>
      {reviews.isLoading ? (
        <Loader visible overlay={false} message="Loading reviews…" />
      ) : gone ? (
        <Notice tone="warning" message="This service is no longer available, so its reviews can't be shown." />
      ) : reviews.isError ? (
        <View style={styles.gap}>
          <Notice tone="warning" message="Reviews couldn't be loaded." />
          <PrimaryButton title="Try again" variant="secondary" size="md" onPress={() => reviews.refetch()} />
        </View>
      ) : (
        <>
          <RatingSummaryCard summary={feedSummary(first)} />
          {items.length === 0 ? (
            <Notice message="No reviews yet." />
          ) : (
            items.map((review) => <ReviewCard key={review.id} review={review} />)
          )}
          {reviews.hasNextPage ? (
            <PrimaryButton
              title={reviews.isFetchingNextPage ? "Loading..." : "Show more reviews"}
              variant="secondary"
              onPress={() => reviews.fetchNextPage()}
              loading={reviews.isFetchingNextPage}
              disabled={reviews.isFetchingNextPage}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: Spacing.xl },
  title: { marginBottom: Spacing.sm, marginLeft: Spacing.lg },
  gap: { gap: Spacing.md },
});
