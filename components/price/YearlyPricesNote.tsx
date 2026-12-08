import { Notice } from "@/components/ui/Notice";
import type { StyleProp, ViewStyle } from "react-native";

export const YEARLY_PRICES_TEXT =
  "Prices are collected once a year. Each tradesperson confirms one price per item for the year, and the guide price is worked out from those yearly prices.";

/** Explains that prices are gathered once per calendar year. */
export function YearlyPricesNote({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Notice message={YEARLY_PRICES_TEXT} style={style} />;
}
