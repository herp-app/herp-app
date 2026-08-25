import type { IList, IListItem } from "herp-types";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * ISO 4217 seed, generated from the runtime's Intl data — codes, English
 * labels, narrow symbols and the minor-unit count (the money scale, e.g.
 * EUR 2, JPY 0). No conversion factors: currency rates are time-dependent
 * and deliberately NOT a unit conversion.
 */
export default function currencies(): IList {
    const labels = new Intl.DisplayNames("en", { type: "currency" });

    const items: Array<IListItem> = Intl.supportedValuesOf("currency").map((code) => {
        const format = new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" });
        const symbol = format.formatToParts(0).find((part) => part.type === "currency")?.value;
        return {
            key: code,
            label: labels.of(code) ?? code,
            ...(symbol && symbol !== code ? { symbol } : {}),
            minorUnits: format.resolvedOptions().maximumFractionDigits ?? 2,
        };
    });

    return {
        type: "list",
        bundle: BUNDLE,
        name: "currencies",
        label: "Currencies",
        itemFields: {
            minorUnits: {
                type: "field", bundle: BUNDLE, fieldType: "number", name: "minorUnits", label: "Minor Units",
                description: "Decimal places of the currency (ISO 4217)",
            },
        },
        items,
    };
}
