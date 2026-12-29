import { ThemedText } from "@/components/ThemedText";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { StyleSheet, View } from "react-native";

type IconName = ComponentProps<typeof Ionicons>["name"];

type EmptyStateProps = {
  icon: IconName;
  title: string;
  text?: string;
  /** The next step from here, e.g. "Find a service". */
  action?: { title: string; icon?: IconName; onPress: () => void };
};

// An empty (or failed) list: what belongs here and the one thing to do next.
export function EmptyState({ icon, title, text, action }: EmptyStateProps) {
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  const tint = useThemeColor({}, "tint");

  return (
    <View style={[styles.box, { backgroundColor: surface, borderColor: border }]}>
      <Ionicons name={icon} size={32} color={tint} />
      <ThemedText type="headline" style={styles.center}>{title}</ThemedText>
      {text ? <ThemedText type="callout" tone="muted" style={styles.center}>{text}</ThemedText> : null}
      {action ? <PrimaryButton title={action.title} variant="secondary" size="md" leftIcon={action.icon} onPress={action.onPress} style={styles.action} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: Spacing.sm, padding: Spacing.xl, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, marginBottom: Spacing.lg },
  center: { textAlign: "center" },
  action: { marginTop: Spacing.sm, alignSelf: "stretch" },
});
