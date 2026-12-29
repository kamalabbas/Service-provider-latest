import type { Employee } from "@/interfaces/employee.interface";
import type { CreateInspectionRequest, Inspection, InspectionStatus } from "@/interfaces/inspection.interface";
import type { Profile } from "@/interfaces/profile.interface";
import type { User } from "@/interfaces/user.interface";
import { can } from "@/utility/access";
import * as yup from "yup";

export const STATUS_LABELS: Record<InspectionStatus, string> = {
  pending: "Pending",
  accepted: "Accepted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
  rated: "Rated",
};

/** Finished records can be hidden from (and restored to) this member's list. */
export const HIDEABLE_STATUSES: readonly InspectionStatus[] = ["completed", "rated", "rejected", "cancelled"];

export type InspectionRole = "requester" | "provider";

/** Decided by account IDs (JWT sub is a string), never by names or snapshots. */
export function inspectionRole(inspection: Pick<Inspection, "requesterUserId" | "providerUserId">, userId: string | null | undefined): InspectionRole | null {
  if (!userId) return null;
  if (String(inspection.requesterUserId) === userId) return "requester";
  if (String(inspection.providerUserId) === userId) return "provider";
  return null;
}

/** A status for one participant: says who has to act, where "Pending" wouldn't. */
export function inspectionStatusText(status: InspectionStatus, role: InspectionRole | null): string {
  if (status === "pending" && role === "provider") return "Needs your answer";
  if (status === "pending" && role === "requester") return "Waiting for the provider";
  if (status === "completed" && role === "requester") return "Completed, ready to rate";
  return STATUS_LABELS[status] ?? status;
}

export interface InspectionActions {
  accept: boolean;
  reject: boolean;
  cancel: boolean;
  issueCode: boolean;
  complete: boolean;
  assignWorker: boolean;
  rate: boolean;
  hide: boolean;
  restore: boolean;
}

/**
 * The guide's state/action matrix. Permission never substitutes for being the
 * right participant; the server still decides.
 */
export function inspectionActions(
  inspection: Pick<Inspection, "status" | "isHidden" | "requesterUserId" | "providerUserId"> & Partial<Pick<Inspection, "canCancel" | "scheduledAtUtc">>,
  user: User | null | undefined,
  now = Date.now(),
): InspectionActions {
  const role = inspectionRole(inspection, user?.id);
  const manage = can(user, ["inspections.manage"]);
  const remove = can(user, ["inspections.delete"]);
  const { status } = inspection;
  const provider = role === "provider";
  const requester = role === "requester";
  const hideable = role !== null && HIDEABLE_STATUSES.includes(status);
  return {
    accept: provider && status === "pending" && manage,
    reject: provider && status === "pending" && remove,
    // Guide 21: members can't cancel at or after the scheduled time (only SuperAdmin can then);
    // the server's canCancel has the final say.
    cancel: role !== null && remove && inspection.canCancel !== false &&
      (status === "pending" || (status === "accepted" && !isAtOrPastSchedule(inspection.scheduledAtUtc, now))),
    issueCode: requester && status === "accepted" && manage,
    complete: provider && status === "accepted" && manage,
    assignWorker: provider && status === "accepted" && manage,
    rate: requester && status === "completed" && manage,
    hide: hideable && !inspection.isHidden && remove,
    restore: hideable && inspection.isHidden && manage,
  };
}

/** True once the appointment time has arrived; unscheduled visits never are. */
export const isAtOrPastSchedule = (scheduledAtUtc: string | null | undefined, now = Date.now()) =>
  !!scheduledAtUtc && Date.parse(scheduledAtUtc) <= now;

/** Explains a missing Cancel button on an accepted inspection after its scheduled time. */
export const lateCancelNote = (inspection: Pick<Inspection, "status" | "scheduledAtUtc">, now = Date.now()) =>
  inspection.status === "accepted" && isAtOrPastSchedule(inspection.scheduledAtUtc, now)
    ? "The scheduled time has passed, so this can no longer be cancelled here. Contact support if you need it cancelled."
    : null;

/** Active roster workers whose occupation matches the inspected service. */
export const matchingEmployees = (employees: readonly Employee[], occupationCode: string) =>
  employees.filter((employee) => !employee.archivedAtUtc && employee.occupationCode === occupationCode);

/** Visits have no set length, so two starts this close together count as a clash. */
export const WORKER_CLASH_MS = 2 * 60 * 60 * 1000;

/** Another accepted visit for the same worker around that time, nearest first; advisory only. */
export function workerClash<T extends Pick<Inspection, "id" | "status" | "scheduledAtUtc" | "assignedEmployee">>(
  inspections: readonly T[], employeeId: number | null, at: Date | string | null | undefined, exceptId: number,
): T | null {
  const start = at instanceof Date ? at.getTime() : Date.parse(at ?? "");
  if (employeeId === null || !Number.isFinite(start)) return null;
  const gap = (inspection: T) => Math.abs(Date.parse(inspection.scheduledAtUtc!) - start);
  return inspections
    .filter((inspection) => inspection.id !== exceptId && inspection.status === "accepted" && inspection.assignedEmployee?.id === employeeId &&
      !!inspection.scheduledAtUtc && gap(inspection) < WORKER_CLASH_MS)
    .sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What deleting a listing or business, or deactivating the account, does to open jobs; null when there are none. */
export function openJobsWarning(
  kind: "service" | "business" | "account",
  inspections: readonly Pick<Inspection, "status" | "requesterUserId" | "providerUserId">[],
  userId: string | null | undefined,
): string | null {
  const count = (role: InspectionRole, ...statuses: InspectionStatus[]) =>
    inspections.filter((inspection) => inspectionRole(inspection, userId) === role && statuses.includes(inspection.status)).length;
  const waiting = count("provider", "pending");
  const booked = count("provider", "accepted");
  const requested = kind === "account" ? count("requester", "pending", "accepted") : 0;
  const parts: string[] = [];
  if (waiting) {
    parts.push(`${counted(waiting, "customer is", "customers are")} waiting for your answer. You can't accept them after this. Accept them first, or reject them so their booking fee is refunded.`);
  }
  if (booked) {
    parts.push(`${counted(booked, "accepted visit is", "accepted visits are")} not finished. ${kind === "account"
      ? "You can't complete or cancel them once you're signed out."
      : "They stay in Inspections, and you still need to complete or cancel them."}`);
  }
  if (requested) {
    parts.push(`You have ${counted(requested, "open inspection request", "open inspection requests")} of your own. Cancel before the visit if you want your booking fee back.`);
  }
  return parts.length ? parts.join("\n\n") : null;
}

/** Appointments must be in the future. */
export const isFutureAppointment = (value: Date | null | undefined, now = Date.now()) =>
  !!value && Number.isFinite(value.getTime()) && value.getTime() > now;

/** Whole seconds left before the completion code expires (never negative). */
export const secondsUntil = (expiresAtUtc: string, now = Date.now()) =>
  Math.max(0, Math.ceil((Date.parse(expiresAtUtc) - now) / 1000));

// The completion QR carries the same six-digit code plus the inspection, so a code from another
// job is caught before it uses up one of the five attempts. It means nothing outside the app.
const QR_PREFIX = "sp-complete:1:";

export const completionQrValue = (inspectionId: number, code: string) => `${QR_PREFIX}${inspectionId}:${code}`;

export type CompletionQrResult = { code: string } | { error: "not_ours" | "other_inspection" };

export function parseCompletionQr(data: string, inspectionId: number): CompletionQrResult {
  const match = new RegExp(`^${QR_PREFIX}(\\d+):(\\d{6})$`).exec(data.trim());
  if (!match) return { error: "not_ours" };
  if (Number(match[1]) !== inspectionId) return { error: "other_inspection" };
  return { code: match[2] };
}

export const formatCountdown = (seconds: number) =>`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export interface InspectionRequestFormValues {
  streetAddress: string;
  suburb: string;
  regionCode: string;
  postalCode: string;
  note: string;
}

export const INSPECTION_REQUEST_FIELDS = ["streetAddress", "suburb", "regionCode", "postalCode", "note"] as const satisfies readonly (keyof InspectionRequestFormValues)[];

/** Prefilled from the requester's profile address; the discovery location is not the visit address. */
export const inspectionRequestValues = (profile?: Profile | null): InspectionRequestFormValues => ({
  streetAddress: profile?.streetAddress ?? "",
  suburb: profile?.suburb ?? "",
  regionCode: profile?.regionCode ?? "",
  postalCode: profile?.postalCode ?? "",
  note: "",
});

const required = (label: string, max: number) => yup.string().trim().required(`Enter ${label}`).max(max, `Use at most ${max} characters`);

export const inspectionRequestSchema: yup.ObjectSchema<InspectionRequestFormValues> = yup.object({
  streetAddress: required("the street address", 255),
  suburb: required("the suburb", 100),
  regionCode: yup.string().required("Choose a state or territory"),
  postalCode: required("the postcode", 20),
  note: yup.string().trim().max(2000, "Use at most 2000 characters").defined(),
});

export const toCreateInspectionRequest = (serviceId: number, values: InspectionRequestFormValues): CreateInspectionRequest => ({
  serviceId,
  streetAddress: values.streetAddress.trim(),
  suburb: values.suburb.trim(),
  regionCode: values.regionCode,
  postalCode: values.postalCode.trim(),
  note: values.note.trim() || null,
});

/** Badge colors for list cards. */
export const STATUS_TONES: Record<InspectionStatus, "info" | "success" | "warning" | "danger" | "neutral"> = {
  pending: "warning",
  accepted: "info",
  rejected: "danger",
  cancelled: "neutral",
  completed: "success",
  rated: "success",
};
