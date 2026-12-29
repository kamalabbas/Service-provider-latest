import { SelectInput } from "@/components/form/SelectInput";
import { ThemedText } from "@/components/ThemedText";
import { InspectionCard } from "@/components/inspection/InspectionCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spacing } from "@/constants/Theme";
import { useMyInspections } from "@/hooks/useInspections";
import { useMyMember } from "@/hooks/useMembership";
import { InspectionSide, InspectionStatus } from "@/interfaces/inspection.interface";
import { useAuthStore } from "@/stores/authStore";
import { canViewInspections, canViewOwnServices, canViewServices } from "@/utility/access";
import { STATUS_LABELS } from "@/utility/inspectionRules";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { useThemeColor } from "@/hooks/useThemeColor";

const SIDES = [
  { label: "All", value: "all" },
  { label: "I requested", value: "requester" },
  { label: "For my business", value: "provider" },
] as const;

const ANY = "";
const STATUS_OPTIONS = [{ label: "Any status", value: ANY }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ label: value === "pending" ? "Waiting for an answer" : label, value }))];

// Guide 08: requester and provider inspections, with filters and hidden copies.
export default function InspectionsScreen() {
  const user = useAuthStore((state) => state.user);
  const router = useRouter();
  const { data: member } = useMyMember();
  const tint = useThemeColor({}, "tint");
  const border = useThemeColor({}, "borderColor");
  const [side, setSide] = useState<InspectionSide>("all");
  const [status, setStatus] = useState(ANY);
  const [includeHidden, setIncludeHidden] = useState(false);
  const inspections = useMyInspections({ side, status: (status || undefined) as InspectionStatus | undefined, includeHidden });

  // Other parties act on these; refresh when returning to the tab.
  useFocusEffect(useCallback(() => {
    inspections.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []));

  if (!canViewInspections(user)) {
    return <Screen title="Inspections"><Notice tone="warning" message="You don't have permission to view inspections." /></Screen>;
  }

  const list = inspections.data ?? [];
  const filtered = side !== "all" || status !== ANY;
  const isProvider = canViewOwnServices(user, member?.userTypeCode);

  return (
    <Screen title="Inspections" subtitle={isProvider ? "Requests you've made and requests for your business." : "Visits you've asked a provider for."}>
      {/* Only tradespeople receive requests, so the split means nothing to anyone else. */}
      {isProvider ? <SegmentedControl options={SIDES} value={side} onChange={setSide} style={styles.spaced} /> : null}
      <SelectInput label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
      <View style={styles.switchRow}>
        <ThemedText style={styles.switchLabel}>Show hidden</ThemedText>
        <Switch value={includeHidden} onValueChange={setIncludeHidden} trackColor={{ true: tint, false: border }} accessibilityLabel="Show hidden inspections" />
      </View>

      {inspections.isLoading ? (
        <Loader visible overlay={false} message="Loading inspections…" />
      ) : inspections.isError && !inspections.data ? (
        <EmptyState icon="cloud-offline-outline" title="We couldn't load your inspections" action={{ title: "Try again", icon: "refresh-outline", onPress: () => void inspections.refetch() }} />
      ) : list.length === 0 ? (
        filtered ? (
          <EmptyState icon="filter-outline" title="No inspections match" action={{ title: "Clear filters", icon: "close-outline", onPress: () => { setSide("all"); setStatus(ANY); } }} />
        ) : (
          <EmptyState icon="clipboard-outline" title="No inspections yet" text="Find a service near you and ask the provider to visit."
            action={canViewServices(user) ? { title: "Find a service", icon: "search-outline", onPress: () => router.navigate("/(dashboard)/(find)") } : undefined} />
        )
      ) : (
        <>
          {list.map((inspection) => <InspectionCard key={inspection.id} inspection={inspection} userId={user?.id} />)}
          {inspections.hasNextPage ? (
            <PrimaryButton
              title={inspections.isFetchingNextPage ? "Loading..." : "Show more"}
              variant="secondary"
              onPress={() => inspections.fetchNextPage()}
              loading={inspections.isFetchingNextPage}
              disabled={inspections.isFetchingNextPage}
            />
          ) : (
            <ThemedText type="footnote" tone="muted" style={styles.end}>End of list.</ThemedText>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spaced: { marginBottom: Spacing.lg },
  switchRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md, marginBottom: Spacing.lg },
  switchLabel: { flex: 1 },
  end: { textAlign: "center" },
});
