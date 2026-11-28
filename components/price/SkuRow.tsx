import { CopyButton } from "@/components/ui/CopyButton";
import { ListRow } from "@/components/ui/ListSection";

/** A price-guide item's SKU (its item code) with a Copy button. */
export function SkuRow({ code }: { code: string }) {
  return <ListRow icon="barcode-outline" title={code} subtitle="SKU" trailing={<CopyButton value={code} label="SKU copied" />} />;
}
