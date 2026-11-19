import { ThemedText } from "@/components/ThemedText";
import { Radius, Shadow, Spacing, Typography } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import type { RatingSummary } from "@/utility/reviewRules";
import { StyleSheet, Text, View } from "react-native";
import { StarRating } from "./StarRating";

/** The big average, stars and count, with a 5→1 breakdown when it's known. */
export function RatingSummaryCard({ summary, showBreakdown = true }: { summary: RatingSummary; showBreakdown?: boolean }) {
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  const text = useThemeColor({}, "text");
  const star = useThemeColor({}, "warning");
  const track = useThemeColor({}, "muted");
  const { average, count, breakdown } = summary;
  const largest = Math.max(1, ...breakdown);

  return (
    <View style={[styles.card, Shadow.card, { backgroundColor: surface, borderColor: border }]}>
      <View style={styles.score}>
        <Text style={[styles.average, { color: text }]}>{average == null ? "–" : average.toFixed(1)}</Text>
        <StarRating score={average} size={18} />
        <ThemedText type="caption" tone="muted">
          {count === 0 ? "No reviews yet" : `${count} ${count === 1 ? "review" : "reviews"}`}
        </ThemedText>
      </View>
      {showBreakdown && count > 0 ? (
        <View style={styles.bars}>
          {breakdown.map((value, index) => (
            <View key={index} style={styles.barRow} accessible accessibilityLabel={`${5 - index} stars: ${value}`}>
              <ThemedText type="footnote" tone="muted" style={styles.barLabel}>{5 - index}</ThemedText>
              <View style={[styles.track, { backgroundColor: track }]}>
                <View style={[styles.fill, { backgroundColor: star, width: `${(value / largest) * 100}%` }]} />
              </View>
              <ThemedText type="footnote" tone="muted" style={styles.barCount}>{value}</ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xl,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.xl,
  },
  score: { alignItems: "center", gap: Spacing.xs },
  average: { ...Typography.display, fontSize: Typography.display.fontSize * 1.4, lineHeight: Typography.display.lineHeight * 1.4 },
  bars: { flex: 1, gap: Spacing.xs },
  barRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  barLabel: { width: Spacing.md, textAlign: "center" },
  track: { flex: 1, height: Spacing.sm, borderRadius: Radius.pill, overflow: "hidden" },
  fill: { height: "100%", borderRadius: Radius.pill },
  barCount: { minWidth: Spacing.xl, textAlign: "right" },
});
