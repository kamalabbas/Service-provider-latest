import { FormInput } from "@/components/form/FormInput";
import { LocationPicker } from "@/components/form/LocationPicker";
import { SelectInput } from "@/components/form/SelectInput";
import { ThemedText } from "@/components/ThemedText";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { Spacing } from "@/constants/Theme";
import { useMyBusiness } from "@/hooks/useBusiness";
import { useReferenceChoices } from "@/hooks/useReferenceChoices";
import { useServiceSearch } from "@/hooks/useServices";
import { ServiceSearchFilters } from "@/interfaces/service.interface";
import { useAuthStore } from "@/stores/authStore";
import { canViewPriceCatalogue, canViewServices } from "@/utility/access";
import { Coordinates } from "@/utility/coordinates";
import { referenceOptions } from "@/utility/referenceOptions";
import { distanceText, ratingText } from "@/utility/serviceForm";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";

const ANY = "";

// Guide 07: nearby discovery. Searches from the device location when allowed;
// otherwise the member places the pin. Results are ordered by estimated distance; the search
// radius is an admin setting, so it isn't shown or sent (guide 22). Only subscribed providers appear.
export default function FindServicesScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const business = useMyBusiness();
  const occupations = useReferenceChoices("occupations");
  const [point, setPoint] = useState<Coordinates | null>(null);
  const [occupation, setOccupation] = useState(ANY);
  const [membershipId, setMembershipId] = useState("");
  const [filters, setFilters] = useState<ServiceSearchFilters | null>(null);
  // Once a search has run the form folds away, so the results are at the top.
  const [editing, setEditing] = useState(false);
  const search = useServiceSearch(filters);

  // Listings change elsewhere; refresh results when returning to this tab.
  useFocusEffect(useCallback(() => {
    if (filters) search.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]));

  if (!canViewServices(user)) {
    return <Screen title="Find services"><Notice tone="warning" message="You don't have permission to search services." /></Screen>;
  }

  const runSearch = (at: Coordinates | null = point) => {
    if (!at) return;
    setEditing(false);
    setFilters({
      latitude: at.latitude,
      longitude: at.longitude,
      occupationCode: occupation || undefined,
      membershipId: membershipId.trim() || undefined,
    });
  };

  const ownBusiness = business.data;
  const results = search.data ?? [];
  const showForm = filters === null || editing;
  const occupationName = filters?.occupationCode ? referenceOptions(occupations.data).find((option) => option.value === filters.occupationCode)?.label ?? filters.occupationCode : "Any occupation";

  return (
    <Screen title="Find services" subtitle="Search for providers near a location.">
      {showForm ? (
        <>
          <ListSection title="Location">
            <View style={styles.form}>
              <LocationPicker
                value={point}
                locateOnMount
                onChange={(next) => {
                  setPoint(next);
                  // The first location searches straight away, unless filters are being filled in.
                  if (!filters && !occupation && !membershipId.trim()) runSearch(next);
                }}
              />
              {ownBusiness ? (
                <PrimaryButton
                  title="Use my business location"
                  variant="ghost"
                  size="md"
                  leftIcon="business-outline"
                  onPress={() => setPoint({ latitude: ownBusiness.latitude, longitude: ownBusiness.longitude })}
                  style={styles.spaced}
                />
              ) : null}
            </View>
          </ListSection>

          <ListSection title="Filters (optional)">
            <View style={styles.form}>
              <SelectInput
                label="Occupation"
                value={occupation}
                onChange={setOccupation}
                options={[{ label: "Any occupation", value: ANY }, ...referenceOptions(occupations.data)]}
                loading={occupations.isLoading}
              />
              <FormInput label="Membership ID" value={membershipId} onChangeText={setMembershipId} autoCapitalize="characters" placeholder="e.g. T100000" />
            </View>
          </ListSection>

          <PrimaryButton title="Search" leftIcon="search-outline" onPress={() => runSearch()} disabled={!point} loading={search.isFetching && !search.isFetchingNextPage} style={styles.spaced} />
        </>
      ) : (
        <ListSection>
          <ListRow icon="options-outline" title="Change search" subtitle={[occupationName, filters.membershipId ? `Membership ID ${filters.membershipId}` : null, "Near your chosen location"].filter(Boolean).join(" · ")}
            onPress={() => setEditing(true)} />
        </ListSection>
      )}

      {showForm ? null : search.isLoading ? (
        <Loader visible overlay={false} message="Searching…" />
      ) : search.isError && !search.data ? (
        <EmptyState icon="cloud-offline-outline" title="The search didn't work" action={{ title: "Try again", icon: "refresh-outline", onPress: () => void search.refetch() }} />
      ) : results.length === 0 ? (
        <EmptyState icon="search-outline" title="No services found nearby" text="Try another location or occupation."
          action={{ title: "Change search", icon: "options-outline", onPress: () => setEditing(true) }} />
      ) : (
        <>
          <ListSection title="Results" footer="Distances are estimated in a straight line, not by road.">
            {results.map((service) => (
              <ListRow
                key={service.id}
                icon="construct-outline"
                title={service.title}
                subtitle={[service.businessName, service.occupationName, distanceText(service.distanceKm), ratingText(service.providerAverageRating, service.providerRatingCount)]
                  .filter(Boolean).join(" · ")}
                onPress={() => router.push({ pathname: "/(dashboard)/(find)/[id]", params: { id: String(service.id) } })}
              />
            ))}
          </ListSection>
          {search.hasNextPage ? (
            <PrimaryButton
              title={search.isFetchingNextPage ? "Loading..." : "Show more"}
              variant="secondary"
              onPress={() => search.fetchNextPage()}
              loading={search.isFetchingNextPage}
              disabled={search.isFetchingNextPage}
            />
          ) : (
            <ThemedText type="footnote" tone="muted" style={styles.end}>End of results.</ThemedText>
          )}
        </>
      )}

      {canViewPriceCatalogue(user) ? (
        <View style={styles.guide}>
          <ListSection>
            <ListRow icon="pricetag-outline" title="Price guide" subtitle="Check typical prices for common jobs" onPress={() => router.push("/(dashboard)/(find)/price-guide")} />
          </ListSection>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { padding: Spacing.lg, paddingBottom: 0 },
  spaced: { marginBottom: Spacing.lg },
  end: { textAlign: "center" },
  guide: { marginTop: Spacing.lg },
});
