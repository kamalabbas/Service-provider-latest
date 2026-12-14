import type { InspectionSide } from "@/interfaces/inspection.interface";
import { useMyInspections } from "./useInspections";
import { useAllPages } from "./useAllPages";

/**
 * Every pending and accepted inspection on one side, all pages loaded and fresh: used to warn
 * before something that would strand them. Nothing loads until `enabled`.
 */
export function useOpenInspections(side: InspectionSide, enabled = true) {
  const pending = useMyInspections({ side, status: "pending" }, enabled);
  const accepted = useMyInspections({ side, status: "accepted" }, enabled);
  const pendingPages = useAllPages(pending);
  const acceptedPages = useAllPages(accepted);
  return {
    inspections: [...(pending.data ?? []), ...(accepted.data ?? [])],
    ready: pendingPages.ready && acceptedPages.ready && !pending.isRefetching && !accepted.isRefetching,
    failed: pendingPages.failed || acceptedPages.failed,
  };
}
