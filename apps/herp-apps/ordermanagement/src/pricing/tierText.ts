import { enumerationItem } from "herp-types";
import type { EnumerationItemsHolder } from "herp-types";
import type { PriceTier } from "./types.js";

/**
 * @file What the price table display writes out, without React: the tiers by quantity, whether they
 * are one price from the first unit on (shown as "12,50 € per pc"), the quantity as people read it,
 * and the unit of the article with its symbol. The unit is the record's own (a variant, a product), a
 * populated reference's or the one of the article read for the comparison (a customer article info,
 * a contract price). Its symbol comes from the unit field's items when the record's schema has them,
 * else from the symbols of the core's unit list, else it is the key. The widget translates it
 * ("pc" reads "Stk").
 */

/** The symbols of the core's unit list whose key is not the symbol. Every other key is its own symbol. */
const CORE_SYMBOLS: Readonly<Record<string, string>> = {
    piece: "pc",
    mm2: "mm²",
    cm2: "cm²",
    m2: "m²",
    m3: "m³",
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The tiers by quantity, a copy. */
export function sortedTiers<T extends Pick<PriceTier, "qty">>(tiers: ReadonlyArray<T>): Array<T> {
    return [...tiers].sort((a, b) => a.qty - b.qty);
}

/** Whether the tiers are one price from the first unit on: one tier from a quantity of 1 or less. */
export function isSinglePrice(tiers: ReadonlyArray<Pick<PriceTier, "qty">>): boolean {
    return tiers.length === 1 && tiers[0].qty <= 1;
}

/** A quantity as people read it: German digits, up to three decimals, no trailing zeros. */
export function formatQuantity(qty: number): string {
    return qty.toLocaleString("de-DE", { maximumFractionDigits: 3 });
}

/** The symbol of a unit: its item's symbol, else the core's symbol of the key, else the key. None without a unit. */
export function unitSymbol(key: unknown, holder?: EnumerationItemsHolder | null): string | undefined {
    if (typeof key !== "string" || key === "") return undefined;
    const symbol = (enumerationItem(holder, key) as { symbol?: unknown } | undefined)?.symbol;
    if (typeof symbol === "string" && symbol !== "") return symbol;
    return CORE_SYMBOLS[key] ?? key;
}

/** A unit key, when the value is one. */
function unitOf(value: unknown): string | undefined {
    return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * The unit of the article a price table is for: the record's own `unit`, else the one of its
 * populated `variant` or `product`, else the one of the article read for the comparison.
 */
export function articleUnitKey(record: { unit?: unknown; variant?: unknown; product?: unknown } | undefined, article?: { unit?: unknown } | null): string | undefined {
    const populated = (reference: unknown) => (isRecord(reference) ? unitOf(reference.unit) : undefined);
    return unitOf(record?.unit) ?? populated(record?.variant) ?? populated(record?.product) ?? unitOf(article?.unit);
}
