import { DateTimeInput } from "@/components/form/DateTimeInput";
import { FormInput } from "@/components/form/FormInput";
import { SelectInput } from "@/components/form/SelectInput";
import { ThemedText } from "@/components/ThemedText";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Notice } from "@/components/ui/Notice";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { Colors } from "@/constants/Colors";
import { Radius, Shadow, Spacing, Typography } from "@/constants/Theme";
import { useMyEmployees } from "@/hooks/useEmployees";
import { useOpenInspections } from "@/hooks/useOpenInspections";
import { useThemeColor } from "@/hooks/useThemeColor";
import { AcceptInspectionRequest, Inspection, InspectionCompletionCode, InspectionResponse, InspectionCompletionCodeResponse, RateInspectionRequest } from "@/interfaces/inspection.interface";
import { formatLocalTimestamp } from "@/utility/apiValues";
import { employeeName } from "@/utility/employeeForm";
import { workerClash, completionQrValue, formatCountdown, isFutureAppointment, matchingEmployees, parseCompletionQr, secondsUntil } from "@/utility/inspectionRules";
import Ionicons from "@expo/vector-icons/Ionicons";
import { UseMutationResult } from "@tanstack/react-query";
import { PropsWithChildren, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { QrScannerModal } from "./QrScannerModal";

// The QR is always dark on white: scanners read inverted (dark mode) codes poorly.
const QR_DARK = Colors.light.text;
const QR_LIGHT = Colors.light.surface;
const QR_SIZE = 220;

type Mutation<TVariables> = UseMutationResult<InspectionResponse, Error, TVariables>;
const NO_WORKER = "";

export function Panel({ title, children }: PropsWithChildren<{ title: string }>) {
  const surface = useThemeColor({}, "surface");
  const border = useThemeColor({}, "separatorColor");
  return (
    <View style={[styles.panel, Shadow.card, { backgroundColor: surface, borderColor: border }]}>
      <ThemedText type="headline" style={styles.panelTitle}>{title}</ThemedText>
      {children}
    </View>
  );
}

/** Active roster workers matching the service occupation; the server re-checks the business. */
function useWorkerOptions(occupationCode: string) {
  const employees = useMyEmployees({}, 100);
  const options = matchingEmployees(employees.data ?? [], occupationCode).map((employee) => ({
    label: employee.positionName ? `${employeeName(employee)} · ${employee.positionName}` : employeeName(employee),
    value: String(employee.id),
  }));
  return { options: [{ label: "No worker yet", value: NO_WORKER }, ...options], loading: employees.isLoading, count: options.length };
}

/** Warns when the chosen worker already has a visit around that time. It doesn't block: they may manage both. */
function WorkerClashNotice({ inspection, worker, at }: { inspection: Inspection; worker: string; at: Date | string | null | undefined }) {
  const jobs = useOpenInspections("provider", !!worker && !!at);
  const clash = workerClash(jobs.inspections, worker ? Number(worker) : null, at, inspection.id);
  return clash ? (
    <Notice tone="warning" style={styles.note}
      message={`${clash.assignedEmployee?.name ?? "This worker"} already has a visit at ${formatLocalTimestamp(clash.scheduledAtUtc!)} (${clash.serviceTitle}). Choose someone else or another time if they can't do both.`} />
  ) : null;
}

// Provider, pending: accept with a future appointment and an optional matching worker.
export function AcceptPanel({ inspection, mutation }: { inspection: Inspection; mutation: Mutation<AcceptInspectionRequest> }) {
  const [when, setWhen] = useState<Date | null>(null);
  const [worker, setWorker] = useState(NO_WORKER);
  const [error, setError] = useState<string>();
  const workers = useWorkerOptions(inspection.occupationCode);

  const accept = () => {
    if (!isFutureAppointment(when)) return setError("Choose a future date and time.");
    setError(undefined);
    mutation.mutate({ scheduledAt: when!.toISOString(), employeeId: worker ? Number(worker) : null });
  };

  return (
    <Panel title="Accept this request">
      <DateTimeInput label="Appointment" value={when} onChange={setWhen} minimumDate={new Date()} error={error} />
      <SelectInput label="Worker (optional)" value={worker} onChange={setWorker} options={workers.options} loading={workers.loading} />
      {workers.count === 0 && !workers.loading ? (
        <ThemedText type="footnote" tone="muted" style={styles.note}>No active employees match {inspection.occupationName}. You can assign one later.</ThemedText>
      ) : null}
      <WorkerClashNotice inspection={inspection} worker={worker} at={when} />
      <PrimaryButton title={mutation.isPending ? "Accepting..." : "Accept"} leftIcon="checkmark-circle-outline" onPress={accept} loading={mutation.isPending} disabled={mutation.isPending} />
    </Panel>
  );
}

// Provider, accepted: assign, replace or clear the worker.
export function WorkerPanel({ inspection, mutation }: { inspection: Inspection; mutation: Mutation<number | null> }) {
  const current = inspection.assignedEmployee ? String(inspection.assignedEmployee.id) : NO_WORKER;
  const [worker, setWorker] = useState(current);
  const workers = useWorkerOptions(inspection.occupationCode);
  return (
    <Panel title="Assigned worker">
      <SelectInput label="Worker" value={worker} onChange={setWorker} options={workers.options} loading={workers.loading} />
      <WorkerClashNotice inspection={inspection} worker={worker} at={inspection.scheduledAtUtc} />
      <PrimaryButton
        title={mutation.isPending ? "Saving..." : worker ? "Save worker" : "Clear worker"}
        variant="secondary"
        onPress={() => mutation.mutate(worker ? Number(worker) : null)}
        loading={mutation.isPending}
        disabled={mutation.isPending || worker === current}
      />
    </Panel>
  );
}

// Requester, accepted: the six-digit code exists only in this component's state.
export function CompletionCodePanel({ inspectionId, mutation }: { inspectionId: number; mutation: UseMutationResult<InspectionCompletionCodeResponse, Error, void> }) {
  const [code, setCode] = useState<InspectionCompletionCode | null>(null);
  const [seconds, setSeconds] = useState(0);
  const tint = useThemeColor({}, "tint");

  useEffect(() => {
    if (!code) return;
    const tick = () => {
      const left = secondsUntil(code.expiresAtUtc);
      setSeconds(left);
      if (left === 0) setCode(null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [code]);

  const issue = () => mutation.mutate(undefined, { onSuccess: (response) => setCode(response.data ?? null) });

  return (
    <Panel title="Completion code">
      <ThemedText type="caption" tone="muted" style={styles.note}>
        {"When the inspection is done, let the provider scan this code, or read them the 6 digits. It lasts 10 minutes and works once. Completing isn't a payment confirmation."}
      </ThemedText>
      {code ? (
        <View style={styles.code}>
          <View style={styles.qr} accessible accessibilityLabel="Completion QR code">
            <QRCode value={completionQrValue(inspectionId, code.code)} size={QR_SIZE} color={QR_DARK} backgroundColor={QR_LIGHT} ecl="M" />
          </View>
          <ThemedText type="footnote" tone="muted">{"Can't scan? Read out the code:"}</ThemedText>
          <Text style={[styles.codeText, { color: tint }]} accessibilityLabel={`Code ${code.code.split("").join(" ")}`} selectable={false}>{code.code}</Text>
          <ThemedText type="caption" tone="muted">Expires in {formatCountdown(seconds)}</ThemedText>
        </View>
      ) : null}
      <PrimaryButton
        title={mutation.isPending ? "Getting code..." : code ? "Get a new code" : "Show completion code"}
        variant={code ? "secondary" : "primary"}
        leftIcon="key-outline"
        onPress={issue}
        loading={mutation.isPending}
        disabled={mutation.isPending}
      />
      {code ? <ThemedText type="footnote" tone="muted" style={styles.note}>A new code replaces this one. You can request one a minute after the last.</ThemedText> : null}
    </Panel>
  );
}

// Provider, accepted: enter the code the customer shows. Wrong attempts count; five exhaust it.
export function CompletePanel({ inspectionId, mutation }: { inspectionId: number; mutation: Mutation<string> }) {
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [typing, setTyping] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const complete = (value: string) => mutation.mutate(value, { onSettled: () => setCode("") });

  // A good scan completes straight away; a wrong QR is refused here, before it costs an attempt.
  const onScanned = (data: string) => {
    const result = parseCompletionQr(data, inspectionId);
    if ("error" in result) {
      const message = result.error === "other_inspection"
        ? "This code is for a different inspection. Ask the customer to open this job."
        : "That isn't a completion code. Ask the customer to tap Show completion code.";
      setScanError(message);
      return message;
    }
    setScanError(null);
    setScanning(false);
    complete(result.code);
    return null;
  };

  return (
    <Panel title="Complete the inspection">
      <ThemedText type="caption" tone="muted" style={styles.note}>
        {"Ask the customer to open this request and tap Show completion code, then scan it."}
      </ThemedText>
      <PrimaryButton
        title={mutation.isPending ? "Completing..." : "Scan QR code"}
        leftIcon="qr-code-outline"
        onPress={() => { setScanError(null); setScanning(true); }}
        loading={mutation.isPending && !typing}
        disabled={mutation.isPending}
      />
      {typing ? (
        <View style={styles.typed}>
          <FormInput
            label="Customer's completion code"
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6 digits"
            helperText="The 6 digits under the customer's QR code. Wrong codes count towards a limit of five."
          />
          <PrimaryButton
            title={mutation.isPending ? "Completing..." : "Mark as completed"}
            variant="secondary"
            leftIcon="checkmark-done-outline"
            onPress={() => complete(code)}
            loading={mutation.isPending}
            disabled={mutation.isPending || code.length !== 6}
          />
        </View>
      ) : (
        <PrimaryButton title="Type the code instead" variant="ghost" leftIcon="keypad-outline" onPress={() => setTyping(true)} style={styles.typeLink} />
      )}
      <QrScannerModal
        visible={scanning}
        onScanned={onScanned}
        message={scanError}
        onClose={() => { setScanning(false); setTyping(true); }}
      />
    </Panel>
  );
}

// Requester, completed: rate once, 1–5 with an optional note.
export function RatingPanel({ mutation }: { mutation: Mutation<RateInspectionRequest> }) {
  const [score, setScore] = useState(0);
  const [note, setNote] = useState("");
  const star = useThemeColor({}, "warning");
  const muted = useThemeColor({}, "textMuted");
  return (
    <Panel title="Rate this inspection">
      <View style={styles.stars} accessibilityRole="adjustable" accessibilityValue={{ min: 1, max: 5, now: score }}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Pressable key={value} onPress={() => setScore(value)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${value} star${value > 1 ? "s" : ""}`}>
            <Ionicons name={value <= score ? "star" : "star-outline"} size={34} color={value <= score ? star : muted} />
          </Pressable>
        ))}
      </View>
      <FormInput label="Comment (optional)" value={note} onChangeText={setNote} multiline maxLength={2000} />
      <ThemedText type="footnote" tone="muted" style={styles.note}>{"You can rate once. It can't be changed later."}</ThemedText>
      <PrimaryButton
        title={mutation.isPending ? "Sending..." : "Submit rating"}
        onPress={() => mutation.mutate({ score, note })}
        loading={mutation.isPending}
        disabled={mutation.isPending || score === 0}
      />
    </Panel>
  );
}

/** Reject or cancel with an optional reason. */
export function ReasonModal({ visible, title, message, confirmLabel, isLoading, onConfirm, onCancel }: {
  visible: boolean; title: string; message: string; confirmLabel: string; isLoading: boolean;
  onConfirm: (reason: string) => void; onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  // Clear the reason each time the dialog opens (state adjusted during render, not in an effect).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setReason("");
  }
  return (
    <ConfirmModal
      visible={visible}
      icon="close-circle-outline"
      tone="danger"
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      isLoading={isLoading}
      onConfirm={() => onConfirm(reason)}
      onCancel={onCancel}
      customContent={<FormInput label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={2000} multiline />}
    />
  );
}

const styles = StyleSheet.create({
  panel: { padding: Spacing.lg, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, marginBottom: Spacing.xl },
  panelTitle: { marginBottom: Spacing.md },
  note: { marginBottom: Spacing.md },
  code: { alignItems: "center", gap: Spacing.xs, marginBottom: Spacing.lg },
  qr: { padding: Spacing.md, borderRadius: Radius.md, backgroundColor: QR_LIGHT, marginBottom: Spacing.sm },
  typed: { marginTop: Spacing.lg },
  typeLink: { marginTop: Spacing.sm },
  codeText: { ...Typography.display, letterSpacing: 8, fontVariant: ["tabular-nums"] },
  stars: { flexDirection: "row", justifyContent: "center", gap: Spacing.md, marginBottom: Spacing.lg },
});
