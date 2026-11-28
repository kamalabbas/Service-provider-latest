import { Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import { useToastStore } from "@/stores/toastStore";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";

/** Copies a value and confirms with a tick and a toast. */
export function CopyButton({ value, label = "Copied" }: { value: string; label?: string }) {
  const tint = useThemeColor({}, "tint");
  const showToast = useToastStore((state) => state.showToast);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(value);
      setCopied(true);
      showToast(label, "success");
    } catch {
      showToast("Couldn't copy. Try again.", "error");
    }
  };

  return (
    <Pressable onPress={copy} hitSlop={Spacing.sm} style={styles.button} accessibilityRole="button" accessibilityLabel={`Copy ${value}`}>
      <Ionicons name={copied ? "checkmark-circle" : "copy-outline"} size={20} color={tint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { padding: Spacing.xs },
});
