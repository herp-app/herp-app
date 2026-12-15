import { Fragment } from "react";
import type { EnumerationItemsHolder } from "herp-types";
import { Text } from "herp-ui";
import { useConfiguration, useMergedDataContext, useT } from "herp-widget";
import { comparisonArticle } from "../pricing/providedPrices.js";
import { articleUnitKey, isSinglePrice, sortedTiers, tierFrom, tierLine, unitSymbol } from "../pricing/tierText.js";
import type { PriceTier } from "../pricing/types.js";
import { formatMoney } from "./priceFormat.js";
import styles from "./price.module.css";

/**
 * @file How the price widgets show tiers, the same everywhere: one price from the first unit on as
 * "12,50 € per pc", several tiers as a small table "from 100 pc | 11,00 €", or in one line for a
 * table cell or a chosen source. The unit is the one of the article the record in the data context
 * names, translated ("pc" reads "Stk").
 */

/** The record the display or form shows and the fields of its type, when the data context names the record. */
export function recordOf(state: ReturnType<typeof useMergedDataContext>): { values?: Record<string, unknown>; schema?: unknown } {
    const content = state?.data?.contentValues;
    return { values: content?.values as Record<string, unknown> | undefined, schema: content?.schema };
}

/**
 * The symbol of the article's unit, translated ("pc" reads "Stk"): the record's own unit, a populated
 * reference's, or the one of the article it names, read like the comparison reads it (the same
 * request, so one per article). None when nothing names a unit.
 */
export function useUnitSymbol(values: Record<string, unknown> | undefined, schema: unknown): string | undefined {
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

/** The unit symbol of the article of the record in the data context. */
export function useContextUnitSymbol(): string | undefined {
    const { values, schema } = recordOf(useMergedDataContext());
    return useUnitSymbol(values, schema);
}

export interface TierViewProps {
    tiers: ReadonlyArray<PriceTier>;
    /** The translated unit symbol, none when the article names no unit. */
    unit: string | undefined;
    /** `table`: several tiers as a small table; `line`: in one line. */
    layout: "table" | "line";
    /** Grey text, for tiers that are background (a chosen source). */
    muted?: boolean;
}

/** The tiers with the unit: one price, a small table, or one line. */
export function TierView(props: TierViewProps) {
    const t = useT();
    const { unit, muted } = props;
    const tiers = sortedTiers(props.tiers);
    const single = isSinglePrice(tiers);
    if (single || props.layout === "line") {
        return (
            <Text variant="body" color={muted ? "muted" : undefined}>
                {tierLine(tiers, unit, t, formatMoney)}
                {unit && !single && <Text component="span" variant="caption" color="muted">{` (${t("per $unit", { "$unit": unit })})`}</Text>}
            </Text>
        );
    }
    return (
        <div className={styles.tierTable}>
            <Text variant="caption" color="muted">{t("Tier quantity")}</Text>
            <Text variant="caption" color="muted" align="right">{unit ? t("Price per $unit", { "$unit": unit }) : t("Price")}</Text>
            {tiers.map((tier) => (
                <Fragment key={tier.qty}>
                    <Text variant="body" color={muted ? "muted" : undefined}>{tierFrom(tier.qty, unit, t)}</Text>
                    <Text variant="body" color={muted ? "muted" : undefined} align="right">{formatMoney(tier.price)}</Text>
                </Fragment>
            ))}
        </div>
    );
}
