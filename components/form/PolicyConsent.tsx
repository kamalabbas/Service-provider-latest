import { ThemedText } from "@/components/ThemedText";
import { POLICY_LINKS } from "@/constants/Policies";
import { Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as WebBrowser from "expo-web-browser";
import { Pressable, StyleSheet, View } from "react-native";

type Props = { checked: boolean; onChange: (next: boolean) => void; error?: string };

/** The sign-up agreement: required before an account can be created. */
export function PolicyConsent({ checked, onChange, error }: Props) {
  const tint = useThemeColor({}, "tint");
  const border = useThemeColor({}, "borderColor");
  const errorColor = useThemeColor({}, "error");
  const surface = useThemeColor({}, "surface");

  const link = (label: string, url: string | null) =>
    url ? (
      <ThemedText type="link" onPress={() => WebBrowser.openBrowserAsync(url)} accessibilityRole="link">{label}</ThemedText>
    ) : (
      <ThemedText type="defaultSemiBold">{label}</ThemedText>
    );

  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => onChange(!checked)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel="I agree to the Terms and Conditions and Privacy Policy"
        style={[styles.row, { backgroundColor: surface, borderColor: error ? errorColor : checked ? tint : border }]}
      >
        <Ionicons name={checked ? "checkbox" : "square-outline"} size={24} color={checked ? tint : error ? errorColor : border} />
        <ThemedText type="callout" style={styles.text}>
          {"I agree to the "}
          {link("Terms and Conditions", POLICY_LINKS.terms)}
          {" and "}
          {link("Privacy Policy", POLICY_LINKS.privacy)}
          {"."}
        </ThemedText>
      </Pressable>
      {error ? <ThemedText type="caption" tone="error" style={styles.error}>{error}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: Spacing.lg },
  row: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md, padding: Spacing.lg, borderRadius: Radius.md, borderWidth: 1.5 },
  text: { flex: 1 },
  error: { marginTop: Spacing.xs },
});
