import { ThemedText } from "@/components/ThemedText";
import { POLICY_LINKS } from "@/constants/Policies";
import { Spacing } from "@/constants/Theme";
import * as WebBrowser from "expo-web-browser";
import { StyleSheet, View } from "react-native";

/** Apple requires both links where an auto-renewing plan is sold. */
export function PlanLegalLinks() {
  const link = (label: string, url: string | null) => (url ? (
    <ThemedText type="link" onPress={() => void WebBrowser.openBrowserAsync(url)} accessibilityRole="link">{label}</ThemedText>
  ) : null);
  return (
    <View style={styles.row}>
      {link("Terms and Conditions", POLICY_LINKS.terms)}
      {link("Privacy Policy", POLICY_LINKS.privacy)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: Spacing.lg, marginBottom: Spacing.lg },
});
