import type { LabelPlacement, WidgetLabelPlacement } from "herp-types";

/**
 * @file The enumeration items of the label placement, typed against the herp-types unions so a new
 * placement cannot be missing from any schema. Shared by the layout slot, the slot mapping, the
 * display/form host schemas, the widget types and the wrapper (whose label placement can also be
 * `inherit`).
 */

/** Items of every `labelPlacement` / `defaultLabelPlacement` enumeration. */
export function labelPlacementItems(): Record<LabelPlacement, string> {
    return {
        top: "Top",
        left: "Left",
    };
}

/** Items of a wrapper's `labelPlacement`: pass the enclosing proposal on, or propose top / left. */
export function wrapperLabelPlacementItems(): Record<WidgetLabelPlacement, string> {
    return {
        inherit: "Inherit (default)",
        ...labelPlacementItems(),
    };
}
