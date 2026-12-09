import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Android draws edge to edge, so the status bar (time, battery) is see-through. On pages without
 * a stack header this solid strip sits on top of the scroll view, so content scrolls under it
 * instead of showing behind the status icons.
 */
export function StatusBarBackdrop({ color }: { color: string }) {
  const insets = useSafeAreaInsets();
  if (insets.top <= 0) return null;
  return <View pointerEvents="none" style={[styles.backdrop, { height: insets.top, backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, elevation: 10 },
});
