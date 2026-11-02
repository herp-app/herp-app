import type { FieldDesignMode, LabelPlacement } from "herp-types";

/**
 * @file The enumeration items of the field presentation axes (framing and label placement),
 * typed against the herp-types unions so a new mode cannot be missing from any schema. Shared by
 * the layout slot, the slot mapping and the view/display/form host schemas.
 */

/** Items of every `fieldDesign` / `defaultFieldDesign` enumeration. */
export function fieldDesignItems(): Record<FieldDesignMode, string> {
    return {
        boxWhenLabeled: "Box when labelled (default)",
        box: "Always in a box",
        none: "No box (plain value)",
        fact: "Key fact",
    };
}

/** Items of every `labelPlacement` / `defaultLabelPlacement` enumeration. */
export function labelPlacementItems(): Record<LabelPlacement, string> {
    return {
        top: "Top",
        left: "Left",
    };
}
