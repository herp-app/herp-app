import { useEffect, useState } from "react";
import { Button, Chip, CircularProgress, Icon, Stack, Text } from "herp-ui";
import { T, useOpenRecord } from "herp-widget";
import type { PriceCandidate, PriceDocument, PriceTier } from "../pricing/types.js";
import { formatMoney, formatSignedMoney, sourceLabel } from "./priceFormat.js";
import styles from "./price.module.css";

/**
 * @file The frozen price of a position as a compact summary: the unit price up front, then source
 * and tier, the total in small below it and the rules applied. Shared by the price input and the
 * price display widget. With the source at hand the source chip unfolds its tiers, and a provided
 * price opens the provider's record. While the price is about to change (`busy`) a spinner sits
 * next to the unit price.
 */

/** Sources without tiers to unfold: a typed price, and the calculated sources an older version froze. */
const NOT_UNFOLDABLE = new Set(["manual", "calculated", "variantCalculated", "productCalculated"]);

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
     * Loads the source the price was taken from: a table or a provided price, with its tiers. With
     * it the source chip unfolds them. A manual price has none, nor has a calculated source an older
     * version froze.
     */
    sourceCandidate?: () => Promise<PriceCandidate | undefined>;
    /** The price is about to change: a provider computes or the price is being resolved. */
    busy?: boolean;
}

export default function PriceSummary(props: PriceSummaryProps) {
    const { price, sourceCandidate, busy } = props;
    const openRecord = useOpenRecord();
    const [source, setSource] = useState<PriceCandidate | null | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const sourceKey = `${price?.source ?? ""}:${price?.sourceRef ?? ""}`;
    // Another source: what was unfolded belongs to the previous one.
    useEffect(() => { setSource(undefined); setOpen(false); }, [sourceKey]);
    if (!price?.unitPrice) {
        return (
            <Stack direction="row" spacing={1} alignItems="center">
                <Text variant="body" color="muted"><T>No price resolved yet</T></Text>
                {busy && <CircularProgress size={16} />}
            </Stack>
        );
    }
    const unfoldable = Boolean(sourceCandidate) && !NOT_UNFOLDABLE.has(price.source);
    const toggle = async () => {
        if (open) { setOpen(false); return; }
        setOpen(true);
        if (source === undefined && sourceCandidate) setSource((await sourceCandidate()) ?? null);
    };
    const tiers: Array<PriceTier> | null | undefined = source === undefined ? undefined : source?.tiers ?? null;
    const rules = price.rulesApplied ?? [];
    return (
        <Stack spacing={0.5}>
            {/* The unit price (per one unit of the article) up front, the position's total below it. */}
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Text variant="heading">{formatMoney(price.unitPrice)}</Text>
                <Text variant="caption" color="muted"><T>Unit price</T></Text>
                {busy && <CircularProgress size={16} />}
                <Chip size="small" label={price.sourceLabel ?? <T>{sourceLabel(price.source, price.basis)}</T>} color={price.manual ? "warning" : "default"}
                    onClick={unfoldable ? toggle : undefined} />
                {price.basis?.label && price.basis.label !== price.sourceLabel && <Chip size="small" variant="outlined" label={price.basis.label} />}
                {price.tierQty !== undefined && <Chip size="small" variant="outlined" label={`≥ ${price.tierQty}`} onClick={unfoldable ? toggle : undefined} />}
            </Stack>
            {open && (tiers === undefined
                ? <CircularProgress size={14} />
                : tiers && tiers.length > 0
                    ? <SourceTiers tiers={tiers} tierQty={price.tierQty} />
                    : <Text variant="body" color="muted"><T>The source's tiers are not available.</T></Text>)}
            {open && source?.providerRef && (
                <Button size="small" variant="text" className={styles.start} startIcon={<Icon name="open_in_new" size="md" />} onClick={() => openRecord(source.providerRef!)}>
                    <T>Open source</T>
                </Button>
            )}
            <Text variant="caption" color="muted">
                <T>Total</T>: {formatMoney(price.totalPrice)}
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
