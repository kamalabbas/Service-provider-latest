import { useToastStore } from "@/stores/toastStore";
import { Linking, Platform } from "react-native";

const open = async (url: string, failed: string) => {
  try { await Linking.openURL(url); } catch { useToastStore.getState().showToast(failed, "error"); }
};

/** Opens the phone's dialler with the number filled in. */
export const callPhone = (phone: string) => open(`tel:${phone.replace(/[^\d+]/g, "")}`, "This phone can't make calls.");

export const sendEmail = (email: string) => open(`mailto:${encodeURIComponent(email)}`, "No email app was found.");

/** Opens the address in the phone's own maps app. */
export const openMap = (address: string) =>
  open(`${Platform.OS === "ios" ? "maps:0,0" : "geo:0,0"}?q=${encodeURIComponent(address)}`, "No maps app was found.");
