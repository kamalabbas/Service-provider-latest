import { canManageOwnBusiness, canManageOwnServices, canViewOwnProfile, canViewPayments } from "@/utility/access";
import { hiddenListings, visibilityStep } from "@/utility/serviceForm";
import { useBusinessAccess, useMyBusiness } from "./useBusiness";
import { usePaymentAccount } from "./usePayments";
import { useMyProfile } from "./useProfile";
import { useMyServices } from "./useServices";

/**
 * Whether customers can find this trader, and if not, what to do next. `known` is false for
 * members who don't list services, and until everything it depends on has loaded.
 */
export function useSearchVisibility() {
  const { user, userTypeCode } = useBusinessAccess();
  const business = useMyBusiness();
  const services = useMyServices(!!business.data);
  const account = usePaymentAccount();
  const profile = useMyProfile();

  const hasBusiness = !!business.data;
  const loaded = business.isSuccess && (!hasBusiness || services.isSuccess) &&
    (account.isSuccess || !canViewPayments(user)) && (!profile.isLoading || !canViewOwnProfile(user));
  const list = hasBusiness ? services.data ?? [] : [];
  const profileCodes = profile.data?.occupations.map((item) => item.occupationCode) ?? null;
  const step = visibilityStep({
    hasBusiness,
    services: list,
    profileCodes,
    // Guide 21: listings are discoverable only with the Provider plan's verified benefit.
    subscribed: account.data?.hasProviderVisibility === true || !canViewPayments(user),
  });
  return {
    known: canManageOwnServices(user, userTypeCode) && loaded,
    step,
    canAddBusiness: canManageOwnBusiness(user, userTypeCode),
    hiddenIds: hiddenListings(list, profileCodes).map((service) => service.id),
  };
}
