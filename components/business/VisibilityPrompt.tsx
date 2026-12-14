import { ThemedText } from "@/components/ThemedText";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Radius, Spacing } from "@/constants/Theme";
import { useSearchVisibility } from "@/hooks/useSearchVisibility";
import { useThemeColor } from "@/hooks/useThemeColor";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

// Providers only appear in search once they have a business, at least one active
// service listing for an occupation on their profile, and the Provider plan. Shown on Home, My business and My services until done.
export function VisibilityPrompt({ hideWhenOnServices = false }: { hideWhenOnServices?: boolean }) {
  const router = useRouter();
  const { known, step: missing, canAddBusiness } = useSearchVisibility();
  const warningSurface = useThemeColor({}, "warningSurface");
  const warning = useThemeColor({}, "warning");

  if (!known || missing === null) return null;
  // On My services the "Add a service" button is right there; only the other steps matter.
  if (hideWhenOnServices && missing === "service") return null;
  if (missing === "business" && !canAddBusiness) return null;

  const step = {
    business: {
      title: "Set up your business to get found",
      text: "Step 1: add your business. Step 2: add a service. Customers only see providers with at least one service.",
      action: "Add your business",
      go: () => router.push("/(dashboard)/(menu)/business-edit", { withAnchor: true }),
    },
    service: {
      title: "Customers can't find you yet",
      text: "Add at least one service so your business appears in search. Without a service, no one can request an inspection from you.",
      action: "Add a service",
      go: () => router.push("/(dashboard)/(menu)/my-service-edit", { withAnchor: true }),
    },
    occupation: {
      title: "Your services are hidden from search",
      text: "Their occupation isn't on your profile any more. Add it back to your profile, or add a service for an occupation you still have.",
      action: "Open my profile",
      go: () => router.push("/(dashboard)/(menu)/profile", { withAnchor: true }),
    },
    plan: {
      title: "Subscribe to appear in search",
      text: "Your services are ready, but customers only see providers on the Provider plan. Subscribe to start getting inspection requests.",
      action: "See plans",
      go: () => router.push("/(dashboard)/(menu)/billing", { withAnchor: true }),
    },
  }[missing];

  return (
    <View style={[styles.box, { backgroundColor: warningSurface, borderColor: warning }]} accessibilityRole="alert">
      <View style={styles.heading}>
        <Ionicons name="eye-off-outline" size={22} color={warning} />
        <ThemedText type="headline" style={styles.title}>{step.title}</ThemedText>
      </View>
      <ThemedText type="callout">{step.text}</ThemedText>
      <PrimaryButton title={step.action} leftIcon={missing === "business" || missing === "service" ? "add-circle-outline" : "arrow-forward-outline"} onPress={step.go} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: Radius.lg, borderWidth: 1.5, padding: Spacing.lg, gap: Spacing.md, marginBottom: Spacing.xl },
  heading: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  title: { flex: 1 },
});
