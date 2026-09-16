import { Alert, Button, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { T, useOpenRecord } from "herp-widget";
import { deviationPercent, type ProviderMessage } from "../pricing/provider.js";
import type { CalculatedPrice, PriceTier } from "../pricing/types.js";
import { formatDate, formatMoney } from "./priceFormat.js";

/** Where the provider found its source, as the chip says it. */
const BASIS_LEVEL_LABELS: Record<string, string> = {
    position: "from the position",
    variant: "from the variant",
    product: "from the product",
    calculation: "the calculation itself",
};

/**
 * The deviation between set and calculated tiers as a chip: red below zero (sold below the
 * calculation), green at zero, yellow above (sold above it); explained on hover.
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
    /** The set tiers to compare with, when there are any. */
    compareWith?: ReadonlyArray<PriceTier>;
    deviationPercent?: number;
    messages?: ReadonlyArray<ProviderMessage>;
    compact?: boolean;
    /** Chips and messages only — where the tiers are shown elsewhere (the price table editor). */
    hideTiers?: boolean;
}

/** A provider's tiers as a small table, next to the set ones when given. */
export default function CalculatedPriceView(props: CalculatedPriceViewProps) {
    const { calculated, compareWith, deviationPercent: overallDeviation, messages = [], compact, hideTiers } = props;
    const openRecord = useOpenRecord();
    const tiers = calculated?.tiers ?? [];
    if (tiers.length === 0 && messages.length === 0) {
        return <Typography variant="body2" color="text.secondary"><T>Not calculated yet</T></Typography>;
    }
    // Per tier: how the set price of the same quantity stands against the calculated one.
    const tierDeviation = (tier: PriceTier): number | undefined => {
        const set = compareWith?.find((entry) => entry.qty === tier.qty);
        return set ? deviationPercent([set], [tier]) : undefined;
    };
    const showDeviation = Boolean(compareWith?.length) && !compact;

    return (
        <Stack spacing={1}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                {calculated?.provider && <Chip size="small" variant="outlined" label={calculated.provider} />}
                {calculated?.basis && (
                    <Tooltip title={calculated.basis.ref}>
                        <Chip size="small" variant="outlined" color="primary" label={<>{calculated.basis.label ?? calculated.basis.ref} · <T>{BASIS_LEVEL_LABELS[calculated.basis.level] ?? calculated.basis.level}</T>{calculated.basis.mode ? <> · <T>{calculated.basis.mode === "exact" ? "exact price" : "tier price"}</T></> : null}</>} />
                    </Tooltip>
                )}
                {calculated?.calculatedAt && <Typography variant="caption" color="text.secondary"><T>Calculated at</T> {formatDate(calculated.calculatedAt)}</Typography>}
                {overallDeviation !== undefined && (
                    <DeviationChip deviationPercent={overallDeviation} />
                )}
                {/* The records behind the numbers: the provider's own result and what it computed from. */}
                {calculated?.providerRef && (
                    <Button size="small" startIcon={<OpenInNewIcon />} onClick={() => openRecord(calculated.providerRef as string)} sx={{ textTransform: "none" }}><T>Open result</T></Button>
                )}
                {calculated?.basis?.ref && (
                    <Button size="small" startIcon={<OpenInNewIcon />} onClick={() => openRecord(calculated.basis?.ref as string)} sx={{ textTransform: "none" }}><T>Open source</T></Button>
                )}
            </Stack>
            {messages.map((message, index) => <Alert key={index} severity={message.severity} variant="outlined" sx={{ py: 0 }}>{message.text}</Alert>)}
            {tiers.length > 0 && !hideTiers && (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell><T>From quantity</T></TableCell>
                            <TableCell><T>Calculated</T></TableCell>
                            {showDeviation && <TableCell><T>Deviation</T></TableCell>}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {tiers.map((tier) => (
                            <TableRow key={tier.qty}>
                                <TableCell>{tier.qty}</TableCell>
                                <TableCell>{formatMoney(tier.price)}</TableCell>
                                {showDeviation && <TableCell>{tierDeviation(tier) === undefined ? "–" : <DeviationChip deviationPercent={tierDeviation(tier) as number} />}</TableCell>}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </Stack>
    );
}
