import { ConsentCheck } from "@/components/payments/ConsentCheck";
import { PaymentStatusPanel } from "@/components/payments/PaymentStatusPanel";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Spacing } from "@/constants/Theme";
import { usePaymentFlow, useSavedCardActions, useSavedCards } from "@/hooks/usePayments";
import { useRefreshOnReturn } from "@/hooks/useRefreshOnReturn";
import type { SavedCard } from "@/interfaces/payment.interface";
import { listPendingOperations, type PendingOperation } from "@/services/paymentFlow";
import { setupSavedCard } from "@/services/paymentService";
import { useAuthStore } from "@/stores/authStore";
import { useToastStore } from "@/stores/toastStore";
import { canDeletePayments, canManagePayments, canViewPayments } from "@/utility/access";
import { UUID_PATTERN } from "@/utility/uuid";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";

// Guides 21/27: the bank cards saved with Stripe, for ID cards and inspection booking fees. Plans
// are paid in the phone's store, and membership ID cards have their own page.
export default function PaymentCardsScreen() {
  const params = useLocalSearchParams<{ operationId?: string }>();
  const user = useAuthStore((state) => state.user);
  const showToast = useToastStore((state) => state.showToast);
  const cards = useSavedCards();
  const cardActions = useSavedCardActions();
  const [consent, setConsent] = useState(false);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<SavedCard | null>(null);
  const [pending, setPending] = useState<PendingOperation[]>([]);

  // Guide 27: the server checks the exact card; a copy keeps the original and reports CARD_ALREADY_SAVED.
  const flow = usePaymentFlow({ kind: "card-setup", label: "Add a card", onSettled: (op) => {
    if (op.status !== "succeeded") return;
    if (op.resultCode === "CARD_ALREADY_SAVED") showToast("This card is already saved.", "info");
    else showToast("Card saved.", "success");
  } });

  const { resume } = flow;
  useEffect(() => {
    if (params.operationId && UUID_PATTERN.test(params.operationId)) resume(params.operationId);
  }, [params.operationId, resume]);

  useRefreshOnReturn(() => {
    if (canViewPayments(user)) void cards.refetch();
    if (user?.id) void listPendingOperations(user.id).then((items) => setPending(items.filter((item) => item.kind === "card-setup")));
  });

  if (!canViewPayments(user)) {
    return <Screen hasHeader><Notice tone="warning" message="You don't have permission to view payment cards." /></Screen>;
  }

  const list = cards.data ?? [];
  const canManage = canManagePayments(user);
  // A saved card shows in the list (with a toast), so no "payment confirmed" panel is needed.
  const active = (!!flow.operationId || flow.submitting) && flow.operation?.status !== "succeeded";
  const unfinished = pending.filter((item) => item.operationId !== flow.operationId);
  const busy = flow.submitting || flow.polling;
  const openAdd = () => { setConsent(false); setAdding(true); };

  return (
    <Screen hasHeader subtitle="Bank cards for paying for ID cards and inspection bookings. Yearly plans don't use them.">
      {active ? (
        <PaymentStatusPanel
          operation={flow.operation}
          loading={flow.submitting}
          returned={flow.returned}
          onReopen={flow.reopen}
          onDone={() => { flow.reset(); setPending([]); void cards.refetch(); }}
          onRefresh={() => void cards.refetch()}
        />
      ) : null}
      {flow.error ? <Notice tone="warning" message={flow.error} style={styles.spaced} /> : null}

      {unfinished.length && !active ? (
        <ListSection title="Not finished">
          {unfinished.map((item) => (
            <ListRow key={item.operationId} icon="hourglass-outline" title={item.label} subtitle="Tap to continue" onPress={() => resume(item.operationId)} />
          ))}
        </ListSection>
      ) : null}

      {cards.isLoading ? (
        <Loader visible overlay={false} message="Loading your cards…" />
      ) : cards.isError && !cards.data ? (
        <EmptyState icon="cloud-offline-outline" title="We couldn't load your cards" action={{ title: "Try again", icon: "refresh-outline", onPress: () => void cards.refetch() }} />
      ) : list.length === 0 ? (
        <EmptyState icon="card-outline" title="No saved cards" text="Saving one is optional. You can also enter a card when you pay." />
      ) : (
        <ListSection footer={canManage ? "Tap a card to change or remove it." : undefined}>
          {list.map((card) => (
            <ListRow
              key={card.id}
              icon="card-outline"
              title={`${card.brand.toUpperCase()} •••• ${card.last4}`}
              subtitle={`Expires ${String(card.expMonth).padStart(2, "0")}/${card.expYear}`}
              trailing={card.isDefault ? <StatusBadge label="Default" tone="success" /> : undefined}
              onPress={() => setChosen(card)}
            />
          ))}
        </ListSection>
      )}
      {canManage ? (
        <PrimaryButton title="Add a card" leftIcon="add-circle-outline" onPress={openAdd} disabled={busy} style={styles.spaced} />
      ) : null}
      <Notice message="Stripe keeps your card details. We only see the brand, last 4 digits and expiry date." />

      <ConfirmModal
        visible={adding}
        icon="card-outline"
        title="Add a card"
        message="You'll enter the card on Stripe's secure page. Nothing is charged now; it becomes your default card. If it's a card you've already saved, we keep the one you have."
        confirmLabel="Continue"
        confirmDisabled={!consent}
        onConfirm={() => {
          void flow.start("setup", (requestId) => setupSavedCard({ requestId, consentAccepted: true }));
          setAdding(false);
        }}
        onCancel={() => setAdding(false)}
        customContent={<ConsentCheck checked={consent} onChange={setConsent} label="I agree to save this card for future payments." />}
      />

      <ConfirmModal
        visible={chosen !== null}
        icon="card-outline"
        title={chosen ? `${chosen.brand.toUpperCase()} •••• ${chosen.last4}` : ""}
        message={chosen?.isDefault ? "This is your default card. You can remove it." : "Make this your default card, or remove it."}
        confirmLabel="Remove card"
        tone="danger"
        confirmDisabled={!canDeletePayments(user)}
        isLoading={cardActions.remove.isPending}
        onConfirm={() => chosen && canDeletePayments(user) && cardActions.remove.mutate(chosen.id, {
          onSuccess: () => { showToast("Card removed.", "success"); setChosen(null); },
          onError: () => setChosen(null),
        })}
        onCancel={() => setChosen(null)}
        customContent={chosen && !chosen.isDefault && canManage ? (
          <PrimaryButton title="Make default" variant="secondary" leftIcon="star-outline" loading={cardActions.setDefault.isPending}
            onPress={() => cardActions.setDefault.mutate(chosen.id, { onSuccess: () => { showToast("Default card updated.", "success"); setChosen(null); } })} />
        ) : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  spaced: { marginBottom: Spacing.lg },
});
