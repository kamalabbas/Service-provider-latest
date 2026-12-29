import { useThemeColor } from "@/hooks/useThemeColor";
import { selectNeedsProfileSetup, useAuthStore } from "@/stores/authStore";
import { Stack } from "expo-router";

// Screens opened from another tab or a notification keep the list underneath, so Back works.
export const unstable_settings = { initialRouteName: "index" };

export default function SetupLayout() {
  const needsSetup = useAuthStore(selectNeedsProfileSetup);
  const background = useThemeColor({}, "muted");
  const text = useThemeColor({}, "text");

  // The root navigator owns fallback navigation; render nothing once access changes.
  if (!needsSetup) return null;

  // Setup screens render their own large titles; the shared support screens use the header's.
  return (
    <Stack
      screenOptions={{
        headerTitle: "",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: background },
        headerTintColor: text,
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: background },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Account Setup", headerShown: false }} />
      <Stack.Screen name="member-type" options={{ title: "Member Type" }} />
      <Stack.Screen name="profile" options={{ title: "Profile" }} />
      <Stack.Screen name="support" options={{ title: "Support", headerTitle: "Support" }} />
      <Stack.Screen name="support-new" options={{ title: "New conversation", headerTitle: "New conversation" }} />
      <Stack.Screen name="support-ticket" options={{ title: "Conversation", headerTitle: "Conversation" }} />
    </Stack>
  );
}
