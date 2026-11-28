import { ThemedView } from "@/components/ThemedView";
import { parsePaymentReturn } from "@/utility/paymentRules";
import * as Linking from "expo-linking";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { StyleSheet } from "react-native";

/**
 * Stripe's return page sends the customer to service-provider://payment-return?operationId=…
 * While paying, the browser closes itself and the screen they paid from picks up the result, so
 * this route just steps back out of the way. If the app was closed while they paid, it opens
 * Billing to resume that payment instead.
 */
export default function PaymentReturnScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ operationId?: string; checkout?: string }>();

  useEffect(() => {
    const returned = parsePaymentReturn(Linking.createURL("payment-return", { queryParams: params }));
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(returned?.operationId
        ? { pathname: "/(dashboard)/(menu)/billing", params: { operationId: returned.operationId } }
        : "/(dashboard)/(menu)/billing");
    }
    // Run once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ThemedView style={styles.fill}>
      <Stack.Screen options={{ headerShown: false, animation: "none" }} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
