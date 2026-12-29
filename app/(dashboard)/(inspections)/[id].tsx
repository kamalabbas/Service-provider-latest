import { ReviewCard } from "@/components/review/ReviewCard";
import { ThemedText } from "@/components/ThemedText";
import { AcceptPanel, CompletePanel, CompletionCodePanel, RatingPanel, ReasonModal, WorkerPanel } from "@/components/inspection/InspectionPanels";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Loader } from "@/components/ui/loader";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Screen } from "@/components/ui/Screen";
import { Spacing } from "@/constants/Theme";
import { useInspection, useInspectionActions } from "@/hooks/useInspections";
import { useBlockingQuote } from "@/hooks/useQuotes";
import { useReferenceChoices } from "@/hooks/useReferenceChoices";
import { callPhone, openMap } from "@/services/contactLinks";
import { useAuthStore } from "@/stores/authStore";
import { useToastStore } from "@/stores/toastStore";
import { formatLocalTimestamp } from "@/utility/apiValues";
import { STATUS_LABELS, inspectionActions, inspectionRole, inspectionStatusText, lateCancelNote } from "@/utility/inspectionRules";
import { REFUND_STATUS_LABELS, formatMinor } from "@/utility/paymentRules";
import { canIssueQuoteFor } from "@/utility/quoteRules";
import { referenceLabel } from "@/utility/referenceOptions";
import { toReviews } from "@/utility/reviewRules";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

// Guide 08: detail, timeline and every action the matrix allows for this member.
export default function InspectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const inspectionId = Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null;
  const user = useAuthStore((state) => state.user);
  const showToast = useToastStore((state) => state.showToast);
  const { data: inspection, isLoading } = useInspection(inspectionId);
  const regions = useReferenceChoices("regions");
  const actions = useInspectionActions(inspectionId ?? 0);
  const canQuote = !!inspection && canIssueQuoteFor(inspection, user);
  const sentQuote = useBlockingQuote(inspectionId ?? 0, canQuote);
  const [prompt, setPrompt] = useState<"reject" | "cancel" | null>(null);

  if (isLoading) return <Screen hasHeader><Loader visible overlay={false} message="Loading the inspection…" /></Screen>;
  if (!inspection) return <Screen hasHeader><Notice tone="warning" message="This inspection is unavailable." /></Screen>;

  const role = inspectionRole(inspection, user?.id);
  const allowed = inspectionActions(inspection, user);
  const done = (message: string) => ({ onSuccess: () => showToast(message, "success") });
  const address = inspection.visitAddress;
  const visitAddress = `${address.streetAddress}, ${address.suburb} ${referenceLabel(regions.data, address.regionCode)} ${address.postalCode}`;
  const worker = inspection.assignedEmployee;
  const review = toReviews([inspection])[0];

  return (
    <Screen hasHeader title={inspection.serviceTitle} subtitle={`${inspectionStatusText(inspection.status, role)}${inspection.isHidden ? " · hidden from your list" : ""}`}>
      {allowed.accept ? <AcceptPanel inspection={inspection} mutation={actions.accept} /> : null}
      {allowed.reject ? <PrimaryButton title="Reject request" variant="dangerSoft" leftIcon="close-circle-outline" onPress={() => setPrompt("reject")} style={styles.next} /> : null}
      {canQuote ? (
        <View style={styles.next}>
          {sentQuote.quote ? (
            <PrimaryButton
              title={sentQuote.quote.status === "accepted" ? "View accepted quote" : "View sent quote"}
              leftIcon="document-text-outline"
              onPress={() => router.push({ pathname: "/(dashboard)/(quotes)/[id]", params: { id: String(sentQuote.quote!.id) } }, { withAnchor: true })}
            />
          ) : (
            <PrimaryButton
              title="Send a quote"
              leftIcon="document-text-outline"
              // If the check fails the server still refuses a second quote.
              loading={!sentQuote.ready && !sentQuote.failed}
              disabled={!sentQuote.ready && !sentQuote.failed}
              onPress={() => router.push({ pathname: "/(dashboard)/(quotes)/new", params: { inspectionId: String(inspection.id) } }, { withAnchor: true })}
            />
          )}
        </View>
      ) : null}
      {allowed.issueCode ? <CompletionCodePanel inspectionId={inspection.id} mutation={actions.issueCode} /> : null}
      {allowed.complete ? <CompletePanel inspectionId={inspection.id} mutation={actions.complete} /> : null}
      {allowed.assignWorker ? <WorkerPanel key={worker?.id ?? "none"} inspection={inspection} mutation={actions.assignWorker} /> : null}
      {allowed.rate ? <RatingPanel mutation={actions.rate} /> : null}

      <ListSection title="Appointment">
        <ListRow icon="calendar-outline" title="Scheduled" subtitle={inspection.scheduledAtUtc ? formatLocalTimestamp(inspection.scheduledAtUtc) : "Not scheduled yet"} />
        <ListRow
          icon="person-outline"
          title="Worker"
          // A cleared or archived worker means the provider attends; never show them as on the way.
          subtitle={worker ? [worker.name, worker.occupationName, worker.positionName].filter(Boolean).join(" · ") : `${inspection.providerName} (provider)`}
        />
      </ListSection>

      {/* Guide 21: financial details are only returned to the requester (and SuperAdmin). */}
      {role === "requester" && !inspection.isLegacyBilling && (inspection.chargedNowMinor != null || inspection.refundStatus) ? (
        <ListSection title="Payment" footer="Refunds are automatic if the provider declines or the booking is cancelled before the visit.">
          <ListRow icon="cash-outline" title="Booking fee"
            subtitle={inspection.chargedNowMinor ? formatMinor(inspection.chargedNowMinor, inspection.currency) : "Free (inspection credit)"} />
          {inspection.refundStatus ? (
            <ListRow icon="return-down-back-outline" title={REFUND_STATUS_LABELS[inspection.refundStatus] ?? inspection.refundStatus}
              subtitle={inspection.chargedNowMinor ? "Full amount" : "Your free credit is returned"} />
          ) : null}
          {inspection.informativeInspectionPriceMinor != null ? (
            <ListRow icon="pricetag-outline" title="Typical inspection price"
              subtitle={`${formatMinor(inspection.informativeInspectionPriceMinor, inspection.currency)}, paid to the provider directly`} />
          ) : null}
        </ListSection>
      ) : null}
      {lateCancelNote(inspection) && role !== null ? <Notice message={lateCancelNote(inspection)!} style={styles.notice} /> : null}

      <ListSection title="Visit">
        <ListRow icon="home-outline" title={role === "provider" ? "Open address in maps" : "Address"} subtitle={visitAddress} onPress={role === "provider" ? () => void openMap(visitAddress) : undefined} />
        {inspection.requestNote ? <ListRow icon="chatbox-outline" title="Note" subtitle={inspection.requestNote} /> : null}
      </ListSection>

      <ListSection title={role === "provider" ? "Customer" : "Provider"}>
        {role === "provider" ? (
          <>
            <ListRow icon="person-circle-outline" title={inspection.requesterName} subtitle={`Membership ID ${inspection.requesterMembershipId}`} />
            {inspection.requesterMobilePhone ? <ListRow icon="call-outline" title="Call the customer" subtitle={inspection.requesterMobilePhone} onPress={() => void callPhone(inspection.requesterMobilePhone)} /> : null}
          </>
        ) : (
          <ListRow icon="business-outline" title={inspection.businessName} subtitle={`${inspection.providerName} · Membership ID ${inspection.providerMembershipId}`} />
        )}
        <ListRow icon="construct-outline" title="Occupation" subtitle={inspection.occupationName} />
      </ListSection>

      {review ? (
        <>
          <ThemedText type="footnote" tone="muted" style={styles.reviewTitle}>{role === "requester" ? "YOUR REVIEW" : "CUSTOMER REVIEW"}</ThemedText>
          <ReviewCard review={role === "requester" ? { ...review, reviewer: "You" } : review} showService={false} />
        </>
      ) : null}

      {inspection.history.length ? (
        <ListSection title="Timeline">
          {inspection.history.map((event, index) => (
            <ListRow
              key={`${event.createdAtUtc}-${index}`}
              icon="time-outline"
              title={STATUS_LABELS[event.status as keyof typeof STATUS_LABELS] ?? event.action}
              subtitle={[formatLocalTimestamp(event.createdAtUtc), event.note].filter(Boolean).join(" · ")}
            />
          ))}
        </ListSection>
      ) : null}

      {inspection.employeeAssignmentHistory.length ? (
        <ListSection title="Worker history">
          {inspection.employeeAssignmentHistory.map((entry, index) => (
            <ListRow
              key={`${entry.employeeId}-${entry.assignedAtUtc}-${index}`}
              icon="people-outline"
              title={entry.name}
              subtitle={`${formatLocalTimestamp(entry.assignedAtUtc)}${entry.endedAtUtc ? ` – ${formatLocalTimestamp(entry.endedAtUtc)}${entry.endReason ? ` (${entry.endReason})` : ""}` : " · current"}`}
            />
          ))}
        </ListSection>
      ) : null}

      <View style={styles.actions}>
        {allowed.cancel ? <PrimaryButton title="Cancel request" variant="dangerSoft" leftIcon="close-outline" onPress={() => setPrompt("cancel")} /> : null}
        {allowed.hide ? (
          <PrimaryButton title="Hide from my list" variant="ghost" leftIcon="eye-off-outline" loading={actions.setHidden.isPending}
            onPress={() => actions.setHidden.mutate(true, done("Hidden from your list. The other party still sees it."))} />
        ) : null}
        {allowed.restore ? (
          <PrimaryButton title="Show in my list again" variant="ghost" leftIcon="eye-outline" loading={actions.setHidden.isPending}
            onPress={() => actions.setHidden.mutate(false, done("Restored to your list."))} />
        ) : null}
      </View>
      {role === null ? <ThemedText type="footnote" tone="muted">{"You're not part of this inspection."}</ThemedText> : null}

      <ReasonModal
        visible={prompt !== null}
        title={prompt === "reject" ? "Reject this request?" : "Cancel this request?"}
        message={prompt === "reject"
          ? "The customer will be told it was rejected, and their booking fee is refunded automatically."
          : "The other party will be told it was cancelled. Any booking fee is refunded automatically."}
        confirmLabel={prompt === "reject" ? "Reject" : "Cancel request"}
        isLoading={actions.reject.isPending || actions.cancel.isPending}
        onCancel={() => setPrompt(null)}
        onConfirm={(reason) => {
          const mutation = prompt === "reject" ? actions.reject : actions.cancel;
          mutation.mutate(reason, { onSettled: () => setPrompt(null), ...done(prompt === "reject" ? "Request rejected." : "Request cancelled.") });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  next: { marginBottom: Spacing.xl },
  actions: { gap: Spacing.md, marginBottom: Spacing.lg },
  notice: { marginBottom: Spacing.lg },
  reviewTitle: { marginBottom: Spacing.sm, marginLeft: Spacing.lg },
});
