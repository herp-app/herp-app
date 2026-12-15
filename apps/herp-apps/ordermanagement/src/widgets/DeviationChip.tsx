import { Chip, Tooltip } from "herp-ui";
import { T } from "herp-widget";

/**
 * @file The chip for the deviation of an article's set tiers from the tiers of a provided price.
 */

/**
 * The deviation between set and provided tiers as a chip: red below zero (sold below the provided
 * price), green at zero, yellow above (sold above it). Explained on hover.
 */
export default function DeviationChip(props: { deviationPercent: number }) {
    const { deviationPercent } = props;
    const color = deviationPercent < 0 ? "error" : deviationPercent > 0 ? "warning" : "success";
    const sign = deviationPercent > 0 ? "+" : "";
    return (
        <Tooltip title={<T>Set price against the provided price that applies at the same quantity, worst tier: below zero the article is sold under the provided price, above zero over it, zero means they are equal.</T>}>
            <Chip size="small" color={color} label={<><T>Deviation</T> {sign}{deviationPercent.toLocaleString("de-DE")} %</>} />
        </Tooltip>
    );
}
