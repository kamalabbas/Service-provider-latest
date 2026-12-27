import { ListRow } from "@/components/ui/ListSection";
import { useToastStore } from "@/stores/toastStore";
import { accountDeletionUrl } from "@/utility/accountDeletion";
import { Linking } from "react-native";

// Handoff 30: opens the public deletion page in the phone's browser. The member stays signed in;
// our team reviews the verified request and deletes the account.
export function DeleteAccountRow() {
  const showToast = useToastStore((state) => state.showToast);
  const open = async () => {
    const url = accountDeletionUrl();
    try {
      if (!url) throw new Error("No deletion page is configured.");
      await Linking.openURL(url);
    } catch {
      showToast("The account deletion page couldn't be opened. Please contact support.", "error");
    }
  };
  return (
    <ListRow icon="trash-outline" title="Delete account and data" subtitle="Opens our website, where you confirm with an emailed code"
      destructive onPress={() => void open()} />
  );
}
