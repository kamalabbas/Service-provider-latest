import { FormInput } from "@/components/form/FormInput";
import { ThemedText } from "@/components/ThemedText";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import type { PriceRange } from "@/interfaces/providerPrice.interface";
import { audToCents, centsToAud, formatAud } from "@/utility/apiValues";
import { priceRangeError, nextPriceChangeDate } from "@/utility/providerPriceRules";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

type PriceInputModalProps = {
  visible: boolean;
  title: string;
  confirmLabel: string;
  /** The item's current range; null when it can't be loaded (the server still checks). */
  item: PriceRange | null;
  initialPrice?: number | null;
  /** Defaults to the draft explanation: saving doesn't change the live price. */
  message?: string;
  isLoading: boolean;
  onConfirm: (price: number) => void;
  onCancel: () => void;
};

// Guide 14: enter an AUD price, checked against the item's current range before sending.
export function PriceInputModal({ visible, title, confirmLabel, item, initialPrice, message, isLoading, onConfirm, onCancel }: PriceInputModalProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const tileBackground = useThemeColor({}, "muted");
  const tint = useThemeColor({}, "tint");

  // Reset when the dialog opens: adjust state during render rather than in an effect.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setValue(initialPrice == null ? "" : initialPrice.toFixed(2));
      setError(undefined);
    }
  }

  const confirm = () => {
    const problem = item ? priceRangeError(value, item) : null;
    if (problem) return setError(problem);
    try {
      onConfirm(centsToAud(audToCents(value.trim())));
    } catch {
      setError("Enter a positive amount with at most 2 decimal places.");
    }
  };

  const tile = (label: string, amount: number) => (
    <View style={[styles.tile, { backgroundColor: tileBackground }]}>
      <ThemedText type="footnote" tone="muted">{label}</ThemedText>
      <ThemedText type="headline" style={{ color: tint }}>{formatAud(amount)}</ThemedText>
    </View>
  );

  return (
    <ConfirmModal
      visible={visible}
      icon="pricetag-outline"
      title={title}
      message={message ?? `A draft is private and doesn't change your price. You can edit it as often as you like, then confirm it. Once confirmed, it's fixed until ${nextPriceChangeDate()}.`}
      confirmLabel={confirmLabel}
      isLoading={isLoading}
      onConfirm={confirm}
      onCancel={onCancel}
      customContent={
        <View style={styles.content}>
          {item ? (
            <>
              <View style={styles.tiles}>
                {tile("Minimum", item.minProviderPrice)}
                {tile("Maximum", item.maxProviderPrice)}
              </View>
              {item.guidePrice != null ? (
                <ThemedText type="caption" tone="muted">{`Guide price ${formatAud(item.guidePrice)}. Your price must be within the range above.`}</ThemedText>
              ) : null}
            </>
          ) : (
            <ThemedText type="caption" tone="muted">Enter your price in AUD.</ThemedText>
          )}
          <FormInput label="Your price (AUD)" value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="0.00" leftIcon="cash-outline" error={error} />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.md },
  tiles: { flexDirection: "row", gap: Spacing.sm },
  tile: { flex: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.xxs },
});
