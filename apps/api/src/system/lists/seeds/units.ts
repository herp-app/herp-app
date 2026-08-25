import type { IList } from "herp-types";
import { MEASURE_DIMENSIONS } from "herp-types";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * SI-based unit seed. `factor` converts an amount to the DIMENSION's base unit
 * (base units carry factor 1). Items without a factor (none seeded here, but
 * admin extensions like `sheet`/`pallet`) are valid units that simply cannot
 * be converted. Currencies live in the `currencies` list, not here.
 */
export default function units(): IList {
    return {
        type: "list",
        bundle: BUNDLE,
        name: "units",
        label: "Units",
        itemFields: {
            dimension: {
                type: "field", bundle: BUNDLE, fieldType: "enumeration", name: "dimension", label: "Dimension",
                items: Object.fromEntries(MEASURE_DIMENSIONS.map((dimension) => [dimension, dimension])),
            },
            factor: {
                type: "field", bundle: BUNDLE, fieldType: "number", name: "factor", label: "Factor", optional: true,
                description: "Multiplier to the dimension's base unit; omitted = not convertible",
            },
        },
        items: [
            // length — base: m
            { key: "mm", label: "Millimeter", symbol: "mm", dimension: "length", factor: 0.001 },
            { key: "cm", label: "Centimeter", symbol: "cm", dimension: "length", factor: 0.01 },
            { key: "m", label: "Meter", symbol: "m", dimension: "length", factor: 1 },
            { key: "km", label: "Kilometer", symbol: "km", dimension: "length", factor: 1000 },
            { key: "in", label: "Inch", symbol: "in", dimension: "length", factor: 0.0254 },
            // area — base: m2
            { key: "mm2", label: "Square millimeter", symbol: "mm²", dimension: "area", factor: 0.000001 },
            { key: "cm2", label: "Square centimeter", symbol: "cm²", dimension: "area", factor: 0.0001 },
            { key: "m2", label: "Square meter", symbol: "m²", dimension: "area", factor: 1 },
            // volume — base: l
            { key: "ml", label: "Milliliter", symbol: "ml", dimension: "volume", factor: 0.001 },
            { key: "l", label: "Liter", symbol: "l", dimension: "volume", factor: 1 },
            { key: "m3", label: "Cubic meter", symbol: "m³", dimension: "volume", factor: 1000 },
            // mass — base: kg
            { key: "g", label: "Gram", symbol: "g", dimension: "mass", factor: 0.001 },
            { key: "kg", label: "Kilogram", symbol: "kg", dimension: "mass", factor: 1 },
            { key: "t", label: "Ton", symbol: "t", dimension: "mass", factor: 1000 },
            // duration — base: s
            { key: "s", label: "Second", symbol: "s", dimension: "duration", factor: 1 },
            { key: "min", label: "Minute", symbol: "min", dimension: "duration", factor: 60 },
            { key: "h", label: "Hour", symbol: "h", dimension: "duration", factor: 3600 },
            { key: "d", label: "Day", symbol: "d", dimension: "duration", factor: 86400 },
            // count — base: piece
            { key: "piece", label: "Piece", symbol: "pc", dimension: "count", factor: 1 },
        ],
    };
}
