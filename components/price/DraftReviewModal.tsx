import { ThemedText } from "@/components/ThemedText";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import type { ProviderPriceDraft } from "@/interfaces/providerPrice.interface";
import { formatAud } from "@/utility/apiValues";
import { nextPriceChangeDate } from "@/utility/providerPriceRules";
import { StyleSheet, View } from "react-native";

type DraftReviewModalProps = {
  draft: ProviderPriceDraft | null;
  isLoading: boolean;
  onConfirm: (draft: ProviderPriceDraft) => void;
  onEdit: (draft: ProviderPriceDraft) => void;
  onCancel: () => void;
};

/**
 * Guide 28: review a saved draft, then confirm exactly that amount or go back and edit it.
 * Confirming locks the price for the rest of the UTC year.
 */
export function DraftReviewModal({ draft, isLoading, onConfirm, onEdit, onCancel }: DraftReviewModalProps) {
  const tileBackground = useThemeColor({}, "muted");
  const tint = useThemeColor({}, "tint");

  return (
    <ConfirmModal
      visible={draft !== null}
      icon="checkmark-circle-outline"
      title={draft ? draft.itemName : ""}
      message={`Confirm this as your ${draft?.calendarYear ?? ""} price? Once confirmed, it goes live and can't be changed until ${nextPriceChangeDate()}.`}
      confirmLabel="Confirm price"
      cancelLabel="Not yet"
      isLoading={isLoading}
      onConfirm={() => draft && onConfirm(draft)}
      onCancel={onCancel}
      customContent={draft ? (
        <View style={styles.content}>
          <View style={[styles.tile, { backgroundColor: tileBackground }]}>
            <ThemedText type="footnote" tone="muted">Draft price</ThemedText>
            <ThemedText type="headline" style={{ color: tint }}>{formatAud(draft.price)}</ThemedText>
            {draft.sku ? <ThemedText type="caption" tone="muted">{`SKU ${draft.sku}`}</ThemedText> : null}
          </View>
          <PrimaryButton title="Edit draft" variant="secondary" size="md" leftIcon="create-outline" disabled={isLoading} onPress={() => onEdit(draft)} />
        </View>
      ) : null}
    />
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.md },
  tile: { borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.xxs },
});
