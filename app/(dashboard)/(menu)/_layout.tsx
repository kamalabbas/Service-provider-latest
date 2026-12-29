import { useThemeColor } from "@/hooks/useThemeColor";
import { Stack } from "expo-router";

// Screens opened from another tab or a notification keep the list underneath, so Back works.
export const unstable_settings = { initialRouteName: "index" };

export default function MenuLayout() {
  const background = useThemeColor({}, "muted");
  const text = useThemeColor({}, "text");

  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: background },
        headerTintColor: text,
        headerTitleStyle: { fontWeight: "600" },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: background },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Account", headerShown: false }} />
      <Stack.Screen name="profile" options={{ title: "My profile" }} />
      <Stack.Screen name="business" options={{ title: "My business" }} />
      <Stack.Screen name="business-edit" options={{ title: "Business details" }} />
      <Stack.Screen name="my-services" options={{ title: "My services" }} />
      <Stack.Screen name="my-service" options={{ title: "Service" }} />
      <Stack.Screen name="my-service-edit" options={{ title: "Service details" }} />
      <Stack.Screen name="employees" options={{ title: "Employees" }} />
      <Stack.Screen name="employee" options={{ title: "Employee" }} />
      <Stack.Screen name="employee-edit" options={{ title: "Employee details" }} />
      <Stack.Screen name="card-request" options={{ title: "ID card request" }} />
      <Stack.Screen name="card-request-new" options={{ title: "Request an ID card" }} />
      <Stack.Screen name="cards" options={{ title: "ID cards" }} />
      <Stack.Screen name="card" options={{ title: "ID card" }} />
      <Stack.Screen name="reviews" options={{ title: "Reviews" }} />
      <Stack.Screen name="clients" options={{ title: "My clients" }} />
      <Stack.Screen name="providers" options={{ title: "My traders" }} />
      <Stack.Screen name="price-guide" options={{ title: "Price guide" }} />
      <Stack.Screen name="price-item" options={{ title: "Price" }} />
      <Stack.Screen name="prices" options={{ title: "My prices" }} />
      <Stack.Screen name="price" options={{ title: "Price" }} />
      <Stack.Screen name="price-submit" options={{ title: "Add a price" }} />
      <Stack.Screen name="price-requests" options={{ title: "Item suggestions" }} />
      <Stack.Screen name="price-request" options={{ title: "Suggestion" }} />
      <Stack.Screen name="price-request-new" options={{ title: "New suggestion" }} />
      <Stack.Screen name="announcements" options={{ title: "Announcements" }} />
      <Stack.Screen name="announcement" options={{ title: "Announcement" }} />
      <Stack.Screen name="billing" options={{ title: "Your plan" }} />
      <Stack.Screen name="payment-cards" options={{ title: "Payment cards" }} />
      <Stack.Screen name="where-to-pay" options={{ title: "Where to pay" }} />
      <Stack.Screen name="billing-history" options={{ title: "Payment history" }} />
      <Stack.Screen name="support" options={{ title: "Support" }} />
      <Stack.Screen name="support-new" options={{ title: "New conversation" }} />
      <Stack.Screen name="support-ticket" options={{ title: "Conversation" }} />
      <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
      <Stack.Screen name="report-problem" options={{ title: "Report a problem" }} />
      <Stack.Screen name="changeEmailPassword" options={{ title: "Email and password" }} />
    </Stack>
  );
}
