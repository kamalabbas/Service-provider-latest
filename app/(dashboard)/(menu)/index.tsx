import { DeleteAccountRow } from "@/components/account/DeleteAccountRow";
import { OpenJobsNotice } from "@/components/inspection/OpenJobsNotice";
import { ThemedText } from "@/components/ThemedText";
import { Avatar } from "@/components/ui/Avatar";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ListRow, ListSection } from "@/components/ui/ListSection";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Radius, Shadow, Spacing } from "@/constants/Theme";
import { useAuth } from "@/hooks/useAuth";
import { useDeactivateMyAccount, useMyMember } from "@/hooks/useMembership";
import { useOpenInspections } from "@/hooks/useOpenInspections";
import { usePaymentAccount } from "@/hooks/usePayments";
import { useMyProfile } from "@/hooks/useProfile";
import { useToastStore } from "@/stores/toastStore";
import { canDeactivateOwnAccount, canViewPriceCatalogue, canUseMembershipCards, canUseMyPrices, canViewAnnouncements, canViewClients, canViewMyClients, canViewEmployees, canViewInspections, canViewOwnBusiness, canViewOwnProfile, canViewPayments, canViewOwnServices, canViewSupport } from "@/utility/access";
import { openJobsWarning } from "@/utility/inspectionRules";
import { activeSubscription, planStatusText } from "@/utility/paymentRules";
import { useThemeColor } from "@/hooks/useThemeColor";
import { useAuthStore } from "@/stores/authStore";
import { ThemePreference, useThemeStore } from "@/stores/theme";
import Ionicons from "@expo/vector-icons/Ionicons";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

const THEME_OPTIONS = [
  { label: "System", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
] as const satisfies readonly { label: string; value: ThemePreference }[];

export default function MenuScreen() {
  const router = useRouter();
  const { logoutAndGoToLogin } = useAuth();
  const user = useAuthStore((state) => state.user);
  const themePreference = useThemeStore((state) => state.preference);
  const setThemePreference = useThemeStore((state) => state.setPreference);
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  const mutedText = useThemeColor({}, "textMuted");
  const pressedBackground = useThemeColor({}, "muted");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const jobs = useOpenInspections("all", confirmDeactivate);
  const account = usePaymentAccount();
  const paidUntil = activeSubscription(account.data?.subscription)?.paidUntilUtc;
  const { data: member, isLoading: memberLoading } = useMyMember();
  const type = member?.userTypeCode;
  const { data: profile } = useMyProfile();
  const fullName = profile ? `${profile.firstName} ${profile.lastName}` : null;
  const deactivate = useDeactivateMyAccount();
  const showToast = useToastStore((state) => state.showToast);

  // Guide 03: self-deactivation revokes every session server-side; then clear
  // this device's session and caches through the normal sign-out path.
  const deactivateAccount = () =>
    deactivate.mutate(undefined, {
      onSuccess: async () => {
        setConfirmDeactivate(false);
        showToast("Your account has been deactivated.", "success");
        await logoutAndGoToLogin();
      },
    });

  const logOut = async () => {
    setLoggingOut(true);
    try {
      await logoutAndGoToLogin();
    } finally {
      setLoggingOut(false);
      setConfirmLogout(false);
    }
  };

  return (
    <Screen title="Account">
      {/* You: the profile opens from here, not from a row further down. */}
      <Pressable
        onPress={canViewOwnProfile(user) ? () => router.push("/(dashboard)/(menu)/profile") : undefined}
        disabled={!canViewOwnProfile(user)}
        accessibilityRole={canViewOwnProfile(user) ? "button" : undefined}
        accessibilityLabel={canViewOwnProfile(user) ? `My profile, ${fullName ?? user?.email ?? ""}` : undefined}
        style={({ pressed }) => [styles.profile, Shadow.card, { backgroundColor: pressed ? pressedBackground : surface, borderColor: border }]}
      >
        <Avatar name={fullName ?? user?.email} uri={profile?.pictureUrl} size={56} />
        <View style={styles.profileText}>
          <ThemedText type="headline" numberOfLines={1}>{fullName ?? user?.email ?? "Signed in"}</ThemedText>
          <ThemedText type="caption" tone="muted">
            {member ? `${member.userTypeDisplayName ?? "Member"} · Membership ID ${member.membershipId}` : memberLoading ? "Loading…" : user?.roles.length ? user.roles.join(", ") : "Member"}
          </ThemedText>
          {canViewOwnProfile(user) ? <ThemedText type="label" tone="tint">View my profile</ThemedText> : null}
        </View>
        {canViewOwnProfile(user) ? <Ionicons name="chevron-forward" size={18} color={mutedText} /> : null}
      </Pressable>

      {canViewPayments(user) ? (
        <ListSection title="Plan and payments">
          <ListRow icon="ribbon-outline" title="Your plan" subtitle={planStatusText(account.data) ?? "See plans and prices"}
            onPress={() => router.push("/(dashboard)/(menu)/billing")} />
          <ListRow icon="card-outline" title="Payment cards" subtitle="Bank cards you pay with"
            onPress={() => router.push("/(dashboard)/(menu)/payment-cards")} />
          <ListRow icon="receipt-outline" title="Payment history" subtitle="Receipts, refunds and free credits"
            onPress={() => router.push("/(dashboard)/(menu)/billing-history")} />
          <ListRow icon="help-circle-outline" title="Where to pay" subtitle="What costs money, and where you pay it"
            onPress={() => router.push("/(dashboard)/(menu)/where-to-pay")} />
        </ListSection>
      ) : null}

      {canViewOwnBusiness(user, type) || canViewOwnServices(user, type) || canUseMembershipCards(user, type) ? (
        <ListSection title="Business">
          {canViewOwnBusiness(user, type) ? (
            <ListRow icon="storefront-outline" title="My business" subtitle="Name, ABN, address and picture"
              onPress={() => router.push("/(dashboard)/(menu)/business")} />
          ) : null}
          {canViewOwnServices(user, type) ? (
            <ListRow icon="construct-outline" title="My services" subtitle="What customers find when they search"
              onPress={() => router.push("/(dashboard)/(menu)/my-services")} />
          ) : null}
          {canUseMyPrices(user, type) ? (
            <ListRow icon="pricetags-outline" title="My prices" subtitle="What you charge for common jobs"
              onPress={() => router.push("/(dashboard)/(menu)/prices")} />
          ) : null}
          {canViewEmployees(user, type) ? (
            <ListRow icon="people-outline" title="Employees" subtitle="Workers you assign to inspections"
              onPress={() => router.push("/(dashboard)/(menu)/employees")} />
          ) : null}
          {canUseMembershipCards(user, type) ? (
            <ListRow icon="id-card-outline" title="ID cards" subtitle="Printed membership cards for you and your team"
              onPress={() => router.push("/(dashboard)/(menu)/cards")} />
          ) : null}
          {canViewOwnServices(user, type) && canViewInspections(user) ? (
            <ListRow icon="star-outline" title="Reviews" subtitle="Ratings and comments from your customers"
              onPress={() => router.push("/(dashboard)/(menu)/reviews")} />
          ) : null}
        </ListSection>
      ) : null}

      {/* Everyone with access sees the shared price guide; only tradespeople have My prices. */}
      {canViewClients(user) || canViewPriceCatalogue(user) ? (
        <ListSection title="People and prices">
          {canViewMyClients(user, type) ? (
            <ListRow icon="people-circle-outline" title="My clients" subtitle="Customers your business has worked for"
              onPress={() => router.push("/(dashboard)/(menu)/clients")} />
          ) : null}
          {canViewClients(user) ? (
            <ListRow icon="hammer-outline" title="My traders" subtitle="Tradespeople who have worked for you"
              onPress={() => router.push("/(dashboard)/(menu)/providers")} />
          ) : null}
          {canViewPriceCatalogue(user) ? (
            <ListRow icon="pricetag-outline" title="Price guide" subtitle="Typical prices for common jobs"
              onPress={() => router.push("/(dashboard)/(menu)/price-guide")} />
          ) : null}
        </ListSection>
      ) : null}

      <ListSection title="Settings">
        <ListRow icon="key-outline" title="Email and password" subtitle={user?.email ? `You sign in with ${user.email}` : "How you sign in"}
          onPress={() => router.push("/(dashboard)/(menu)/changeEmailPassword")} />
        <ListRow icon="notifications-outline" title="Notifications" subtitle="Alerts on this phone"
          onPress={() => router.push("/(dashboard)/(menu)/notifications")} />
        <View style={styles.appearance}>
          <ThemedText type="defaultSemiBold">Appearance</ThemedText>
          <SegmentedControl options={THEME_OPTIONS} value={themePreference} onChange={setThemePreference} />
        </View>
      </ListSection>

      <ListSection title="Help">
        {canViewSupport(user) ? (
          <ListRow icon="chatbubbles-outline" title="Support" subtitle="Ask our team a question"
            onPress={() => router.push("/(dashboard)/(menu)/support")} />
        ) : null}
        <ListRow icon="bug-outline" title="Report a problem" subtitle="Tell us about an error in the app"
          onPress={() => router.push("/(dashboard)/(menu)/report-problem")} />
        {canViewAnnouncements(user) ? (
          <ListRow icon="megaphone-outline" title="Announcements" subtitle="News from our team"
            onPress={() => router.push("/(dashboard)/(menu)/announcements")} />
        ) : null}
      </ListSection>

      <ListSection>
        <ListRow icon="log-out-outline" title="Log out" onPress={() => setConfirmLogout(true)} />
      </ListSection>

      {/* Apart from Log out, so neither is tapped by mistake. */}
      <ListSection title="Close your account">
        {canDeactivateOwnAccount(user) ? (
          <ListRow icon="person-remove-outline" title="Deactivate account" subtitle="Stops your access and keeps your data" destructive onPress={() => setConfirmDeactivate(true)} />
        ) : null}
        <DeleteAccountRow />
      </ListSection>

      <ThemedText type="footnote" tone="muted" style={styles.version}>
        AUETE {Constants.expoConfig?.version ?? ""}
      </ThemedText>

      <ConfirmModal
        visible={confirmLogout}
        icon="log-out-outline"
        tone="danger"
        title="Log out?"
        message="You'll need to sign in again to use your account on this device."
        confirmLabel="Log out"
        isLoading={loggingOut}
        onConfirm={logOut}
        onCancel={() => setConfirmLogout(false)}
      />

      <ConfirmModal
        visible={confirmDeactivate}
        icon="person-remove-outline"
        tone="danger"
        title="Deactivate your account?"
        message="You'll be signed out on every device and can't sign in again. Your data is kept, not deleted; to have it deleted, use Delete account and data instead. Only our team can reactivate your account."
        confirmLabel="Deactivate"
        customContent={
          <>
            {paidUntil ? <Notice tone="warning" message={`Your plan is paid until ${new Date(paidUntil).toLocaleDateString()}. That time keeps running while your account is deactivated.`} style={styles.planNote} /> : null}
            {canViewInspections(user) ? <OpenJobsNotice ready={jobs.ready} failed={jobs.failed} message={openJobsWarning("account", jobs.inspections, user?.id)} /> : null}
          </>
        }
        confirmDisabled={canViewInspections(user) && !jobs.ready && !jobs.failed}
        isLoading={deactivate.isPending}
        onConfirm={deactivateAccount}
        onCancel={() => setConfirmDeactivate(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.xl,
  },
  profileText: { flex: 1, gap: Spacing.xxs },
  planNote: { marginBottom: Spacing.md },
  appearance: { padding: Spacing.lg, gap: Spacing.md },
  version: { textAlign: "center", marginTop: Spacing.sm },
});
