import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Screen } from "@/components/ui/Screen";
import { useBusinessAccess } from "@/hooks/useBusiness";
import { useCardAllowances } from "@/hooks/useCardRequests";
import { usePaymentAccount } from "@/hooks/usePayments";
import { canUseMembershipCards, canViewPayments, canViewServices } from "@/utility/access";
import { CHANNEL_NAMES, formatMinor, planSaleChannel } from "@/utility/paymentRules";
import { useRouter } from "expo-router";
import { Platform } from "react-native";

// Everything that costs money, where it is paid and a way there. The store sells plans, Stripe
// takes ID card and booking fees, and the job itself is paid outside the app.
export default function WhereToPayScreen() {
  const router = useRouter();
  const { user, userTypeCode } = useBusinessAccess();
  const account = usePaymentAccount();
  const allowances = useCardAllowances();
  const channel = planSaleChannel(Platform.OS);
  const bookingFee = account.data?.confirmationFeeMinor;
  const cardFee = allowances.data?.cardFeeMinor;
  const withFee = (text: string, fee?: number | null) => (fee != null ? `${formatMinor(fee)}. ${text}` : text);

  return (
    <Screen hasHeader subtitle="What costs money, and where you pay it. Tap one to go there.">
      <ListSection title="In the app">
        {canViewPayments(user) ? (
          <ListRow icon="ribbon-outline" title="Yearly plan" subtitle={`Paid ${channel === "stripe" ? "by card on Stripe" : `through ${CHANNEL_NAMES[channel]}`}, in Your plan.`}
            onPress={() => router.push("/(dashboard)/(menu)/billing")} />
        ) : null}
        {canViewServices(user) ? (
          <ListRow icon="clipboard-outline" title="Inspection booking fee" subtitle={withFee("Paid by bank card when you request an inspection.", bookingFee)}
            onPress={() => router.navigate("/(dashboard)/(find)")} />
        ) : null}
        {canUseMembershipCards(user, userTypeCode) ? (
          <ListRow icon="id-card-outline" title="ID card" subtitle={withFee("Paid by bank card when you request the ID card.", cardFee)}
            onPress={() => router.push("/(dashboard)/(menu)/cards")} />
        ) : null}
      </ListSection>

      <ListSection title="Outside the app" footer="Agree with the provider how and when to pay.">
        <ListRow icon="construct-outline" title="Inspection visit and quoted work" subtitle="Paid directly to the provider. Accepting a quote isn't a payment." />
      </ListSection>
    </Screen>
  );
}
