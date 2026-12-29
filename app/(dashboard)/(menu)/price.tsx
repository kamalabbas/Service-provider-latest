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

// Guide 14/28: one confirmed yearly price. It's locked; the latest can be withdrawn, and this year's
// withdrawn price can be restored at its original amount.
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
  const [confirmRestore, setConfirmRestore] = useState(false);

  if (isLoading) return <Screen hasHeader><Loader visible overlay={false} message="Loading the price…" /></Screen>;
  if (!row) return <Screen hasHeader><Notice tone="warning" message="This price is unavailable." /></Screen>;

  const allowed = providerPriceActions(row, siblings.data ?? [row], user, userTypeCode);
  const current = row.calendarYear === currentUtcYear();

  return (
    <Screen hasHeader title={row.itemName} subtitle={`${row.calendarYear} · ${row.businessName}`}>
      {row.withdrawnAtUtc ? (
        <Notice message={`Withdrawn ${formatLocalTimestamp(row.withdrawnAtUtc)}. The Guide price is used instead and this no longer counts towards the average. ${current ? `This year's price slot is still used, so you can only restore it at ${formatAud(row.price)}. A different price can be set from ${nextPriceChangeDate()}.` : `You can set a new price from ${nextPriceChangeDate()}.`}`} style={styles.notice} />
      ) : current ? (
        <Notice message={`Your ${row.calendarYear} price is confirmed. A confirmed price can't be changed, so you can set a new one from ${nextPriceChangeDate()}.`} style={styles.notice} />
      ) : (
        <Notice message="Prices from earlier years can't be changed. While it's your latest, it stays your price until you confirm a new one." style={styles.notice} />
      )}
      {row.businessArchivedAtUtc ? <Notice tone="warning" message="This business was deleted. This price is history only." style={styles.notice} /> : null}

      <ListSection title="Price">
        <ListRow icon="pricetag-outline" title={formatAud(row.price)} subtitle={`Your ${row.calendarYear} price`} />
        <SkuRow code={row.itemCode} />
        {row.itemStatus === "retired" ? <ListRow icon="alert-circle-outline" title="Item retired" subtitle="This price can be withdrawn but not restored." /> : null}
        <ListRow icon="time-outline" title="Updated" subtitle={formatLocalTimestamp(row.updatedAtUtc)} />
      </ListSection>

      <View style={styles.actions}>
        {allowed.restore ? <PrimaryButton title={`Restore at ${formatAud(row.price)}`} leftIcon="refresh-outline" onPress={() => setConfirmRestore(true)} /> : null}
        {allowed.withdraw ? <PrimaryButton title="Withdraw price" variant="dangerSoft" leftIcon="remove-circle-outline" onPress={() => setConfirmWithdraw(true)} /> : null}
      </View>

      <ConfirmModal
        visible={confirmWithdraw}
        icon="remove-circle-outline"
        tone="danger"
        title="Withdraw this price?"
        message={`The Guide price is used instead, and this stops counting towards the average. ${current ? `This year's price slot stays used: you can restore it at the same amount, but not set a different price until ${nextPriceChangeDate()}.` : "An older year won't count in its place."}`}
        confirmLabel="Withdraw"
        isLoading={actions.withdraw.isPending}
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={() => actions.withdraw.mutate(row.id, {
          onSuccess: () => showToast("Price withdrawn.", "success"),
          onSettled: () => setConfirmWithdraw(false),
        })}
      />
      <ConfirmModal
        visible={confirmRestore}
        icon="refresh-outline"
        title="Restore this price?"
        message={`It becomes your price again at ${formatAud(row.price)}, the amount you confirmed. It stays fixed until ${nextPriceChangeDate()}.`}
        confirmLabel="Restore"
        isLoading={actions.restore.isPending}
        onCancel={() => setConfirmRestore(false)}
        onConfirm={() => actions.restore.mutate({ id: row.id, price: row.price }, {
          onSuccess: () => showToast("Price restored.", "success"),
          onSettled: () => setConfirmRestore(false),
        })}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: Spacing.lg },
  actions: { gap: Spacing.md, marginBottom: Spacing.lg },
});
