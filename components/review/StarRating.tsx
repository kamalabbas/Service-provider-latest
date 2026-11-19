import { useThemeColor } from "@/hooks/useThemeColor";
import { starIcons } from "@/utility/reviewRules";
import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, View } from "react-native";

/** Read-only stars, rounded to the nearest half star. */
export function StarRating({ score, size = 16 }: { score: number | null | undefined; size?: number }) {
  const filled = useThemeColor({}, "warning");
  const empty = useThemeColor({}, "textMuted");
  const label = score == null ? "No rating" : `${score} out of 5 stars`;
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel={label}>
      {starIcons(score).map((icon, index) => (
        <Ionicons key={index} name={icon} size={size} color={icon === "star-outline" ? empty : filled} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 2 },
});
