import { ConsentCheck } from "@/components/payments/ConsentCheck";
import { PaymentStatusPanel } from "@/components/payments/PaymentStatusPanel";
import { ThemedText } from "@/components/ThemedText";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Radius, Spacing } from "@/constants/Theme";
import { useBusinessAccess } from "@/hooks/useBusiness";
import { usePaymentAccount, usePaymentFlow, usePaymentPlans, useSavedCardActions, useSavedCards, useStorePrices, useStorePurchaseRecovery } from "@/hooks/usePayments";
import { useSearchVisibility } from "@/hooks/useSearchVisibility";
import { useThemeColor } from "@/hooks/useThemeColor";
import type { PaymentOperation, PaymentPlan, PlanCode, SavedCard } from "@/interfaces/payment.interface";
import { listPendingOperations, type PendingOperation } from "@/services/paymentFlow";
import { cancelSubscriptionRenewal, setupSavedCard, startSubscriptionCheckout } from "@/services/paymentService";
import { buyStoreSubscription, finishStorePurchase, openStoreSubscriptions, sendStorePurchase, STORE_PURCHASE_KIND, StorePurchaseError } from "@/services/storePurchases";
import { useAuthStore } from "@/stores/authStore";
import { useToastStore } from "@/stores/toastStore";
import { canDeletePayments, canManagePayments, canViewPayments } from "@/utility/access";
import {
  CHANNEL_NAMES, formatMinor, planAction, planPrice, planProductId, planSaleChannel, plansForMember, renewalReminder, storePlansMissing,
  STORE_RETRY_MESSAGE, storePurchaseErrorMessage, SUBSCRIPTION_STATUS_LABELS, subscriptionSummary, type PlanAction,
} from "@/utility/paymentRules";
import { UUID_PATTERN } from "@/utility/uuid";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { Purchase } from "expo-iap";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

const ACTION_TITLES: Record<PlanAction, string> = {
  subscribe: "Subscribe",
  replace: "Switch to this plan",
  current: "Your plan",
  unavailable: "Not available",
};

/** Guide 21: the price and renewal terms shown before consent. */
const actionNote = (action: PlanAction, store: string) => {
  const cancel = store === "stripe" ? "in Billing" : `in ${CHANNEL_NAMES[store] ?? "the store"}`;
  if (action === "replace") return `This starts a new paid year on this plan straight away. Your current plan stops and the time left on it is lost. It renews every year until you cancel ${cancel}.`;
  return `Billed once a year. It renews automatically every year until you cancel ${cancel}; cancelling keeps your benefits until the paid year ends.`;
};

/** On the Provider plan, but something else still keeps the trader out of search. */
const NOT_VISIBLE_YET = {
  business: "Your plan is active, but customers can't find you yet. Add your business and a service.",
  service: "Your plan is active, but customers can't find you yet. Add a service.",
  occupation: "Your plan is active, but your services are hidden because their occupation isn't on your profile.",
} as const;

const BUYABLE: readonly PlanAction[] = ["subscribe", "replace"];

// Guide 21: yearly plans that renew automatically, saved cards, free credits and history. On the
// phones plans are bought only through Apple or Google (expo-iap): the backend opens the purchase,
// verifies the store's proof and the app finishes it after. Cards and inspections use Stripe,
// whose return link (/billing?operationId=…) resumes here; the app shows the verified outcome.
export default function BillingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ operationId?: string }>();
  const user = useAuthStore((state) => state.user);
  const { userTypeCode, member } = useBusinessAccess();
  const showToast = useToastStore((state) => state.showToast);
  const account = usePaymentAccount();
  const plans = usePaymentPlans();
  const visibility = useSearchVisibility();
  const cards = useSavedCards();
  const cardActions = useSavedCardActions();
  const [choice, setChoice] = useState<{ plan: PaymentPlan; action: PlanAction } | null>(null);
  const [consent, setConsent] = useState(false);
  const [addingCard, setAddingCard] = useState(false);
  const [removing, setRemoving] = useState<SavedCard | null>(null);
  const [pending, setPending] = useState<PendingOperation[]>([]);
  const [storeBuying, setStoreBuying] = useState(false);
  const [storeNote, setStoreNote] = useState<string | null>(null);
  const [stoppingRenewal, setStoppingRenewal] = useState(false);
  const storePurchase = useRef<Purchase | null>(null);
  const muted = useThemeColor({}, "muted");
  const tint = useThemeColor({}, "tint");

  const refresh = () => { account.refetch(); plans.refetch(); cards.refetch(); };
  const channel = planSaleChannel(Platform.OS);
  const storeName = CHANNEL_NAMES[channel] ?? channel;
  const inStore = channel !== "stripe";
  // Phones sell plans only in their store: a plan payment left over from an older version can be
  // checked or cancelled, but never opens Stripe.
  const subscriptionFlow = usePaymentFlow({ kind: "subscription", label: "Annual plan", opensPage: () => !inStore, onSettled: (op) => { if (op.status === "succeeded" && !op.refundRequired) showToast("Your plan is updated.", "success"); } });
  // Guide 27: the server checks the exact card; a copy keeps the original and reports CARD_ALREADY_SAVED.
  const cardFlow = usePaymentFlow({ kind: "card-setup", label: "Add a card", onSettled: (op) => {
    if (op.status !== "succeeded") return;
    if (op.resultCode === "CARD_ALREADY_SAVED") showToast("This card is already saved.", "info");
    else showToast("Card saved.", "success");
  } });
  // Any payment returned from Stripe (plans, bookings, cards) or resumed from the list below.
  const returnFlow = usePaymentFlow({ kind: "return", label: "Payment", opensPage: (op) => !(inStore && op.planCode) });
  // Apple/Google: the backend verifies the purchase; it is finished in the store only after that.
  const storeFlow = usePaymentFlow({
    kind: STORE_PURCHASE_KIND,
    label: "Annual plan",
    serverErrorMessage: storePurchaseErrorMessage,
    uncertainMessage: STORE_RETRY_MESSAGE,
    onSettled: (op) => {
      if (op.status !== "succeeded") return;
      void finishStorePurchase(storePurchase.current, op.id);
      storePurchase.current = null;
      showToast("Your plan is updated.", "success");
    },
  });
  // Stripe plans only; Apple and Google plans are cancelled in the store's own settings.
  const cancelFlow = usePaymentFlow({ kind: "cancel-subscription", label: "Stop renewal", onSettled: (op) => { if (op.status === "succeeded") showToast("Your plan won't renew. You keep your benefits until it ends.", "success"); } });
  const flows = [subscriptionFlow, storeFlow, cancelFlow, cardFlow, returnFlow];
  const recoverStore = useStorePurchaseRecovery();

  const allPlans = plans.data ?? [];
  const storePrices = useStorePrices(inStore ? allPlans.flatMap((plan) => {
    const productId = planProductId(plan, channel);
    return productId ? [{ productId, basePlanId: planPrice(plan, channel)?.basePlanId ?? null }] : [];
  }) : []);
  const activeFlow = flows.find((flow) => flow.operationId || flow.submitting) ?? null;

  // Stripe sends the customer back to https://…/billing?operationId=…; resume that operation.
  const { resume } = returnFlow;
  useEffect(() => {
    if (params.operationId && UUID_PATTERN.test(params.operationId)) resume(params.operationId);
  }, [params.operationId, resume]);

  useFocusEffect(useCallback(() => {
    refresh();
    void recoverStore();
    if (user?.id) void listPendingOperations(user.id).then(setPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]));

  if (!canViewPayments(user)) {
    return <Screen hasHeader><Notice tone="warning" message="You don't have permission to view billing." /></Screen>;
  }
  if (account.isLoading || plans.isLoading || member.isLoading) return <Screen hasHeader><Loader visible overlay={false} message="Loading billing…" /></Screen>;

  const data = account.data;
  // $1 Price list for members, $50 Provider for tradespeople (Provider includes the guide).
  const planList = plansForMember(allPlans, userTypeCode, data?.subscription);
  const busy = storeBuying || flows.some((flow) => flow.submitting || flow.polling);
  const chosenPrice = choice ? planPrice(choice.plan, channel) : null;
  const reminder = renewalReminder(data);
  /** The store's own localised price when known; the backend's amount only for Stripe. */
  const priceText = (plan: PaymentPlan) => {
    const price = planPrice(plan, channel);
    const productId = planProductId(plan, channel);
    if (productId) return storePrices.data?.[productId] ?? null;
    return price?.amountMinor != null ? formatMinor(price.amountMinor, price.currency) : null;
  };

  const buyInStore = async (plan: PaymentPlan, replacementAccepted: boolean) => {
    const productId = planProductId(plan, channel);
    if (!productId || !user?.id) return;
    setStoreBuying(true);
    setStoreNote(null);
    try {
      const { purchase, context } = await buyStoreSubscription(user.id, { productId, basePlanId: planPrice(plan, channel)?.basePlanId }, replacementAccepted);
      if (purchase.purchaseState !== "purchased") {
        setStoreNote(`${storeName} is still processing your payment. Your plan starts once it's paid; open Billing again to check.`);
        return;
      }
      storePurchase.current = purchase;
      await storeFlow.start(context.contextId, () => sendStorePurchase(purchase, context.contextId));
    } catch (error) {
      if (error instanceof StorePurchaseError && error.alreadyOwned) {
        // Paid earlier but never confirmed: send it now instead of charging again.
        setStoreNote("You've already paid for this. We're confirming it now.");
        if (await recoverStore()) setStoreNote(null);
      } else if (!(error instanceof StorePurchaseError && error.cancelled)) {
        setStoreNote(error instanceof Error ? error.message : "The store couldn't complete the purchase.");
      }
    } finally {
      setStoreBuying(false);
    }
  };
  const savedCards = cards.data ?? [];
  const blocked = visibility.known && visibility.step && visibility.step !== "plan" ? NOT_VISIBLE_YET[visibility.step] : null;

  const buy = () => {
    if (!choice || !chosenPrice) return;
    const replacementAccepted = choice.action === "replace";
    if (inStore) {
      void buyInStore(choice.plan, replacementAccepted);
      setChoice(null);
      return;
    }
    const planCode = choice.plan.code as PlanCode;
    void subscriptionFlow.start(`${choice.action}:${planCode}`, (requestId) => startSubscriptionCheckout({ requestId, consentAccepted: true, planCode, replacementAccepted }));
    setChoice(null);
  };

  const stopRenewal = () => {
    void cancelFlow.start("cancel", (requestId) => cancelSubscriptionRenewal({ requestId, consentAccepted: true }));
    setStoppingRenewal(false);
  };

  const manageInStore = async () => {
    const productId = allPlans.find((plan) => plan.code === data?.subscription?.planCode);
    try {
      await openStoreSubscriptions(data?.subscription?.manageUrl, productId ? planPrice(productId, data?.subscription?.channel)?.productId : null);
    } catch {
      setStoreNote(`Open ${CHANNEL_NAMES[data?.subscription?.channel ?? ""] ?? "the store"} to manage your subscription.`);
    }
  };

  const addCard = () => {
    void cardFlow.start("setup", (requestId) => setupSavedCard({ requestId, consentAccepted: true }));
    setAddingCard(false);
  };

  // A returned or resumed booking/card payment links to what it created.
  const createdLink = (operation: PaymentOperation | null) =>
    operation?.inspectionId ? { title: "View your inspection", onPress: () => router.push({ pathname: "/(dashboard)/(inspections)/[id]", params: { id: String(operation.inspectionId) } }, { withAnchor: true }) }
    : operation?.cardRequestId ? { title: "View your card request", onPress: () => router.push({ pathname: "/(dashboard)/(menu)/card-request", params: { id: String(operation.cardRequestId) } }) }
    : undefined;

  return (
    <Screen hasHeader title="Billing" subtitle={inStore
      ? `Yearly plans are paid through ${storeName}. Saved cards are for membership cards and inspections.`
      : "Annual plans, saved cards and payment history. Card details are entered only on Stripe's secure page."}>
      {activeFlow ? (
        <PaymentStatusPanel
          operation={activeFlow.operation}
          loading={activeFlow.submitting}
          returned={activeFlow.returned}
          onReopen={activeFlow.reopen}
          onDone={() => { activeFlow.reset(); refresh(); }}
          onRefresh={refresh}
          successAction={createdLink(activeFlow.operation)}
          source={activeFlow === storeFlow ? "store"
            : inStore && (activeFlow === subscriptionFlow || (activeFlow === returnFlow && !!activeFlow.operation?.planCode)) ? "retired" : "stripe"}
        />
      ) : null}
      {storeBuying ? <Loader visible overlay={false} message={`Waiting for ${storeName}…`} /> : null}
      {[storeNote, ...flows.map((flow) => flow.error)].filter(Boolean).map((message) => <Notice key={message} tone="warning" message={message!} style={styles.spaced} />)}

      {pending.length && !activeFlow ? (
        <ListSection title="Payments in progress">
          {pending.map((item) => (
            <ListRow key={item.operationId} icon="hourglass-outline" title={item.label} subtitle="Tap to check its status"
              onPress={() => (item.kind === "card-setup" ? cardFlow : item.kind === "subscription" ? subscriptionFlow : item.kind === STORE_PURCHASE_KIND ? storeFlow : item.kind === "cancel-subscription" ? cancelFlow : returnFlow).resume(item.operationId)} />
          ))}
        </ListSection>
      ) : null}

      {reminder ? <Notice tone="warning" message={reminder} style={styles.spaced} /> : null}

      <ListSection title="Your benefits">
        <ListRow icon={data?.hasPriceListAccess ? "checkmark-circle" : "close-circle-outline"} title="Price list"
          subtitle={data?.hasPriceListAccess ? "You can view the price guide." : "Buy a plan to view the price guide."} />
        <ListRow icon={data?.hasProviderVisibility && !blocked ? "checkmark-circle" : data?.hasProviderVisibility ? "alert-circle-outline" : "close-circle-outline"} title="Visible in search"
          subtitle={data?.hasProviderVisibility && blocked ? blocked : data?.hasProviderVisibility ? "Your services appear in customer search, and your prices count in the guide." : "Tradespeople need the Provider plan to appear in search."} />
        <ListRow icon="ticket-outline" title="Free inspection credits" subtitle={`${data?.balance.availableComplimentary ?? 0} available`} />
      </ListSection>

      {data?.subscription ? (
        <View style={[styles.subscription, { backgroundColor: muted }]}>
          <StatusBadge label={SUBSCRIPTION_STATUS_LABELS[data.subscription.status] ?? data.subscription.status}
            tone={data.subscription.status === "active" ? "success" : data.subscription.status === "suspended" || data.subscription.status === "past_due" ? "danger" : "neutral"} />
          <ThemedText type="headline">{allPlans.find((plan) => plan.code === data.subscription!.planCode)?.name ?? data.subscription.planCode}</ThemedText>
          <ThemedText type="callout" tone="muted">{subscriptionSummary(data.subscription, allPlans)}</ThemedText>
          {data.subscription.channel !== channel ? (
            <Notice message={`This plan was bought through ${CHANNEL_NAMES[data.subscription.channel] ?? "another store"}. Manage it there; you can subscribe here after it ends.`} />
          ) : null}
          {data.subscription.channel !== "stripe" && (data.subscription.manageUrl || data.subscription.channel === channel) ? (
            <PrimaryButton title="Manage subscription" variant="secondary" size="md" leftIcon="open-outline" onPress={() => void manageInStore()} />
          ) : null}
          {data.subscription.channel === "stripe" && data.subscription.autoRenews && canManagePayments(user) ? (
            <PrimaryButton title="Stop renewal" variant="secondary" size="md" leftIcon="close-circle-outline" onPress={() => setStoppingRenewal(true)} disabled={busy} />
          ) : null}
        </View>
      ) : null}

      <ThemedText type="label" tone="muted" style={styles.label}>PLANS</ThemedText>
      {planList.length === 0 ? <Notice message="No plans are available right now." style={styles.spaced} /> : null}
      {storePlansMissing(planList, channel) ? <Notice message={`Plans aren't on sale in ${storeName} yet. Please check again later.`} style={styles.spaced} /> : null}
      {planList.map((plan) => {
        const action = planAction(plan, data, channel);
        const price = priceText(plan);
        return (
          <View key={plan.code} style={[styles.plan, { borderColor: action === "current" ? tint : muted }]}>
            <View style={styles.planTop}>
              <ThemedText type="headline" style={styles.flex}>{plan.name}</ThemedText>
              {price ? <ThemedText type="headline" tone="tint">{`${price}/year`}</ThemedText> : null}
            </View>
            <ThemedText type="callout" tone="muted">{plan.description}</ThemedText>
            {!plan.isEligible ? <ThemedText type="footnote" tone="muted">Not available for your member type.</ThemedText> : null}
            {canManagePayments(user) && BUYABLE.includes(action) ? (
              <PrimaryButton title={ACTION_TITLES[action]} variant="primary"
                onPress={() => { setConsent(false); setChoice({ plan, action }); }} disabled={busy} />
            ) : (
              <StatusBadge label={ACTION_TITLES[action]} tone={action === "current" ? "success" : "neutral"} />
            )}
          </View>
        );
      })}

      <ListSection title="Saved cards" footer="Cards are stored by Stripe. We only see the brand, last 4 digits and expiry.">
        {savedCards.map((card) => (
          <ListRow
            key={card.id}
            icon="card-outline"
            title={`${card.brand.toUpperCase()} •••• ${card.last4}${card.isDefault ? " (default)" : ""}`}
            subtitle={`Expires ${String(card.expMonth).padStart(2, "0")}/${card.expYear}`}
            onPress={() => setRemoving(card)}
          />
        ))}
        {savedCards.length === 0 ? <ListRow icon="card-outline" title="No saved cards" /> : null}
      </ListSection>
      {canManagePayments(user) ? (
        <PrimaryButton title="Add a card" variant="secondary" leftIcon="add-circle-outline" onPress={() => { setConsent(false); setAddingCard(true); }} disabled={busy} style={styles.spaced} />
      ) : null}

      <ListSection title="History">
        <ListRow icon="receipt-outline" title="Payments and refunds" subtitle="Receipts, refunds and free credits" onPress={() => router.push("/(dashboard)/(menu)/billing-history")} />
      </ListSection>

      <ConfirmModal
        visible={choice !== null}
        icon="card-outline"
        title={choice ? `${ACTION_TITLES[choice.action]}: ${choice.plan.name}` : ""}
        message={choice ? actionNote(choice.action, channel) : undefined}
        confirmLabel={inStore ? `Continue to ${storeName}` : "Continue to payment"}
        confirmDisabled={!consent}
        onConfirm={buy}
        onCancel={() => setChoice(null)}
        customContent={chosenPrice && choice ? (
          <ConsentCheck checked={consent} onChange={setConsent}
            label={`I agree to pay ${priceText(choice.plan) ?? "the price shown"} a year for ${choice.plan.name}${inStore ? `, charged by ${storeName}` : ""}, renewing every year until I cancel.${choice.action === "replace" ? " I understand the time left on my current plan is lost." : ""}`} />
        ) : null}
      />

      <ConfirmModal
        visible={stoppingRenewal}
        icon="close-circle-outline"
        title="Stop renewal?"
        message={`Your plan won't renew. You keep your benefits until ${data?.subscription?.paidUntilUtc ? new Date(data.subscription.paidUntilUtc).toLocaleDateString() : "the end of your paid year"}.`}
        confirmLabel="Stop renewal"
        tone="danger"
        onConfirm={stopRenewal}
        onCancel={() => setStoppingRenewal(false)}
      />

      <ConfirmModal
        visible={addingCard}
        icon="card-outline"
        title="Add a card"
        message="You'll enter the card on Stripe's secure page. Nothing is charged now; it becomes your default card. If it's a card you've already saved, we keep the one you have."
        confirmLabel="Continue"
        confirmDisabled={!consent}
        onConfirm={addCard}
        onCancel={() => setAddingCard(false)}
        customContent={<ConsentCheck checked={consent} onChange={setConsent} label="I agree to save this card for future payments." />}
      />

      <ConfirmModal
        visible={removing !== null}
        icon="card-outline"
        title={removing ? `${removing.brand.toUpperCase()} •••• ${removing.last4}` : ""}
        message="Make this your default card, or remove it."
        confirmLabel="Remove card"
        tone="danger"
        isLoading={cardActions.remove.isPending}
        onConfirm={() => removing && canDeletePayments(user) && cardActions.remove.mutate(removing.id, {
          onSuccess: () => { showToast("Card removed.", "success"); setRemoving(null); },
          onError: () => setRemoving(null),
        })}
        onCancel={() => setRemoving(null)}
        customContent={removing && !removing.isDefault && canManagePayments(user) ? (
          <PrimaryButton title="Make default" variant="secondary" leftIcon="star-outline" loading={cardActions.setDefault.isPending}
            onPress={() => cardActions.setDefault.mutate(removing.id, { onSuccess: () => { showToast("Default card updated.", "success"); setRemoving(null); } })} />
        ) : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  spaced: { marginBottom: Spacing.lg },
  label: { marginBottom: Spacing.sm, marginLeft: Spacing.xs, letterSpacing: 0.6 },
  subscription: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm, marginBottom: Spacing.xl },
  plan: { borderRadius: Radius.lg, borderWidth: 1.5, padding: Spacing.lg, gap: Spacing.sm, marginBottom: Spacing.md },
  planTop: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  flex: { flex: 1 },
});
