import type { DisplayWidgetProps } from "herp-widget";
import type { PriceDocument } from "../pricing/types.js";
import PriceSummary from "./PriceSummary.js";

/**
 * @file The `priceDisplay` widget: the frozen price of a position in a display, a table cell or
 * a timeline.
 */
export default function PriceDisplay(props: DisplayWidgetProps<PriceDocument | null>) {
    return <PriceSummary price={props.value} />;
}
