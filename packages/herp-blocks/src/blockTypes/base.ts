import type { IBlockBase } from "../types.js";
import type { ValueFormat } from "../format.js";
import type { PropFor, Props } from "../props.js";

/**
 * @file Property descriptors several block types share: the base every block
 * extends (style token, css class), a value format and a horizontal alignment.
 * Each fragment carries its own `satisfies` — spread into a descriptor, it is
 * past that descriptor's extra-key check.
 */

export const blockBase = {
    style: { kind: "style", label: "Style", description: "Style token of the document." },
    // Needs a stylesheet — what an e-mail cannot rely on.
    className: { kind: "className", label: "CSS class", requires: "stylesheet" },
} as const satisfies Props<IBlockBase>;

export const valueFormat = {
    kind: "enum",
    label: "Format",
    values: { currency: "Currency", price: "Price (up to 4 decimals)", number: "Number", percent: "Percent", date: "Date", dateLong: "Date (long)" },
} as const satisfies PropFor<ValueFormat>;

export const align = {
    kind: "enum",
    label: "Align",
    values: { left: "Left", center: "Center", right: "Right" },
} as const satisfies PropFor<"left" | "center" | "right">;
