import { ThemedText } from "@/components/ThemedText";
import { Avatar } from "@/components/ui/Avatar";
import { Radius, Shadow, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import { reviewDate, type Review } from "@/utility/reviewRules";
import { Pressable, StyleSheet, View } from "react-native";
import { StarRating } from "./StarRating";

/** One review: who, stars, when, what for, and their comment. */
export function ReviewCard({ review, onPress, showService = true }: { review: Review; onPress?: () => void; showService?: boolean }) {
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  const when = reviewDate(review.ratedAtUtc);

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [styles.card, Shadow.card, { backgroundColor: surface, borderColor: border, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={styles.header}>
        <Avatar name={review.reviewer} size={36} />
        <View style={styles.who}>
          <ThemedText type="label">{review.reviewer}</ThemedText>
          <View style={styles.meta}>
            <StarRating score={review.score} size={14} />
            {when ? <ThemedText type="footnote" tone="muted">{when}</ThemedText> : null}
          </View>
        </View>
      </View>
      {review.note ? (
        <ThemedText style={styles.note}>{`“${review.note}”`}</ThemedText>
      ) : (
        <ThemedText type="caption" tone="muted" style={styles.note}>No comment left.</ThemedText>
      )}
      {showService ? <ThemedText type="footnote" tone="muted">{review.serviceTitle}</ThemedText> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.lg, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, marginBottom: Spacing.md, gap: Spacing.sm },
  header: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  who: { flex: 1, gap: Spacing.xxs },
  meta: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  note: { marginTop: Spacing.xs },
});
