import type { Measure } from "../pricing/types.js";
import { CURRENCY, round2 } from "../pricing/types.js";

/**
 * The totals of a document's positions (inquiry, order): net, the tax per
 * rate, gross. Computed HERE so a document template never calculates — it
 * prints what the workflow wrote into the document's header.
 *
 * Tax is computed per RATE on the net sum of that rate, not summed from the
 * positions' rounded tax amounts: that is how an invoice states it, and it
 * keeps the printed lines adding up to the printed total.
 */

/** Position types that count towards the totals; an alternate is an offer
 *  the customer may take INSTEAD, so adding it would overstate the sum. */
const SUMMED_TYPES = new Set(["primary", "optional"]);

export interface IPositionForTotals {
    _hid?: unknown;
    type?: unknown;
    price?: { unitPrice?: Partial<Measure> | null; totalPrice?: Partial<Measure> | null } | null;
    tax?: { rate?: unknown } | null;
    [key: string]: unknown;
}

/** Which prices a document shows its reader: gross for a private customer, net for a business. */
export type PriceMode = "gross" | "net";

/**
 * How a position's price reads on the document. Empty when the position is
 * taxed at 0 % (reverse charge, export): net and gross are then the same
 * number, and naming a mode would claim a distinction the price does not have.
 */
export type DisplayedPriceMode = PriceMode | "";

/** What a position shows in the document — chosen here, so a template never calculates. */
export interface IPositionDisplay {
    unitPrice: Measure | null;
    totalPrice: Measure | null;
    priceMode: DisplayedPriceMode;
    /** Whether the position counts towards the totals (primary, optional). */
    counted: boolean;
}

export type IDisplayedPosition = IPositionForTotals & { display: IPositionDisplay };

export interface ITaxTotal {
    /** Rate as a fraction (0.19). */
    rate: number;
    net: Measure;
    tax: Measure;
}

export interface IDocumentTotals {
    priceMode: PriceMode;
    /** The positions as given, each with the prices the document shows. */
    positions: Array<IDisplayedPosition>;
    netTotal: Measure;
    taxTotals: Array<ITaxTotal>;
    grossTotal: Measure;
    /** How many positions entered the sum. */
    counted: number;
    warnings: Array<string>;
}

function measure(amount: number, unit: string): Measure {
    return { amount: round2(amount), unit };
}

/** A position's identity for warnings — its hid, else its index. */
function nameOf(position: IPositionForTotals, index: number): string {
    return typeof position._hid === "string" && position._hid.length > 0 ? position._hid : `#${index + 1}`;
}

/**
 * The price mode of a customer. Takes a customer record (`type`), or an
 * inquiry's customer block — an existing customer or the details of a new one.
 * Without a known type the reader is taken for a private person, as the
 * former inquiry app did: showing a consumer net prices is the costlier error.
 */
export function priceModeOf(customer: unknown): PriceMode {
    const typeOf = (value: unknown): unknown =>
        value && typeof value === "object" ? (value as { type?: unknown }).type : undefined;
    const block = customer && typeof customer === "object" ? customer as { existingCustomer?: unknown; customerDetails?: unknown } : undefined;
    const type = typeOf(customer) ?? typeOf(block?.existingCustomer) ?? typeOf(block?.customerDetails);
    return type === "business" ? "net" : "gross";
}

function grossOf(net: Partial<Measure> | null | undefined, rate: number): Measure | null {
    if (!net || typeof net.amount !== "number" || !Number.isFinite(net.amount)) return null;
    return { amount: round2(net.amount * (1 + rate)), unit: typeof net.unit === "string" && net.unit.length > 0 ? net.unit : CURRENCY };
}

function netOf(net: Partial<Measure> | null | undefined): Measure | null {
    if (!net || typeof net.amount !== "number" || !Number.isFinite(net.amount)) return null;
    return { amount: net.amount, unit: typeof net.unit === "string" && net.unit.length > 0 ? net.unit : CURRENCY };
}

export function documentTotals(positions: ReadonlyArray<IPositionForTotals>, priceMode: PriceMode = "net"): IDocumentTotals {
    const warnings: string[] = [];
    const netByRate = new Map<number, number>();
    let unit: string | undefined;
    let counted = 0;

    positions.forEach((position, index) => {
        // A deleted position is still in the list when the document was loaded right after the
        // delete — it left the document, so it leaves the sum.
        if (position.deleted === true) return;
        // A position without a type is a plain line item (the widget's default).
        const type = typeof position.type === "string" && position.type.length > 0 ? position.type : "primary";
        if (!SUMMED_TYPES.has(type)) return;

        const total = position.price?.totalPrice;
        if (!total || typeof total.amount !== "number" || !Number.isFinite(total.amount)) {
            // Not a zero: a position without a resolved price would make the
            // printed total silently too low. It is left out and SAID so.
            warnings.push(`Position ${nameOf(position, index)} has no total price and is not part of the totals`);
            return;
        }
        const positionUnit = typeof total.unit === "string" && total.unit.length > 0 ? total.unit : CURRENCY;
        if (unit === undefined) unit = positionUnit;
        if (positionUnit !== unit) {
            warnings.push(`Position ${nameOf(position, index)} is priced in ${positionUnit}, the document in ${unit} — left out`);
            return;
        }

        // No tax document yet means no tax on it — until the tax resolution in
        // ordermanagement is complete, a net-only position is a real case.
        const rate = typeof position.tax?.rate === "number" && Number.isFinite(position.tax.rate) ? position.tax.rate : 0;
        netByRate.set(rate, (netByRate.get(rate) ?? 0) + total.amount);
        counted += 1;
    });

    const displayed: IDisplayedPosition[] = positions.map((position, index) => {
        const type = typeof position.type === "string" && position.type.length > 0 ? position.type : "primary";
        const rate = typeof position.tax?.rate === "number" && Number.isFinite(position.tax.rate) ? position.tax.rate : undefined;
        if (priceMode === "gross" && rate === undefined && position.price?.totalPrice) {
            // Said, not silently shown as gross: a consumer would read a net price as final.
            warnings.push(`Position ${nameOf(position, index)} has no tax — its prices are shown net`);
        }
        const gross = priceMode === "gross" && rate !== undefined;
        // A rate of 0 is stated as nothing, an UNKNOWN rate as "net": the first
        // says the two prices are equal, the second that tax is still to come.
        const mode: DisplayedPriceMode = rate === 0 ? "" : gross ? "gross" : "net";
        return {
            ...position,
            display: {
                unitPrice: gross ? grossOf(position.price?.unitPrice, rate) : netOf(position.price?.unitPrice),
                totalPrice: gross ? grossOf(position.price?.totalPrice, rate) : netOf(position.price?.totalPrice),
                priceMode: mode,
                counted: SUMMED_TYPES.has(type),
            },
        };
    });

    const currency = unit ?? CURRENCY;
    const taxTotals: ITaxTotal[] = [...netByRate.entries()]
        // A 0 % rate has nothing to state; its net still counts below.
        .filter(([rate]) => rate > 0)
        .sort(([a], [b]) => b - a)
        .map(([rate, net]) => ({
            rate,
            net: measure(net, currency),
            tax: measure(round2(net) * rate, currency),
        }));

    const net = [...netByRate.values()].reduce((sum, amount) => sum + amount, 0);
    const tax = taxTotals.reduce((sum, line) => sum + line.tax.amount, 0);

    return {
        priceMode,
        positions: displayed,
        netTotal: measure(net, currency),
        taxTotals,
        grossTotal: measure(round2(net) + tax, currency),
        counted,
        warnings,
    };
}
