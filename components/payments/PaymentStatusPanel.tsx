import { ThemedText } from "@/components/ThemedText";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import type { PaymentOperation } from "@/interfaces/payment.interface";
import { cancelPaymentOperation } from "@/services/paymentService";
import { useAuthStore } from "@/stores/authStore";
import { useToastStore } from "@/stores/toastStore";
import { canDeletePayments } from "@/utility/access";
import { isOperationSettled, operationView, type OperationSource } from "@/utility/paymentRules";
import { createUuid } from "@/utility/uuid";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

type PaymentStatusPanelProps = {
  operation: PaymentOperation | null;
  /** Still waiting for the first answer. */
  loading?: boolean;
  onReopen: () => void;
  onDone: () => void;
  /** Re-reads the operation after a cancellation. */
  onRefresh: () => void;
  /** Extra action for a settled success, e.g. "View inspection". */
  successAction?: { title: string; onPress: () => void };
  /** How the customer came back from Stripe (usePaymentFlow's `returned`). */
  returned?: "success" | "cancel" | "closed" | null;
  /** Store purchases and retired Stripe plan payments never open Stripe's page. */
  source?: OperationSource;
};

/** While back from Stripe and the server hasn't confirmed yet. */
const WAITING_TEXT = {
  success: { title: "Confirming your payment", text: "Stripe sent you back. We're confirming the payment now; this usually takes a few seconds. Please keep this screen open." },
  closed: { title: "Checking your payment", text: "If you finished paying, it's confirmed here in a few seconds. If you didn't, open the payment page again." },
  cancel: { title: "Payment not finished", text: "You left Stripe's page before paying. Open it again to finish, or cancel the payment." },
} as const;

// Guide 21: where a payment stands, from the server's verified state. Leaving Stripe's page is
// never treated as payment; this keeps checking until the operation settles.
export function PaymentStatusPanel({ operation, loading, onReopen, onDone, onRefresh, successAction, returned, source = "stripe" }: PaymentStatusPanelProps) {
  const user = useAuthStore((state) => state.user);
  const showToast = useToastStore((state) => state.showToast);
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  const tint = useThemeColor({}, "tint");
  const [cancelling, setCancelling] = useState(false);

  if (!operation) {
    return loading ? (
      <View style={[styles.box, { backgroundColor: surface, borderColor: border }]}>
        <ActivityIndicator color={tint} />
        <ThemedText type="callout" tone="muted">Starting your payment…</ThemedText>
      </View>
    ) : null;
  }

  const settled = isOperationSettled(operation);
  const waiting = !settled && returned ? WAITING_TEXT[returned] : null;
  const view = waiting ? { ...operationView(operation, source), ...waiting } : operationView(operation, source);
  // Back from Stripe with its success link: a clear loading state until the server confirms.
  const confirming = !settled && returned === "success";
  // A store purchase is already paid while it's being checked, so there is nothing to cancel here.
  const canCancel = !settled && !confirming && source !== "store" && canDeletePayments(user);

  // Cancels an unpaid Checkout with its own request ID, then re-reads the original operation.
  const cancel = async () => {
    setCancelling(true);
    try {
      await cancelPaymentOperation(operation.id, { requestId: createUuid(), consentAccepted: false });
      showToast("Payment cancelled. You weren't charged.", "success");
    } catch {
      // The interceptor explains failures; a completed payment can't be cancelled here.
    } finally {
      setCancelling(false);
      onRefresh();
    }
  };

  return (
    <View style={[styles.box, { backgroundColor: surface, borderColor: border }]} accessibilityLiveRegion="polite">
      {confirming || (!settled && returned === "closed") ? (
        <View style={styles.waiting}>
          <ActivityIndicator size="large" color={tint} />
          <ThemedText type="title" style={styles.center}>{view.title}</ThemedText>
        </View>
      ) : (
        <View style={styles.heading}>
          {settled || returned === "cancel" ? null : <ActivityIndicator color={tint} />}
          <StatusBadge label={view.title} tone={view.tone} />
        </View>
      )}
      <ThemedText type="callout" style={confirming ? styles.center : undefined}>{view.text}</ThemedText>
      <ThemedText type="footnote" tone="muted" selectable>{`Reference ${operation.id}`}</ThemedText>

      {operation.status === "requires_action" && operation.checkoutUrl && !confirming && source === "stripe" ? (
        <PrimaryButton title="Open the secure payment page" leftIcon="lock-closed-outline" onPress={onReopen} />
      ) : null}
      {settled && operation.status === "succeeded" && successAction ? (
        <PrimaryButton title={successAction.title} leftIcon="arrow-forward-outline" onPress={successAction.onPress} />
      ) : null}
      {canCancel ? (
        <PrimaryButton title="Cancel payment" variant="secondary" leftIcon="close-circle-outline" onPress={cancel} loading={cancelling} disabled={cancelling} />
      ) : null}
      {settled ? <PrimaryButton title="Done" variant="ghost" onPress={onDone} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.lg, gap: Spacing.md, marginBottom: Spacing.xl },
  heading: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  waiting: { alignItems: "center", gap: Spacing.md, paddingVertical: Spacing.lg },
  center: { textAlign: "center" },
});
