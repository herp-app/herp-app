import { Button, Chip, Icon, Stack, Table, TableBody, TableCell, TableHead, TableRow, Text, Tooltip } from "herp-ui";
import { T, useOpenRecord } from "herp-widget";
import { hasCondition, type ProviderState } from "../pricing/providedPrices.js";
import type { PriceTier, ProvidedPrice } from "../pricing/types.js";
import { LEVEL_LABELS, formatDate, formatMoney } from "./priceFormat.js";

/**
 * @file Provided prices as this app shows them: per entry its label, the app that provides it, the
 * level and customers it applies to, when it was made, what the provider says about it and its
 * tiers, and whether it has a condition (then it prices by itself only the positions that meet it).
 * Read-only, since ordermanagement never makes one. An entry of an app that is no longer
 * installed is marked: the price resolution does not offer it.
 */

/** The tiers of a price in one line, ascending. */
export function tiersInLine(tiers: ReadonlyArray<PriceTier>): string {
    return [...tiers].sort((a, b) => a.qty - b.qty).map((tier) => `${tier.qty}: ${formatMoney(tier.price)}`).join(" · ");
}

export interface ProvidedPriceViewProps {
    entry: ProvidedPrice;
    /** The provider app's state; undefined while it is loading. */
    state?: ProviderState;
    /** Chips and tiers in one line, without the tier table (a table cell, a display). */
    compact?: boolean;
    /** Offered only for an entry of an app that is no longer installed. */
    onRemove?: () => void;
}

export function ProvidedPriceView(props: ProvidedPriceViewProps) {
    const { entry, state, compact, onRemove } = props;
    const openRecord = useOpenRecord();
    const tiers = entry.tiers ?? [];
    const level = entry.basis?.level;
    const customers = entry.customers ?? [];
    const gone = state?.installed === false;
    return (
        <Stack spacing={1}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Chip size="small" color={gone ? "default" : "info"} label={entry.label ?? entry.key} />
                <Tooltip title={entry.provider}>
                    <Chip size="small" variant="outlined" label={state?.label ?? entry.provider} />
                </Tooltip>
                {level && <Chip size="small" variant="outlined" label={<T>{LEVEL_LABELS[level] ?? level}</T>} />}
                {customers.length > 0 && (
                    <Tooltip title={customers.join(", ")}>
                        <Chip size="small" variant="outlined" icon={<Icon name="person" size="sm" />} label={<>{customers.length} <T>{customers.length === 1 ? "customer" : "customers"}</T></>} />
                    </Tooltip>
                )}
                {entry.mode === "exact" && <Chip size="small" variant="outlined" label={<T>exact price</T>} />}
                {hasCondition(entry) && (
                    <Tooltip title={<T>This price is taken by itself only for a position that meets its condition. Any other position can choose it.</T>}>
                        <Chip size="small" variant="outlined" icon={<Icon name="filter_alt" size="sm" />} label={<T>by condition or choice</T>} />
                    </Tooltip>
                )}
                {gone && <Chip size="small" color="warning" label={<T>App not installed, not offered</T>} />}
                {entry.calculatedAt && <Text variant="caption" color="muted">{formatDate(entry.calculatedAt)}</Text>}
                {entry.providerRef && (
                    <Button size="small" variant="text" startIcon={<Icon name="open_in_new" size="md" />} onClick={() => openRecord(entry.providerRef!)}><T>Open source</T></Button>
                )}
                {gone && onRemove && (
                    <Button size="small" variant="text" startIcon={<Icon name="delete" size="md" />} onClick={onRemove}><T>Remove</T></Button>
                )}
            </Stack>
            {(entry.messages ?? []).map((message, index) => <Text key={index} variant="caption" color="muted">{message}</Text>)}
            {tiers.length === 0 ? (
                <Text variant="body" color="muted"><T>No tiers</T></Text>
            ) : compact ? (
                <Text variant="body">{tiersInLine(tiers)}</Text>
            ) : (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell><T>From quantity</T></TableCell>
                            <TableCell><T>Unit price</T></TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {[...tiers].sort((a, b) => a.qty - b.qty).map((tier) => (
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
