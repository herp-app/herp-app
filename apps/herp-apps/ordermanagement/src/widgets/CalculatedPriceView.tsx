import { Button, Chip, Icon, Stack, Table, TableBody, TableCell, TableHead, TableRow, Text, Tooltip } from "herp-ui";
import { T, useOpenRecord } from "herp-widget";
import type { CalculatedPrice } from "../pricing/types.js";
import { formatDate, formatMoney } from "./priceFormat.js";

/**
 * @file A calculated price as this app shows it: the tiers another app computed, who computed
 * them, from what and when. Read-only, since ordermanagement never computes one. Also holds the
 * chip for the deviation of set tiers from calculated ones.
 */

/** Where the computing app found its source, as the chip says it. */
const BASIS_LEVEL_LABELS: Record<string, string> = {
    position: "from the position",
    variant: "from the variant",
    product: "from the product",
    calculation: "the calculation itself",
};

/**
 * The deviation between set and calculated tiers as a chip: red below zero (sold below the
 * calculation), green at zero, yellow above (sold above it). Explained on hover.
 */
export function DeviationChip(props: { deviationPercent: number }) {
    const { deviationPercent } = props;
    const color = deviationPercent < 0 ? "error" : deviationPercent > 0 ? "warning" : "success";
    const sign = deviationPercent > 0 ? "+" : "";
    return (
        <Tooltip title={<T>Set price against the calculated price of the same quantity, worst tier: below zero the article is sold under its calculation, above zero over it, zero means they are equal.</T>}>
            <Chip size="small" color={color} label={<><T>Deviation</T> {sign}{deviationPercent.toLocaleString("de-DE")} %</>} />
        </Tooltip>
    );
}

export interface CalculatedPriceViewProps {
    calculated: CalculatedPrice | null | undefined;
    /** Chips only, without the tier table (a table cell, a display). */
    compact?: boolean;
}

export default function CalculatedPriceView(props: CalculatedPriceViewProps) {
    const { calculated, compact } = props;
    const openRecord = useOpenRecord();
    const tiers = calculated?.tiers ?? [];
    if (tiers.length === 0) {
        return <Text variant="body" color="muted"><T>Not calculated yet</T></Text>;
    }
    const basis = calculated?.basis;
    const providerRef = calculated?.providerRef;

    return (
        <Stack spacing={1}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                {calculated?.provider && <Chip size="small" variant="outlined" label={calculated.provider} />}
                {basis && (
                    <Tooltip title={basis.ref}>
                        <Chip size="small" variant="outlined" color="info" label={<>
                            {basis.label ?? basis.ref} · <T>{BASIS_LEVEL_LABELS[basis.level] ?? basis.level}</T>
                            {basis.mode ? <> · <T>{basis.mode === "exact" ? "exact price" : "tier price"}</T></> : null}
                        </>} />
                    </Tooltip>
                )}
                {calculated?.calculatedAt && <Text variant="caption" color="muted"><T>Calculated at</T> {formatDate(calculated.calculatedAt)}</Text>}
                {/* The records behind the numbers: the computing app's own result and what it computed from. */}
                {providerRef && (
                    <Button size="small" variant="text" startIcon={<Icon name="open_in_new" size="md" />} onClick={() => openRecord(providerRef)}><T>Open result</T></Button>
                )}
                {basis?.ref && (
                    <Button size="small" variant="text" startIcon={<Icon name="open_in_new" size="md" />} onClick={() => openRecord(basis.ref)}><T>Open source</T></Button>
                )}
            </Stack>
            {compact ? (
                <Text variant="body">
                    {[...tiers].sort((a, b) => a.qty - b.qty).map((tier) => `${tier.qty}: ${formatMoney(tier.price)}`).join(" · ")}
                </Text>
            ) : (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell><T>From quantity</T></TableCell>
                            <TableCell><T>Calculated</T></TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {tiers.map((tier) => (
                            <TableRow key={tier.qty}>
                                <TableCell>{tier.qty}</TableCell>
                                <TableCell>{formatMoney(tier.price)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </Stack>
    );
}
