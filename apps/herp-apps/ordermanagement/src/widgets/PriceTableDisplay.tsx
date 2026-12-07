import { Chip, Icon, Stack, Text } from "herp-ui";
import { T, useMergedDataContext, type DisplayWidgetProps } from "herp-widget";
import { effectiveTiers } from "../pricing/tiers.js";
import { DeviationChip } from "./CalculatedPriceView.js";
import type { CalculatedPrice, PriceTable } from "../pricing/types.js";
import { formatMoney } from "./priceFormat.js";

/**
 * @file The `priceTableDisplay` widget: the price table of an article in a display or a table
 * cell. The tiers that price it in one line (the set ones, else the calculated ones of the
 * record), origin and deviation as chips.
 */

const ORIGIN_LABELS: Record<string, string> = { manual: "Manual", product: "Priced by the product's table", calculated: "Linked to the calculation", imported: "Imported" };

/** The calculated price of the record the display shows, when the data context names the record. */
function calculatedOfRecord(state: ReturnType<typeof useMergedDataContext>): CalculatedPrice | undefined {
    const values = state?.data?.contentValues?.values as Record<string, unknown> | undefined;
    const calculated = values?.calculatedPrice;
    return calculated && typeof calculated === "object" ? calculated as CalculatedPrice : undefined;
}

export default function PriceTableDisplay(props: DisplayWidgetProps<PriceTable | null>) {
    const table = props.value ?? undefined;
    const calculated = calculatedOfRecord(useMergedDataContext());
    const tiers = effectiveTiers(table, calculated) ?? [];
    const fromCalculation = !(table?.tiers?.length) && tiers.length > 0;
    if (tiers.length === 0) {
        return <Text variant="body" color="muted"><T>{table?.origin === "product" ? "Priced by the product's table" : "No price table"}</T></Text>;
    }
    return (
        <Stack spacing={0.5}>
            <Text variant="body">
                {[...tiers].sort((a, b) => a.qty - b.qty).map((tier) => `${tier.qty}: ${formatMoney(tier.price)}`).join(" · ")}
            </Text>
            <Stack direction="row" spacing={0.5} flexWrap="wrap">
                {fromCalculation && <Chip size="small" variant="outlined" label={<T>Priced by the calculation</T>} />}
                {!fromCalculation && table?.origin && (
                    <Chip size="small" variant="outlined" icon={table.origin === "calculated" ? <Icon name="link" size="md" /> : undefined} label={<T>{ORIGIN_LABELS[table.origin] ?? table.origin}</T>} />
                )}
                {typeof table?.deviationPercent === "number" && (
                    <DeviationChip deviationPercent={table.deviationPercent} />
                )}
                {table?.note && <Text variant="caption" color="muted">{table.note}</Text>}
            </Stack>
        </Stack>
    );
}
