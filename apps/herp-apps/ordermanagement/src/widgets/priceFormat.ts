import type { CalculatedBasis, Measure, PriceSource, PriceTier } from "../pricing/types.js";

export const SOURCE_LABELS: Record<PriceSource, string> = {
    calculated: "Calculated for this position",
    productTable: "Product price table",
    productCalculated: "Product calculation (as stored at the product)",
    variantTable: "Variant price table",
    variantCalculated: "Variant calculation (as stored at the variant)",
    customerProductTable: "Customer price table (product)",
    customerVariantTable: "Customer price table (variant)",
    manual: "Manual",
};

/** The label of a computed source by the level of its basis; the level's stored calculation says so. */
export const BASIS_LABELS: Record<CalculatedBasis["level"], string> = {
    position: "Position calculation",
    variant: "Variant calculation",
    product: "Product calculation",
    calculation: "Calculation",
};

/** What a source is called: a provider's computation by its basis, everything else by its source. */
export function sourceLabel(source: PriceSource, basis: CalculatedBasis | undefined): string {
    if (source === "calculated" && basis) return BASIS_LABELS[basis.level] ?? SOURCE_LABELS.calculated;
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

/**
 * The form's record as it stands: the root-level field states' values (container states carry
 * their whole sub-tree). What a provider gets as `target.record`, unsaved changes included.
 */
export function recordOfFields(fields: Record<string, { value: unknown }>): Record<string, unknown> {
    const record: Record<string, unknown> = {};
    for (const [path, state] of Object.entries(fields)) {
        if (!path.includes(".") && state.value !== undefined) record[path] = state.value;
    }
    return record;
}

/** Tiers ascending by quantity; entries without a quantity or price are dropped. */
export function cleanTiers(tiers: ReadonlyArray<Partial<PriceTier> | null | undefined> | undefined): Array<PriceTier> {
    return (tiers ?? [])
        .filter((tier): tier is PriceTier => Boolean(tier) && typeof tier?.qty === "number" && tier.qty > 0 && amountOf(tier.price) !== undefined)
        .map((tier) => ({ qty: tier.qty, price: tier.price }))
        .sort((a, b) => a.qty - b.qty);
}

export function errorText(error: unknown): string {
    if (error && typeof error === "object" && "response" in error) {
        const response = (error as { response?: { data?: { error?: string; message?: string } } }).response;
        const text = response?.data?.error ?? response?.data?.message;
        if (text) return text;
    }
    return error instanceof Error ? error.message : String(error);
}
