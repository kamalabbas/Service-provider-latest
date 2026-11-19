import { RatingSummaryCard } from "@/components/review/RatingSummaryCard";
import { ReviewCard } from "@/components/review/ReviewCard";
import { ThemedText } from "@/components/ThemedText";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spacing } from "@/constants/Theme";
import { useMyReviews } from "@/hooks/useReviews";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

const FILTERS = [
  { label: "All", value: "all" },
  { label: "Comments", value: "comments" },
  { label: "4–5★", value: "high" },
  { label: "1–3★", value: "low" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

// What customers said about this provider's completed inspections.
export default function ReviewsScreen() {
  const router = useRouter();
  const { reviews, summary, isLoading, isError, isComplete, refetch } = useMyReviews();
  const [filter, setFilter] = useState<Filter>("all");

  const shown = reviews.filter((review) =>
    filter === "comments" ? !!review.note : filter === "high" ? review.score >= 4 : filter === "low" ? review.score <= 3 : true);

  return (
    <Screen hasHeader title="Reviews" subtitle="What customers say about your work." onRefresh={refetch}>
      {isLoading ? (
        <Loader visible overlay={false} message="Loading reviews…" />
      ) : isError ? (
        <Notice tone="warning" message="Reviews couldn't be loaded. Pull down to try again." />
      ) : (
        <>
          <RatingSummaryCard summary={summary} />
          {reviews.length === 0 ? (
            <Notice message="No reviews yet. Customers can rate an inspection after you complete it with their code." />
          ) : (
            <View>
              <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} style={styles.filters} />
              {shown.length === 0 ? (
                <ThemedText type="caption" tone="muted" style={styles.empty}>No reviews match this filter.</ThemedText>
              ) : (
                shown.map((review) => (
                  <ReviewCard
                    key={review.id}
                    review={review}
                    onPress={() => router.push({ pathname: "/(dashboard)/(inspections)/[id]", params: { id: String(review.id) } }, { withAnchor: true })}
                  />
                ))
              )}
              <ThemedText type="footnote" tone="muted" style={styles.footer}>
                {isComplete ? "Only you can read these comments. Customers searching see your average rating." : `Showing your latest ${reviews.length} reviews.`}
              </ThemedText>
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: { marginBottom: Spacing.lg },
  empty: { textAlign: "center", marginVertical: Spacing.lg },
  footer: { textAlign: "center", marginTop: Spacing.sm },
});
