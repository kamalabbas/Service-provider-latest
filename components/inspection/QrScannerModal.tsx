import { ThemedText } from "@/components/ThemedText";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Layout, Radius, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Props = {
  visible: boolean;
  /** Called once per scan; return an error to show and keep scanning, or null to close. */
  onScanned: (data: string) => string | null;
  onClose: () => void;
  message?: string | null;
};

// Full-screen camera that reads QR codes only. Typing the code stays available on the panel.
export function QrScannerModal({ visible, onScanned, onClose, message }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const insets = useSafeAreaInsets();
  const background = useThemeColor({}, "background");
  const tint = useThemeColor({}, "tint");
  // A camera reports the same code many times a second; handle one scan at a time.
  const busy = useRef(false);

  const handle = ({ data }: { data: string }) => {
    if (busy.current) return;
    busy.current = true;
    const error = onScanned(data);
    // Let the member move the phone away before the next read.
    setTimeout(() => { busy.current = false; }, error ? 1500 : 0);
  };

  const granted = permission?.granted;
  const blocked = permission && !permission.granted && !permission.canAskAgain;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onShow={() => { busy.current = false; }}>
      <View style={[styles.container, { backgroundColor: background, paddingTop: insets.top + Spacing.lg, paddingBottom: insets.bottom + Spacing.lg }]}>
        <ThemedText type="title" style={styles.title}>Scan the completion code</ThemedText>
        <ThemedText tone="muted" style={styles.subtitle}>{"Point the camera at the QR code on the customer's phone."}</ThemedText>

        {granted ? (
          <View style={[styles.frame, { borderColor: tint }]}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={visible ? handle : undefined}
            />
          </View>
        ) : (
          <View style={styles.permission}>
            <ThemedText style={styles.subtitle}>
              {blocked
                ? "Camera access is off for this app. Turn it on in your phone's settings, or type the code instead."
                : "Allow camera access to scan the code."}
            </ThemedText>
            <PrimaryButton
              title={blocked ? "Open settings" : "Allow camera"}
              leftIcon="camera-outline"
              onPress={blocked ? () => Linking.openSettings() : requestPermission}
            />
          </View>
        )}

        {message ? <ThemedText tone="error" style={styles.subtitle}>{message}</ThemedText> : null}

        <PrimaryButton title="Type the code instead" variant="secondary" leftIcon="keypad-outline" onPress={onClose} style={styles.close} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: Layout.screenPadding, gap: Spacing.lg },
  title: { textAlign: "center" },
  subtitle: { textAlign: "center" },
  frame: { aspectRatio: 1, width: "100%", borderRadius: Radius.xl, borderWidth: 3, overflow: "hidden", alignSelf: "center", maxWidth: Layout.maxContentWidth },
  permission: { flex: 1, justifyContent: "center", gap: Spacing.lg },
  close: { marginTop: "auto" },
});
