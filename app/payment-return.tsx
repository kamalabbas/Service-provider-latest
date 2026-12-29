import { ThemedView } from "@/components/ThemedView";
import { listPendingOperations } from "@/services/paymentFlow";
import { useAuthStore } from "@/stores/authStore";
import { APP_SCHEME, PAYMENT_RETURN_PATH, parsePaymentReturn } from "@/utility/paymentRules";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { StyleSheet } from "react-native";

/**
 * Stripe's return page sends the customer to service-provider://payment-return?operationId=…
 * While paying, the browser closes itself and the screen they paid from picks up the result, so
 * this route just steps back out of the way. If the app was closed while they paid, it opens
 * Your plan to resume that payment instead.
 */
export default function PaymentReturnScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ operationId?: string; checkout?: string }>();
  const userId = useAuthStore((state) => state.user?.id ?? null);

  useEffect(() => {
    // Re-check the values the router passed, exactly as the return link is checked.
    const query = new URLSearchParams();
    if (typeof params.operationId === "string") query.set("operationId", params.operationId);
    if (typeof params.checkout === "string") query.set("checkout", params.checkout);
    const returned = parsePaymentReturn(`${APP_SCHEME}://${PAYMENT_RETURN_PATH}?${query.toString()}`);
    if (router.canGoBack()) {
      router.back();
      return;
    }
    // Opened from outside (app was closed): resume only a payment this account started here.
    void (async () => {
      const pending = userId ? await listPendingOperations(userId).catch(() => []) : [];
      const operationId = returned?.operationId ?? null;
      const ours = !!operationId && pending.some((item) => item.operationId === operationId);
      router.replace(ours && operationId
        ? { pathname: "/(dashboard)/(menu)/billing", params: { operationId } }
        : "/(dashboard)/(menu)/billing");
    })();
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
