import type { LegacyPriceSource, Measure, PriceBasis, PriceSource } from "../pricing/types.js";

export { cleanTiers } from "../pricing/tiers.js";

/**
 * @file What the price widgets share: the labels of the price sources and how money, dates,
 * references and tiers are read and written out.
 */

export const SOURCE_LABELS: Record<PriceSource | LegacyPriceSource, string> = {
    provided: "Provided price",
    productTable: "Product price table",
    variantTable: "Variant price table",
    customerProductTable: "Customer price table (product)",
    customerVariantTable: "Customer price table (variant)",
    manual: "Manual",
    // Sources an older version froze: a frozen price keeps them.
    calculated: "Calculated for this position",
    variantCalculated: "Variant calculation (as stored at the variant)",
    productCalculated: "Product calculation (as stored at the product)",
};

/** Where a provided price applies, by the level of its basis. */
export const LEVEL_LABELS: Record<NonNullable<PriceBasis["level"]>, string> = {
    position: "for this position",
    variant: "for the variant",
    product: "for the product",
    calculation: "for this position",
};

/** How an older version called a frozen calculated source by the level of its basis. */
const LEGACY_BASIS_LABELS: Record<NonNullable<PriceBasis["level"]>, string> = {
    position: "Position calculation",
    variant: "Variant calculation",
    product: "Product calculation",
    calculation: "Calculation",
};

/** What a source is called: a provided price by its label, an older calculated one by its basis, everything else by its source. */
export function sourceLabel(source: PriceSource | LegacyPriceSource, basis: PriceBasis | undefined, label?: string): string {
    if (source === "provided" && label) return label;
    if (source === "calculated" && basis?.level) return LEGACY_BASIS_LABELS[basis.level] ?? SOURCE_LABELS.calculated;
    return SOURCE_LABELS[source] ?? source;
}

export function formatMoney(value: Measure | number | null | undefined): string {
    const amount = typeof value === "number" ? value : value?.amount;
    if (typeof amount !== "number" || Number.isNaN(amount)) {
        return "–";
    }
    return `${amount.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;
}

/** A change of the unit price with its sign, two decimals: `+11,56 €`, `−3,00 €`, `±0,00 €`. */
export function formatSignedMoney(value: Measure | number | null | undefined): string {
    const amount = typeof value === "number" ? value : value?.amount;
    if (typeof amount !== "number" || Number.isNaN(amount)) {
        return "–";
    }
    const rounded = Math.round((amount + Number.EPSILON) * 100) / 100;
    const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "±";
    return `${sign}${Math.abs(rounded).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export function formatDate(value: string | undefined): string {
    if (!value) return "–";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${date.toLocaleDateString("de-DE")} ${date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
}

/** A reference value as the form holds it: a hid string or a populated object. */
export function hidOf(value: unknown): string | undefined {
    if (typeof value === "string") return value || undefined;
    if (value && typeof value === "object" && "_hid" in value && typeof (value as { _hid: unknown })._hid === "string") {
        return (value as { _hid: string })._hid;
    }
    return undefined;
}

export function amountOf(value: unknown): number | undefined {
    if (typeof value === "number") return value;
    if (value && typeof value === "object" && "amount" in value && typeof (value as { amount: unknown }).amount === "number") {
        return (value as { amount: number }).amount;
    }
    return undefined;
}

