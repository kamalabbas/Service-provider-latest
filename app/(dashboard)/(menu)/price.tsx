import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { Spacing } from "@/constants/Theme";
import { useBusinessAccess } from "@/hooks/useBusiness";
import { useMyProviderPrices, useProviderPrice, useProviderPriceActions } from "@/hooks/useProviderPrices";
import { useToastStore } from "@/stores/toastStore";
import { formatAud, formatLocalTimestamp } from "@/utility/apiValues";
import { currentUtcYear, nextPriceChangeDate, providerPriceActions } from "@/utility/providerPriceRules";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { SkuRow } from "@/components/price/SkuRow";
import { StyleSheet, View } from "react-native";

// Guide 14: one yearly price. It's set once a year; only a retired item's price can be withdrawn.
export default function PriceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const priceId = Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null;
  const showToast = useToastStore((state) => state.showToast);
  const { user, userTypeCode } = useBusinessAccess();
  const { data: row, isLoading } = useProviderPrice(priceId);
  // Other years of the same item tell whether an older row is still the latest.
  const siblings = useMyProviderPrices(row ? { itemId: row.itemId, businessId: row.businessId } : {});
  const actions = useProviderPriceActions();
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  if (isLoading) return <Screen hasHeader><Loader visible overlay={false} message="Loading the price…" /></Screen>;
  if (!row) return <Screen hasHeader><Notice tone="warning" message="This price is unavailable." /></Screen>;

  const allowed = providerPriceActions(row, siblings.data ?? [row], user, userTypeCode);
  const current = row.calendarYear === currentUtcYear();

  return (
    <Screen hasHeader title={row.itemName} subtitle={`${row.calendarYear} · ${row.businessName}`}>
      {row.withdrawnAtUtc ? (
        <Notice message={`Withdrawn ${formatLocalTimestamp(row.withdrawnAtUtc)}. It no longer counts towards the average. You can set a new price from ${nextPriceChangeDate()}.`} style={styles.notice} />
      ) : current ? (
        <Notice message={`Your ${row.calendarYear} price is set. Prices can be set once a year, so you can change it from ${nextPriceChangeDate()}.`} style={styles.notice} />
      ) : (
        <Notice message="Prices from earlier years can't be changed. This one still counts towards the average while it's your latest." style={styles.notice} />
      )}
      {row.businessArchivedAtUtc ? <Notice tone="warning" message="This business was deleted. This price is history only." style={styles.notice} /> : null}

      <ListSection title="Price">
        <ListRow icon="pricetag-outline" title={formatAud(row.price)} subtitle={`Your ${row.calendarYear} price`} />
        <SkuRow code={row.itemCode} />
        {row.itemStatus === "retired" ? <ListRow icon="alert-circle-outline" title="Item retired" subtitle="It can only be withdrawn." /> : null}
        <ListRow icon="time-outline" title="Updated" subtitle={formatLocalTimestamp(row.updatedAtUtc)} />
      </ListSection>

      <View style={styles.actions}>
        {allowed.withdraw ? <PrimaryButton title="Withdraw price" variant="danger" leftIcon="remove-circle-outline" onPress={() => setConfirmWithdraw(true)} /> : null}
      </View>

      <ConfirmModal
        visible={confirmWithdraw}
        icon="remove-circle-outline"
        tone="danger"
        title="Withdraw this price?"
        message="It stays in your history but stops counting towards the average. An older year won't count in its place."
        confirmLabel="Withdraw"
        isLoading={actions.withdraw.isPending}
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={() => actions.withdraw.mutate(row.id, {
          onSuccess: () => showToast("Price withdrawn.", "success"),
          onSettled: () => setConfirmWithdraw(false),
        })}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: Spacing.lg },
  actions: { gap: Spacing.md, marginBottom: Spacing.lg },
});
