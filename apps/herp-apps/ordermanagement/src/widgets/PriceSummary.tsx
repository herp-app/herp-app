import { useEffect, useState } from "react";
import { Chip, CircularProgress, Stack, Text } from "herp-ui";
import { T } from "herp-widget";
import type { PriceDocument, PriceTier } from "../pricing/types.js";
import { formatMoney, formatSignedMoney, sourceLabel } from "./priceFormat.js";

/**
 * @file The frozen price of a position as a compact summary: total, source, tier, unit price and
 * the rules applied. Shared by the price input and the price display widget.
 */

const MANUAL = "manual";

/** The tiers of the frozen price's source in one line, the tier the quantity reached in strong text. */
function SourceTiers(props: { tiers: ReadonlyArray<PriceTier>; tierQty?: number }) {
    const { tiers, tierQty } = props;
    return (
        <Text variant="body" color="muted" component="div">
            {tiers.map((tier, index) => (
                <Text key={tier.qty} component="span" variant={tier.qty === tierQty ? "bodyStrong" : "inherit"} color={tier.qty === tierQty ? "text" : "inherit"}>
                    {index > 0 ? " · " : ""}≥ {tier.qty}: {formatMoney(tier.price)}
                </Text>
            ))}
        </Text>
    );
}

export interface PriceSummaryProps {
    price: PriceDocument | null | undefined;
    /**
     * Loads the tiers of the table the price was taken from. With it the source chip unfolds them.
     * Only a table source has tiers to show here, a manual or calculated price has not.
     */
    sourceTiers?: () => Promise<Array<PriceTier> | undefined>;
}

export default function PriceSummary(props: PriceSummaryProps) {
    const { price, sourceTiers } = props;
    const [tiers, setTiers] = useState<Array<PriceTier> | null | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const sourceKey = `${price?.source ?? ""}:${price?.sourceRef ?? ""}`;
    // Another source: what was unfolded belongs to the previous one.
    useEffect(() => { setTiers(undefined); setOpen(false); }, [sourceKey]);
    if (!price?.unitPrice) {
        return <Text variant="body" color="muted"><T>No price resolved yet</T></Text>;
    }
    const unfoldable = Boolean(sourceTiers) && price.source !== MANUAL && price.source !== "calculated";
    const toggle = async () => {
        if (open) { setOpen(false); return; }
        setOpen(true);
        if (tiers === undefined && sourceTiers) setTiers((await sourceTiers()) ?? null);
    };
    const rules = price.rulesApplied ?? [];
    return (
        <Stack spacing={0.5}>
            {/* The position's total up front, the unit price (per one unit of the article) below it. */}
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Text variant="heading">{formatMoney(price.totalPrice)}</Text>
                <Chip size="small" label={<T>{sourceLabel(price.source, price.basis)}</T>} color={price.manual ? "warning" : "default"}
                    onClick={unfoldable ? toggle : undefined} />
                {price.basis?.label && <Chip size="small" variant="outlined" label={price.basis.label} />}
                {price.tierQty !== undefined && <Chip size="small" variant="outlined" label={`≥ ${price.tierQty}`} onClick={unfoldable ? toggle : undefined} />}
            </Stack>
            {open && (tiers === undefined
                ? <CircularProgress size={14} />
                : tiers && tiers.length > 0
                    ? <SourceTiers tiers={tiers} tierQty={price.tierQty} />
                    : <Text variant="body" color="muted"><T>The source's tiers are not available.</T></Text>)}
            <Text variant="body" color="muted">
                <T>Unit price</T>: {formatMoney(price.unitPrice)}
                {rules.length > 0 && <> · <T>List unit price</T>: {formatMoney(price.listUnitPrice)}</>}
            </Text>
            {rules.length > 0 && (
                <Text variant="body" color="muted">
                    <T>Rules applied</T>: {rules.map((rule) => `${rule.label} (${formatSignedMoney(rule.amount)})`).join(", ")}
                </Text>
            )}
            {price.note && <Text variant="body"><T>Note</T>: {price.note}</Text>}
        </Stack>
    );
}
