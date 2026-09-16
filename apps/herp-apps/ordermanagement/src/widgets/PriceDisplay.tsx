import type { DisplayWidgetProps } from "herp-widget";
import type { PriceDocument } from "../pricing/types.js";
import { PriceSummary } from "./PriceInput.js";

/** The frozen price of a position in a Display, a table cell or a timeline. */
export default function PriceDisplay(props: DisplayWidgetProps<PriceDocument | null>) {
    return <PriceSummary price={props.value} />;
}
