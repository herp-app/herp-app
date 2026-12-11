import { Fragment, useMemo } from "react";
import type { EnumerationItemsHolder } from "herp-types";
import { Chip, Icon, IconButton, Stack, Text, Tooltip } from "herp-ui";
import { T, useConfiguration, useMergedDataContext, useOpenRecord, useT, type DisplayWidgetProps } from "herp-widget";
import { comparisonArticle, entryTiers, followedEntry, linkableEntries, linkedEntry, pricelessEntries, providedPricesOf, resolveTiers, tableDeviation } from "../pricing/providedPrices.js";
import { articleUnitKey, formatQuantity, isSinglePrice, sortedTiers, unitSymbol } from "../pricing/tierText.js";
import type { PriceTable, PriceTier } from "../pricing/types.js";
import DeviationChip from "./DeviationChip.js";
import { formatMoney } from "./priceFormat.js";
import styles from "./price.module.css";
import { useComparisonProvided } from "./useComparisonProvided.js";
import { useProviderStates } from "./useProviderStates.js";

/**
 * @file The `priceTableDisplay` widget: the price table of a record in a display or a table cell.
 * The tiers that price it (a linked tier with the price it follows, a table without tiers with the
 * first provided price of the record) with the unit of the article: one price from the first unit on
 * as "12,50 € per pc", several tiers as a small table "from 100 pc | 11,00 €" (the setting
 * `layout: line` writes them in one line, for a table cell). Then as chips how many tiers follow the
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

/** The settings of the widget. */
interface PriceTableDisplayConfiguration {
    /** `table` (default): several tiers as a small table; `line`: in one line, for a table cell. */
    layout?: string;
    [key: string]: unknown;
}

/** The record the display shows and the fields of its type, when the data context names the record. */
function recordOf(state: ReturnType<typeof useMergedDataContext>): { values?: Record<string, unknown>; schema?: unknown } {
    const content = state?.data?.contentValues;
    return { values: content?.values as Record<string, unknown> | undefined, schema: content?.schema };
}

/**
 * The symbol of the article's unit, translated ("pc" reads "Stk"): the record's own unit, a populated
 * reference's, or the one of the article it names, read like the comparison reads it (the same
 * request, so one per article). None when nothing names a unit.
 */
function useUnitSymbol(values: Record<string, unknown> | undefined, schema: unknown): string | undefined {
    const t = useT();
    const own = articleUnitKey(values);
    const article = own ? undefined : comparisonArticle(values);
    const { data } = useConfiguration<{ unit?: unknown }>(
        article && article.provided === undefined ? article.path : undefined,
        { staleTime: 30_000 },
    );
    const holder = schema && typeof schema === "object" ? (schema as { unit?: EnumerationItemsHolder }).unit : undefined;
    const symbol = unitSymbol(own ?? articleUnitKey(undefined, data), holder);
    return symbol ? t(symbol) : undefined;
}

/** The tiers with the unit: one price, a small table, or one line. */
function TierView(props: { tiers: ReadonlyArray<PriceTier>; unit: string | undefined; layout: "table" | "line" }) {
    const t = useT();
    const { unit } = props;
    const tiers = sortedTiers(props.tiers);
    const from = (qty: number) => (unit
        ? t("from $qty $unit", { "$qty": formatQuantity(qty), "$unit": unit })
        : t("from $qty", { "$qty": formatQuantity(qty) }));
    if (isSinglePrice(tiers)) {
        const price = formatMoney(tiers[0].price);
        return <Text variant="body">{unit ? t("$price per $unit", { "$price": price, "$unit": unit }) : price}</Text>;
    }
    if (props.layout === "line") {
        return (
            <Text variant="body">
                {tiers.map((tier) => `${from(tier.qty)}: ${formatMoney(tier.price)}`).join(" · ")}
                {unit && <Text component="span" variant="caption" color="muted">{` (${t("per $unit", { "$unit": unit })})`}</Text>}
            </Text>
        );
    }
    return (
        <div className={styles.tierTable}>
            <Text variant="caption" color="muted">{t("Tier quantity")}</Text>
            <Text variant="caption" color="muted" align="right">{unit ? t("Price per $unit", { "$unit": unit }) : t("Price")}</Text>
            {tiers.map((tier) => (
                <Fragment key={tier.qty}>
                    <Text variant="body">{from(tier.qty)}</Text>
                    <Text variant="body" align="right">{formatMoney(tier.price)}</Text>
                </Fragment>
            ))}
        </div>
    );
}

export default function PriceTableDisplay(props: DisplayWidgetProps<PriceTable | null, PriceTableDisplayConfiguration>) {
    const table = props.value ?? undefined;
    const layout = props.widget?.configuration?.layout === "line" ? "line" : "table";
    const { values, schema } = recordOf(useMergedDataContext());
    const unit = useUnitSymbol(values, schema);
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
            <TierView tiers={tiers} unit={unit} layout={layout} />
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
