import { Chip, Stack, Typography } from "@mui/material";
import LinkIcon from "@mui/icons-material/Link";
import { T, type DisplayWidgetProps } from "herp-widget";
import { effectiveTiers } from "../pricing/tiers.js";
import { DeviationChip } from "./CalculatedPriceView.js";
import type { PriceTable } from "../pricing/types.js";
import { formatMoney } from "./priceFormat.js";

const ORIGIN_LABELS: Record<string, string> = { manual: "Manual", product: "Priced by the product's table", calculated: "Linked to the calculation", imported: "Imported" };

/**
 * The price table of an article in a Display or a table cell: the tiers that price it in one
 * line (the set ones, else the calculated ones), origin and deviation as chips.
 */
export default function PriceTableDisplay(props: DisplayWidgetProps<PriceTable | null>) {
    const table = props.value ?? undefined;
    const tiers = effectiveTiers(table) ?? [];
    const fromCalculation = !(table?.tiers?.length) && tiers.length > 0;
    if (tiers.length === 0) {
        return <Typography variant="body2" color="text.secondary"><T>{table?.origin === "product" ? "Priced by the product's table" : "No price table"}</T></Typography>;
    }
    return (
        <Stack spacing={0.5}>
            <Typography variant="body2">
                {[...tiers].sort((a, b) => a.qty - b.qty).map((tier) => `${tier.qty}: ${formatMoney(tier.price)}`).join(" · ")}
            </Typography>
            <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                {fromCalculation && <Chip size="small" variant="outlined" label={<T>Priced by the calculation</T>} />}
                {!fromCalculation && table?.origin && <Chip size="small" variant="outlined" icon={table.origin === "calculated" ? <LinkIcon /> : undefined} label={<T>{ORIGIN_LABELS[table.origin] ?? table.origin}</T>} />}
                {typeof table?.deviationPercent === "number" && (
                    <DeviationChip deviationPercent={table.deviationPercent} />
                )}
                {table?.note && <Typography variant="caption" color="text.secondary">{table.note}</Typography>}
            </Stack>
        </Stack>
    );
}
