import type { FieldDesignMode, LabelPlacement, WidgetLabelPlacement } from "herp-types";

/**
 * @file The enumeration items of the field presentation axes (framing and label placement),
 * typed against the herp-types unions so a new mode cannot be missing from any schema. Shared by
 * the layout slot, the slot mapping, the view/display/form host schemas and the wrapper (whose
 * label placement can also be `inherit`).
 */

/** Items of every `fieldDesign` / `defaultFieldDesign` enumeration. */
export function fieldDesignItems(): Record<FieldDesignMode, string> {
    return {
        boxWhenLabeled: "Box when labelled (default)",
        box: "Always in a box",
        none: "No box (plain value)",
    };
}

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
