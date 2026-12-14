import { ThemedText } from "@/components/ThemedText";
import { Notice } from "@/components/ui/Notice";

/** In a delete or deactivate dialog: the open jobs it would affect, or that they're being checked. */
export function OpenJobsNotice({ ready, failed, message }: { ready: boolean; failed: boolean; message: string | null }) {
  if (failed) return <Notice tone="warning" message="We couldn't check for open jobs. Look in Inspections before you continue." />;
  if (!ready) return <ThemedText type="footnote" tone="muted">Checking for open jobs…</ThemedText>;
  return message ? <Notice tone="warning" message={message} /> : null;
}
