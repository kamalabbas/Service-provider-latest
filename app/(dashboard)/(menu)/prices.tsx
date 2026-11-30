import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { Spacing } from "@/constants/Theme";
import { useBusinessAccess, useMyBusiness } from "@/hooks/useBusiness";
import { PriceInputModal } from "@/components/price/PriceInputModal";
import { YearlyPricesNote } from "@/components/price/YearlyPricesNote";
import { usePaymentAccount } from "@/hooks/usePayments";
import { useCurrentProviderPrices, useProviderPriceActions } from "@/hooks/useProviderPrices";
import type { ProviderCurrentPrice } from "@/interfaces/providerPrice.interface";
import { useToastStore } from "@/stores/toastStore";
import { canUseMyPrices } from "@/utility/access";
import { formatAud } from "@/utility/apiValues";
import { canWriteProviderPrices, currentUtcYear, isSetThisYear, nextPriceChangeDate } from "@/utility/providerPriceRules";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

// Guide 14: the provider's price list. Each item's price is set once per calendar year.
export default function PricesScreen() {
  const router = useRouter();
  const { user, userTypeCode } = useBusinessAccess();
  const business = useMyBusiness();
  const thisYear = currentUtcYear();
  const account = usePaymentAccount();

  if (!canUseMyPrices(user, userTypeCode)) {
    return <Screen hasHeader><Notice tone="warning" message="My prices is for tradespeople." /></Screen>;
  }

  const canWrite = canWriteProviderPrices(user, userTypeCode) && !!business.data;

  return (
    <Screen hasHeader title="My prices" subtitle={`What your business charges for price-guide items. You set each price once a year (${thisYear} now).`}>
      <View style={styles.actions}>
        {canWrite ? <PrimaryButton title="Add a price" leftIcon="add-circle-outline" onPress={() => router.push("/(dashboard)/(menu)/price-submit")} /> : null}
        <PrimaryButton title="Suggest a new item" variant="secondary" leftIcon="bulb-outline" onPress={() => router.push("/(dashboard)/(menu)/price-requests")} />
      </View>
      <YearlyPricesNote style={styles.view} />

      {/* Guide 23: prices (Guide defaults included) count in the public guide only with Provider Visibility. */}
      {account.data && !account.data.hasProviderVisibility ? (
        <Notice message="Your prices count toward the public price guide only while you're on the Provider plan. You can still set them now." style={styles.view} />
      ) : null}

      <CurrentPriceList canWrite={canWrite} />
    </Screen>
  );
}

/**
 * Guide 22: the business's price list: per item, the effective price (your latest custom price,
 * or Guide when you have none or withdrew it). Tap a custom price to manage it, or a Guide row
 * to set your own price within the current range.
 */
function CurrentPriceList({ canWrite }: { canWrite: boolean }) {
  const router = useRouter();
  const showToast = useToastStore((state) => state.showToast);
  const list = useCurrentProviderPrices();
  const actions = useProviderPriceActions();
  const [pricing, setPricing] = useState<ProviderCurrentPrice | null>(null);

  if (list.isLoading) return <Loader visible overlay={false} message="Loading your price list…" />;
  const rows = list.data ?? [];
  if (rows.length === 0) return <Notice message="No items to price yet. Items appear here when they match one of your active services." />;

  return (
    <>
      <ListSection footer="Without your own price, the Guide price counts as yours. Customers see one combined price per item. Once you set a price it can't be changed until next year, so check it before saving.">
        {rows.map((row) => {
          const custom = row.priceSource === "custom" && !row.withdrawnAtUtc;
          // Set (or withdrawn) this year: locked until 1 January. Otherwise this year's price can be set.
          const locked = isSetThisYear(row);
          return (
            <ListRow
              key={row.id}
              icon={custom ? "pricetag" : "pricetag-outline"}
              title={`${row.name} · ${formatAud(row.effectivePrice)}`}
              subtitle={[
                row.occupationName,
                `SKU ${row.code}`,
                custom ? (row.calendarYear ? `Your ${row.calendarYear} price` : "Your price") : "Guide price",
                locked ? `Next change from ${nextPriceChangeDate()}` : `Allowed ${formatAud(row.minProviderPrice)}–${formatAud(row.maxProviderPrice)}`,
              ].join(" · ")}
              onPress={locked
                ? () => router.push({ pathname: "/(dashboard)/(menu)/price", params: { id: String(row.submissionId) } })
                : canWrite ? () => setPricing(row) : undefined}
            />
          );
        })}
      </ListSection>
      {list.hasNextPage ? (
        <PrimaryButton title={list.isFetchingNextPage ? "Loading..." : "Show more"} variant="secondary" onPress={() => list.fetchNextPage()}
          loading={list.isFetchingNextPage} disabled={list.isFetchingNextPage} />
      ) : null}

      <PriceInputModal
        visible={pricing !== null}
        title={pricing ? pricing.name : ""}
        confirmLabel="Set my price"
        item={pricing}
        isLoading={actions.submit.isPending}
        onCancel={() => setPricing(null)}
        onConfirm={(price) => pricing && actions.submit.mutate({ itemId: pricing.id, price }, {
          onSuccess: () => { setPricing(null); showToast("Your price is saved.", "success"); },
        })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  view: { marginBottom: Spacing.lg },
  actions: { gap: Spacing.md, marginBottom: Spacing.lg },
});
