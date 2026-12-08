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
import { DraftReviewModal } from "@/components/price/DraftReviewModal";
import { useCurrentProviderPrices, useProviderPriceActions, useProviderPriceDrafts } from "@/hooks/useProviderPrices";
import type { PriceRange, ProviderPriceDraft } from "@/interfaces/providerPrice.interface";
import { useToastStore } from "@/stores/toastStore";
import { canUseMyPrices } from "@/utility/access";
import { formatAud } from "@/utility/apiValues";
import { canWriteProviderPrices, currentUtcYear, draftForItem, isSetThisYear, nextPriceChangeDate } from "@/utility/providerPriceRules";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

// Guide 14/28: the provider's price list and drafts. Each item gets one confirmed price per UTC year.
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
    <Screen hasHeader title="My prices" subtitle={`What your business charges for price-guide items. Save a draft, then confirm it. A confirmed price is fixed for ${thisYear}.`}>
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
 * Guide 22/28: the business's price list. Per item, the effective price (your latest confirmed
 * price, or Guide when you have none or withdrew it). A new price starts as a private draft:
 * save and edit it as often as needed, then confirm it to make it live for the year.
 */
function CurrentPriceList({ canWrite }: { canWrite: boolean }) {
  const router = useRouter();
  const showToast = useToastStore((state) => state.showToast);
  const list = useCurrentProviderPrices();
  const drafts = useProviderPriceDrafts();
  const actions = useProviderPriceActions();
  const [editing, setEditing] = useState<DraftEdit | null>(null);
  const [reviewing, setReviewing] = useState<ProviderPriceDraft | null>(null);

  if (list.isLoading) return <Loader visible overlay={false} message="Loading your price list…" />;
  const rows = list.data ?? [];
  const openDrafts = drafts.data ?? [];
  const rangeFor = (itemId: number) => rows.find((row) => row.id === itemId) ?? null;

  const saveDraft = (price: number) => {
    if (!editing) return;
    actions.saveDraft.mutate({ itemId: editing.itemId, price }, {
      onSuccess: (response) => {
        setEditing(null);
        showToast("Draft saved. Review it, then confirm it when you're ready.", "success");
        // Go straight to the review, so confirming is one tap away.
        if (response.data) setReviewing(response.data);
      },
    });
  };

  const confirmDraft = (draft: ProviderPriceDraft) => {
    // Send exactly the amount on screen; the server refuses it if the draft changed since.
    actions.confirmDraft.mutate({ id: draft.id, price: draft.price }, {
      onSuccess: () => showToast(`Price confirmed. It's live and fixed until ${nextPriceChangeDate()}.`, "success"),
      onSettled: () => setReviewing(null),
    });
  };

  return (
    <>
      {openDrafts.length > 0 ? (
        <ListSection title="Drafts" footer="Only you can see drafts. They don't change your price until you confirm them.">
          {openDrafts.map((draft) => (
            <ListRow
              key={draft.id}
              icon="document-text-outline"
              title={`${draft.itemName} · ${formatAud(draft.price)}`}
              subtitle={[draft.sku ? `SKU ${draft.sku}` : null, canWrite ? "Tap to review and confirm" : "Not confirmed yet"].filter(Boolean).join(" · ")}
              onPress={canWrite ? () => setReviewing(draft) : undefined}
            />
          ))}
        </ListSection>
      ) : null}
      {drafts.hasNextPage ? (
        <PrimaryButton title={drafts.isFetchingNextPage ? "Loading..." : "Show more drafts"} variant="secondary" onPress={() => drafts.fetchNextPage()}
          loading={drafts.isFetchingNextPage} disabled={drafts.isFetchingNextPage} style={styles.view} />
      ) : null}

      {rows.length === 0 ? (
        <Notice message="No items to price yet. Items appear here when they match one of your active services." />
      ) : (
        <ListSection title="Price list" footer="Without your own price, the Guide price counts as yours. Customers see one combined price per item. A confirmed price can't be changed until next year, so check the draft before confirming.">
          {rows.map((row) => {
            const custom = row.priceSource === "custom" && !row.withdrawnAtUtc;
            // Confirmed (live or withdrawn) this year: locked until 1 January.
            const locked = isSetThisYear(row);
            const draft = locked ? null : draftForItem(openDrafts, row.id);
            return (
              <ListRow
                key={row.id}
                icon={custom ? "pricetag" : "pricetag-outline"}
                title={`${row.name} · ${formatAud(row.effectivePrice)}`}
                subtitle={[
                  row.occupationName,
                  `SKU ${row.code}`,
                  custom ? (row.calendarYear ? `Your ${row.calendarYear} price` : "Your price") : "Guide price",
                  locked ? `Next change from ${nextPriceChangeDate()}`
                    : draft ? `Draft ${formatAud(draft.price)} not confirmed`
                    : `Allowed ${formatAud(row.minProviderPrice)}–${formatAud(row.maxProviderPrice)}`,
                ].join(" · ")}
                onPress={locked
                  ? () => router.push({ pathname: "/(dashboard)/(menu)/price", params: { id: String(row.submissionId) } })
                  : !canWrite ? undefined
                  : draft ? () => setReviewing(draft)
                  : () => setEditing({ itemId: row.id, title: row.name, range: row, initialPrice: null })}
              />
            );
          })}
        </ListSection>
      )}
      {list.hasNextPage ? (
        <PrimaryButton title={list.isFetchingNextPage ? "Loading..." : "Show more"} variant="secondary" onPress={() => list.fetchNextPage()}
          loading={list.isFetchingNextPage} disabled={list.isFetchingNextPage} />
      ) : null}

      <PriceInputModal
        visible={editing !== null}
        title={editing ? editing.title : ""}
        confirmLabel="Save as draft"
        item={editing?.range ?? null}
        initialPrice={editing?.initialPrice}
        isLoading={actions.saveDraft.isPending}
        onCancel={() => setEditing(null)}
        onConfirm={saveDraft}
      />
      <DraftReviewModal
        draft={reviewing}
        isLoading={actions.confirmDraft.isPending}
        onCancel={() => setReviewing(null)}
        onConfirm={confirmDraft}
        onEdit={(draft) => {
          setReviewing(null);
          setEditing({ itemId: draft.itemId, title: draft.itemName, range: rangeFor(draft.itemId), initialPrice: draft.price });
        }}
      />
    </>
  );
}

type DraftEdit = { itemId: number; title: string; range: PriceRange | null; initialPrice: number | null };

const styles = StyleSheet.create({
  view: { marginBottom: Spacing.lg },
  actions: { gap: Spacing.md, marginBottom: Spacing.lg },
});
