import { useMemo } from "react";
import { Chip, Icon, IconButton, Stack, Text, Tooltip } from "herp-ui";
import { T, useMergedDataContext, useOpenRecord, type DisplayWidgetProps } from "herp-widget";
import { entryTiers, followedEntry, linkableEntries, linkedEntry, pricelessEntries, providedPricesOf, resolveTiers, tableDeviation } from "../pricing/providedPrices.js";
import type { PriceTable } from "../pricing/types.js";
import DeviationChip from "./DeviationChip.js";
import { formatMoney } from "./priceFormat.js";
import { useComparisonProvided } from "./useComparisonProvided.js";
import { useProviderStates } from "./useProviderStates.js";

/**
 * @file The `priceTableDisplay` widget: the price table of a record in a display or a table cell.
 * The tiers that price it in one line (a linked tier with the price it follows, a table without
 * tiers with the first provided price of the record), and as chips how many tiers follow the
 * provided price, the origin and the deviation of the tiers set by hand. The deviation is computed
 * from the provided prices on every render (`tableDeviation`), never read from the stored table. A
 * record that keeps no provided prices of its own (a customer article info, a contract price of
 * another app) follows and is compared with those of its variant, else its product. A provider that
 * could not price the article is named, with its reasons on hover. An icon opens the record behind
 * the provided price the table follows or is compared with (a calculation result).
 */

const ORIGIN_LABELS: Record<string, string> = {
    product: "Priced by the product's table",
    imported: "Imported",
    calculated: "Linked (older version)",
};

/** The record the display shows and the fields of its type, when the data context names the record. */
function recordOf(state: ReturnType<typeof useMergedDataContext>): { values?: Record<string, unknown>; schema?: unknown } {
    const content = state?.data?.contentValues;
    return { values: content?.values as Record<string, unknown> | undefined, schema: content?.schema };
}

export default function PriceTableDisplay(props: DisplayWidgetProps<PriceTable | null>) {
    const table = props.value ?? undefined;
    const { values, schema } = recordOf(useMergedDataContext());
    const provided = values?.providedPrices;
    const ownEntries = useMemo(() => providedPricesOf(provided), [provided]);
    // What the tiers follow and are compared with: the record's own provided prices, or those of its article.
    const articleProvided = useComparisonProvided(provided, schema, values);
    const entries = useMemo(() => providedPricesOf(articleProvided), [articleProvided]);
    const { ranking } = useProviderStates(entries);
    // A table an older version linked as a whole follows the tiers of its entry.
    const whole = table?.origin === "provided";
    const wholeEntry = whole ? linkedEntry(table, entries, ranking) : undefined;
    const set = resolveTiers(table, entries, ranking);
    // Only the record's own provided prices price it when it has no tiers.
    const tiers = entryTiers(wholeEntry) ?? set.tiers ?? entryTiers(linkableEntries(ownEntries, ranking)[0]) ?? [];
    const fromProvided = !whole && !set.tiers && tiers.length > 0;
    const linkedCount = whole ? tiers.length : (set.tiers ?? []).filter((tier) => tier.linked).length;
    const followed = whole ? wholeEntry : followedEntry(table, entries, ranking);
    // What the set tiers are compared with when none is linked: the first provided price for every customer.
    const compared = followed ?? (linkedCount > 0 ? undefined : linkableEntries(entries, ranking)[0]);
    const openRecord = useOpenRecord();
    const gone = whole ? !wholeEntry : set.unresolved > 0;
    const deviation = tableDeviation(table, entries, ranking);
    const priceless = pricelessEntries(entries, ranking);
    if (tiers.length === 0) {
        return (
            <Stack direction="row" spacing={0.5} flexWrap="wrap" alignItems="center">
                <Text variant="body" color="muted"><T>{table?.origin === "product" ? "Priced by the product's table" : "No price table"}</T></Text>
                {priceless.map((entry) => <NoPriceChip key={`${entry.provider}:${entry.key}`} label={entry.label ?? entry.key} messages={entry.messages} />)}
            </Stack>
        );
    }
    return (
        <Stack spacing={0.5}>
            <Text variant="body">
                {[...tiers].sort((a, b) => a.qty - b.qty).map((tier) => `${tier.qty}: ${formatMoney(tier.price)}`).join(" · ")}
            </Text>
            <Stack direction="row" spacing={0.5} flexWrap="wrap">
                {fromProvided && <Chip size="small" variant="outlined" label={<T>Priced by a provided price</T>} />}
                {linkedCount > 0 && !gone && followed && (
                    <Chip size="small" color="success" variant="outlined" icon={<Icon name="link" size="md" />}
                        label={<>{linkedCount < tiers.length ? `${linkedCount}/${tiers.length} ` : ""}<T>follows</T> {followed.label ?? followed.key}</>} />
                )}
                {gone && <Chip size="small" color="warning" icon={<Icon name="link_off" size="md" />} label={<T>The linked provided price is gone</T>} />}
                {!fromProvided && table?.origin && ORIGIN_LABELS[table.origin] && (
                    <Chip size="small" variant="outlined" icon={table.origin === "calculated" ? <Icon name="link" size="md" /> : undefined} label={<T>{ORIGIN_LABELS[table.origin]}</T>} />
                )}
                {deviation !== undefined && <DeviationChip deviationPercent={deviation} />}
                {/* The record behind the provided price the table follows or is compared with (a calculation result). */}
                {compared?.providerRef && (
                    <Tooltip title={<><T>Open source</T>: {compared.label ?? compared.key}</>}>
                        <IconButton size="small" onClick={() => openRecord(compared.providerRef!)}><Icon name="open_in_new" size="md" /></IconButton>
                    </Tooltip>
                )}
                {priceless.map((entry) => <NoPriceChip key={`${entry.provider}:${entry.key}`} label={entry.label ?? entry.key} messages={entry.messages} />)}
                {table?.note && <Text variant="caption" color="muted">{table.note}</Text>}
            </Stack>
        </Stack>
    );
}

/** A provider that could not price the article: its name, and its reasons on hover. */
function NoPriceChip(props: { label: string; messages?: ReadonlyArray<string> }) {
    const chip = <Chip size="small" color="warning" variant="outlined" icon={<Icon name="warning" size="md" />} label={<>{props.label}: <T>no price</T></>} />;
    const reasons = (props.messages ?? []).join(" ");
    return reasons ? <Tooltip title={reasons}>{chip}</Tooltip> : chip;
}
