import { Radius, Shadow, Spacing } from "@/constants/Theme";
import { useThemeColor } from "@/hooks/useThemeColor";
import Ionicons from "@expo/vector-icons/Ionicons";
import React, { ComponentProps } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ThemedText } from "../ThemedText";
import { PrimaryButton } from "./PrimaryButton";

interface ConfirmModalProps {
  visible: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isLoading?: boolean;
  /** Keeps the confirm action disabled, e.g. until consent is given. */
  confirmDisabled?: boolean;
  /** danger styles the confirm action as destructive. */
  tone?: "default" | "danger";
  icon?: ComponentProps<typeof Ionicons>["name"];

  // Optional custom content inside the modal
  customContent?: React.ReactNode;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  visible,
  title = "Confirm",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  customContent,
  isLoading = false,
  confirmDisabled = false,
  tone = "default",
  icon,
}) => {
  const surface = useThemeColor({}, "surface");
  const overlay = useThemeColor({}, "overlay");
  const danger = useThemeColor({}, "error");
  const dangerSurface = useThemeColor({}, "errorSurface");
  const tint = useThemeColor({}, "tint");
  const tintSurface = useThemeColor({}, "primaryLight");

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      {/* Lift dialogs with inputs above the keyboard (the window doesn't resize edge to edge). */}
      <KeyboardAvoidingView behavior="padding" style={[styles.overlay, { backgroundColor: overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Close dialog" />

        <View style={[styles.modal, Shadow.floating, { backgroundColor: surface }]} accessibilityViewIsModal>
          {icon ? (
            <View style={[styles.iconWrap, { backgroundColor: tone === "danger" ? dangerSurface : tintSurface }]}>
              <Ionicons name={icon} size={24} color={tone === "danger" ? danger : tint} />
            </View>
          ) : null}
          <ThemedText type="headline" style={styles.title}>{title}</ThemedText>

          {/* Long warnings scroll on small phones, so the buttons always stay on screen. */}
          {message || customContent ? (
            <ScrollView style={styles.body} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled">
              {message ? <ThemedText type="callout" tone="muted" style={styles.message}>{message}</ThemedText> : null}
              {customContent ? <View style={styles.custom}>{customContent}</View> : null}
            </ScrollView>
          ) : null}

          <View style={styles.buttonRow}>
            <PrimaryButton title={cancelLabel} variant="secondary" size="md" onPress={onCancel} disabled={isLoading} style={styles.button} />
            <PrimaryButton
              title={confirmLabel}
              variant={tone === "danger" ? "danger" : "primary"}
              size="md"
              onPress={onConfirm}
              loading={isLoading}
              disabled={confirmDisabled}
              style={styles.button}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    padding: Spacing.xl,
  },
  modal: {
    padding: Spacing.xl,
    borderRadius: Radius.xl,
    alignItems: "center",
    width: "100%",
    maxWidth: 400,
    maxHeight: "90%",
    alignSelf: "center",
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.lg,
  },
  title: {
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  body: {
    width: "100%",
    flexGrow: 0,
    flexShrink: 1,
  },
  message: {
    textAlign: "center",
  },
  custom: {
    width: "100%",
    marginTop: Spacing.sm,
  },
  buttonRow: {
    flexDirection: "row",
    width: "100%",
    gap: Spacing.md,
    marginTop: Spacing.xl,
  },
  button: {
    flex: 1,
  },
});
