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
 * The form's record as it stands, composed from every field state: a container's own value is
 * written first and the states below it on top, because the store updates a leaf's state when
 * the user types (`variationValues.material`) but not the value of the document above it. What a
 * provider gets as `target.record`, unsaved changes included, attributes typed a moment ago too.
 */
export function recordOfFields(fields: Record<string, { value: unknown }>): Record<string, unknown> {
    const record: Record<string, unknown> = {};
    const paths = Object.keys(fields).sort((a, b) => a.split(".").length - b.split(".").length);
    for (const path of paths) {
        const value = fields[path].value;
        if (value === undefined) continue;
        setPath(record, path.split("."), value);
    }
    return record;
}

/** The value of a document field of the form, composed like `recordOfFields` does. */
export function documentOfFields(fields: Record<string, { value: unknown }>, name: string): Record<string, unknown> | undefined {
    const value = recordOfFields(fields)[name];
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function setPath(target: Record<string, unknown>, segments: Array<string>, value: unknown): void {
    let node: Record<string, unknown> | Array<unknown> = target;
    for (let index = 0; index < segments.length - 1; index += 1) {
        const segment = segments[index];
        const nextIsIndex = /^\d+$/.test(segments[index + 1]);
        const current = (node as Record<string, unknown>)[segment];
        if (current === undefined || current === null || typeof current !== "object") {
            (node as Record<string, unknown>)[segment] = nextIsIndex ? [] : {};
        } else if (Array.isArray(current) !== nextIsIndex) {
            // A container state's stale value of another shape gives way to the leaves.
            (node as Record<string, unknown>)[segment] = nextIsIndex ? [] : {};
        }
        node = (node as Record<string, unknown>)[segment] as Record<string, unknown> | Array<unknown>;
    }
    const last = segments[segments.length - 1];
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        // A container's own value: keep it as the base, deeper states overwrite its keys.
        const existing = (node as Record<string, unknown>)[last];
        (node as Record<string, unknown>)[last] = existing && typeof existing === "object" && !Array.isArray(existing)
            ? { ...(cloneData(value) as Record<string, unknown>), ...(existing as Record<string, unknown>) }
            : cloneData(value);
        return;
    }
    (node as Record<string, unknown>)[last] = cloneData(value);
}

/**
 * A copy of a field state's value that the leaves below it may write into: the form store hands
 * out frozen values, and a tier row typed into a frozen `tiers` array threw "0 is read-only".
 */
function cloneData(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(cloneData);
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) out[key] = cloneData(entry);
        return out;
    }
    return value;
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
